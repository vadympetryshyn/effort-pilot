import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, TurnStepResult } from 'claude-code'

import type { AgentRun, Config, Effort, Mode, Route, Spend, Tally, Task, TurnRecord, Who } from '../types'
import {
  afterPlan, agreed, approvalSwitches, asideText, isModel, briefPrompt, cacheRewritten, commandText, unasked, carry, configFrom, DEFAULTS, DIG_LINE, dug, EFFORTS, flagOn, forAgent, forNotice, forSkill, forTalkSkill, fromBrief, isTalk, listedAgent, managed as managedBy, modelId, versionOf,
  mayDig, mayOrder, midTurn, noticeOf, ordered, parse, parseRecords, PLAN_ORDER_LINE, prompt, promptOf, recentOf, report, reportData, sameModel, seedPrompt, SHORT, shortModel, skillPrompt, modelsSplit, SYSTEM, taskOf, taskText, testStage, wholeRequest, withImage,
} from './route'
import type { Aside, Step } from './route'
import { board as drawBoard, PANE, PANE_TITLE } from './board'
import { bySlot, dataDir, fresh, KEEP_DAYS, legacyDir, pack, slotFile, stale } from './store'
import { newerInstalled, versionWatch } from './installed'

// The settings (userConfig), read once per load: a change in /config reloads the module with the new values.
let config: Config = DEFAULTS
// Measuring (control turns, turn records, the report) is off unless the person turns it on: most people want the
// effort set, not an experiment run on their turns.
let measuring = false
// The share of eligible turns left at the person's own effort while measuring, 0 to 1.
let controlShare = 0.3
// Steer headless sessions too (claude -p, the Agent SDK). Off by default: a script or pipeline expects the effort it set.
let headless = false
// Whether the session holds a first-party Anthropic credential: read once a process (a /clear keeps the process, a
// reload asks again); undefined until read, and taken as first-party until then.
let firstParty: boolean | undefined
// The Claude Code version the session runs on, read with the credential: without a first-party login the effort goes
// per message only from PROVIDER_PER_MESSAGE on. Unread (an engine that does not answer) counts as an older one.
let engineVersion: string | undefined
async function credential($: EngineInterface) {
  if (firstParty !== undefined) return
  engineVersion = await Promise.resolve().then(() => $.session.version()).then(v => v.base ?? v.version, () => undefined)
  firstParty = await $.session.authorize().then(a => a !== null, err => {
    $.ui.log(`effort-pilot: could not read the session's credential: ${String(err)}`)
    return true
  })
}
// Models a switch was seen to rewrite the prompt cache on, in this process (cacheRewritten): left to the person.
const rewrites = new Set<string>()
/** Why the pilot stands aside on a model the settings name; null where it sets the effort. */
function aside(model: string | null | undefined): Aside | null {
  if (!managedBy(model, config)) return null
  if (rewrites.has(model ?? '')) return 'usage'
  return wholeRequest(model, firstParty !== false, sessionEffort, engineVersion)
}
// A model the settings name, where the effort goes per message: a switch there costs no prompt cache. Elsewhere it is
// one setting of the whole request, every switch rewrites the conversation's cache, and the person's own effort stands.
const managed = (model: string | null | undefined) => managedBy(model, config) && aside(model) === null

const mode = atom({ plugin: 'effort-pilot', key: 'mode' } as const, 'auto' as Mode)
const route = atom({ plugin: 'effort-pilot', key: 'route' } as const, null, { shape: 'route-1' })
const trail = atom({ plugin: 'effort-pilot', key: 'trail' } as const, [], { shape: 'trail-1' })
const tally = atom({ plugin: 'effort-pilot', key: 'tally' } as const, {}, { shape: 'tally-1' })
const model = atom({ plugin: 'effort-pilot', key: 'model' } as const, '')
const latency = atom({ plugin: 'effort-pilot', key: 'latency' } as const, 0)
const lastAnswer = atom({ plugin: 'effort-pilot', key: 'lastAnswer' } as const, '')
const arm = atom({ plugin: 'effort-pilot', key: 'arm' } as const, 'auto' as 'auto' | 'control')
const EMPTY = {
  steps: 0, out: 0, input: 0, cacheRead: 0, cacheWrite: 0, gen: 0,
  base: null as Effort | null, sent: null as Effort | null, at: 0, trace: [] as [Effort | null, number][],
}
const task = atom({ plugin: 'effort-pilot', key: 'task' } as const, null as Task | null, { shape: 'task-1' })
/** The work under way. Restored on a resume from the transcript, a file anyone may edit: one that does not hold up is none. */
const taskNow = async ($: EngineInterface) => taskOf(await read($, task))
/**
 * Every write of the work under way. It lasts with the conversation: a resume or a fork brings it back, a rewind puts
 * back what stood there, /clear starts without it. Its text is cut to what is read of it: a kept value has a size limit.
 * Was: a resumed session guessed its work from its last messages, and lost an effort asked for and a plan's build.
 * A Claude Code that keeps no values (before 2.1.333) ignores the option, and the guess (seed) stands in.
 */
const setTask = ($: EngineInterface, next: Task) =>
  update($, task, () => ({ ...next, text: taskText(next.text) }), { lasts: 'transcript' })
const planMode = atom({ plugin: 'effort-pilot', key: 'planMode' } as const, false)
const NONE: Spend = { calls: 0, input: 0, out: 0, cacheRead: 0, cacheWrite: 0, ms: 0 }
const spend = atom({ plugin: 'effort-pilot', key: 'spend' } as const, NONE, { shape: 'spend-1' })
const effective = atom({ plugin: 'effort-pilot', key: 'effective' } as const, null, { shape: 'effective-1' })
const effectiveModel = atom({ plugin: 'effort-pilot', key: 'effectiveModel' } as const, null, { shape: 'effective-model-1' })
const who = atom({ plugin: 'effort-pilot', key: 'who' } as const, 'person' as Who | null)
const agents = atom({ plugin: 'effort-pilot', key: 'agents' } as const, [], { shape: 'agents-1' })
// The effort in effect on the wire. Claude Code takes a new effort only on a request that carries new input (a
// turn's first, the first after a message typed mid-turn, a skill loading, a user-side line a plugin adds); on steps
// whose only new input is tool results the one in effect stays.
const wire = atom({ plugin: 'effort-pilot', key: 'wire' } as const, null as Effort | null)
// Plan mode was on at some point of this main-loop turn: the turn records as a plan.
const planned = atom({ plugin: 'effort-pilot', key: 'planned' } as const, false)
// The classifier gave no answer for this turn's message (a timeout, an outage): the turn runs at the person's own
// effort, not at the effort the turn before it picked, and is not recorded. The next turn routes as usual.
const blind = atom({ plugin: 'effort-pilot', key: 'blind' } as const, false)
const acc = atom({ plugin: 'effort-pilot', key: 'acc' } as const, EMPTY, { shape: 'acc-3' })
// The report the pane draws, as read when it opened or was last refreshed.
const board = atom({ plugin: 'effort-pilot', key: 'board' } as const, null, { shape: 'board-1' })
const wanted = atom({ plugin: 'effort-pilot', key: 'wanted' } as const, null, { shape: 'wanted-1' })

/** Plan mode's effort: the plan effort, or the one the person asked for the planning. */
async function planLevel($: EngineInterface): Promise<Effort> {
  return (await taskNow($))?.asked ?? config.plan
}
/**
 * The model the main loop's requests go on while plan mode lasts (the planModeModel setting), or undefined where they go
 * on the session's own (name). In plan mode, the engine's fact; out of it only with planForPlans on, while the work
 * under way (the carried task, not the turn's route) is a plan: a switch of model rewrites the conversation's prompt
 * cache, so it hangs on a signal that does not flicker. Only while the pilot steers this session on a model it manages
 * (on, the turn routed); never for a headless session run as an agent.
 */
async function planModel($: EngineInterface, name: string): Promise<string | undefined> {
  if (!config.planModel) return undefined
  const w = await read($, who)
  if (!(await read($, planMode)) && !(config.planForPlans && w !== 'agent' && (await planWork($)))) return undefined
  if ((await read($, mode)) !== 'auto' || w === null) return undefined
  if (!managed(name) || sameModel(name, config.planModel)) return undefined
  return config.planModel
}
// The text of the last plan the work under way was (the carried task's): a follow-up that reasons about that plan
// (analyze, carried with the plan's text) is still the plan's work. Kept with the conversation, as the work it is compared to is.
const planText = atom({ plugin: 'effort-pilot', key: 'planText' } as const, '')
/**
 * With planForPlans on, the work under way is a plan read from a message outside plan mode: the carried task, never the
 * turn's own route, so a side question, chat about the plan or pushback on it (all of which carry the plan on) keep
 * the model, and only building it or a new task of another kind leave it. A switch of model costs one request without
 * the prompt cache: it must not flicker.
 */
async function planWork($: EngineInterface) {
  const t = await taskNow($)
  if (t?.phase === 'plan') return true
  return t?.phase === 'analyze' && t.text !== '' && t.text === (await read($, planText))
}
/** The model the planForPlans setting sends the main loop's requests to now (out of plan mode), else undefined. */
async function forPlans($: EngineInterface) {
  if (!config.planForPlans || (await read($, planMode))) return undefined
  const a = await altOf($, await read($, model))
  return a?.source === 'setting' ? a.model : undefined
}
/**
 * The work under way changed (a message out of plan mode): where it moved the main loop on or off the plan model of the
 * planForPlans setting (before: the one it was on), the line says so, like plan mode's switch, for the model and the
 * person. Nothing where a model the person named takes over: its own line says where the requests go.
 */
async function planSwitch($: EngineInterface, before: string | undefined, fromPlan = false) {
  const t = await taskNow($)
  if (t?.phase === 'plan' && t.text !== (await read($, planText))) await update($, planText, () => t.text, { lasts: 'transcript' })
  const now = await forPlans($)
  // Building on the session's model (the person's /model choice) where they may expect another: a line once.
  if (!now) await ownBuild($, fromPlan)
  if (now === before || toldOn) return
  const name = await read($, model)
  const alt = await altModel($, name)
  if (!now && alt) return
  const effort = await aim($, name, true)
  const level = effort ?? 'your own effort'
  const build = t?.phase === 'implement' || t?.phase === 'fix'
  const line = now
    ? `Effort Pilot: planning on ${now} at ${level} (the plan-mode model, set for plans too); back on the session's model (${name}) when building starts.`
    : `Effort Pilot: back on the session's model (${name}) at ${level}${build ? ' for the build' : ''}.`
  told = told ? `${told} ${line}` : line
  toldOn = now ?? name
  $.ui.toast(now ? `Effort Pilot: planning on ${now} at ${level}` : `Effort Pilot: back on ${name} at ${level}${build ? ' for the build' : ''}`)
  const r = await read($, route)
  if (r) $.ui.status(await statusOf($, r))
}
/** The work under way is a plan the plan-mode model is set for: plan mode's, or (planForPlans) one read outside it. */
async function planBound($: EngineInterface) {
  return (await read($, planMode)) || (config.planForPlans && (await planWork($)))
}
// Whether this conversation was told that its build stays on the session's model (the person's /model choice).
const ownTold = atom({ plugin: 'effort-pilot', key: 'ownBuild' } as const, false)
/**
 * Building starts on the session's own model (the person's /model choice), which the pilot never switches, where the
 * person may expect it elsewhere: after a plan the plan-mode model is set for, in a session already on that model
 * (fromPlan), or on any build where the session's model is of another family than the default build model (the first
 * model the pilot steers). Said once a conversation, so a person who expected the build on another model knows why.
 * Not where a model the person asked for takes over, nor where the pilot does not steer the session (off, shadow, a
 * headless agent session).
 */
async function ownBuild($: EngineInterface, fromPlan = false) {
  if (await read($, ownTold)) return
  if ((await read($, mode)) !== 'auto') return
  const w = await read($, who)
  // A headless session run as an agent: its later inputs are routed as anyone's, but no person reads the line.
  if (w === null || w === 'agent' || sessionAgent()) return
  const t = await taskNow($)
  if (t?.phase !== 'implement' && t?.phase !== 'fix') return
  const name = await read($, model)
  if (!managed(name) || (await altModel($, name))) return
  const plan = fromPlan && !!config.planModel && isModel(config.planModel, name)
  const usual = buildDefault()
  if (!plan && (!usual || family(usual) === family(name))) return
  await update($, ownTold, () => true)
  const level = (await aim($, name, true)) ?? 'your own effort'
  if (plan) {
    const other = otherFamily(config.planModel)
    const how = other ? `/model ${other} to build on ${other}` : '/model to build on another'
    const line = `Effort Pilot: building on the session's model (${name}) at ${level}; it is also the plan-mode model, so the build stays on it (${how}).`
    told = told ? `${told} ${line}` : line
    $.ui.toast(`Effort Pilot: building on ${name}, your /model choice (also the plan-mode model)`)
    return
  }
  const line = `Effort Pilot: building on the session's model (${name}) at ${level}, your /model choice, which the pilot never switches; /model ${usual} builds on ${usual}, or name a model for the build in your message.`
  told = told ? `${told} ${line}` : line
  $.ui.toast(`Effort Pilot: building on ${name}, your /model choice`)
}
/** A model's family (opus, fable…): an id's, or an alias as it is. */
const family = (m: string) => versionOf(m)?.family ?? m.trim().toLowerCase()
/** The model a build goes on by default: the first model the pilot steers, as /model takes it; undefined where none. */
const buildDefault = () => config.models.map(modelId).find((m): m is string => !!m)
/** The first model the pilot steers of another family than this one, as /model takes it; undefined where none. */
function otherFamily(of: string) {
  return config.models.map(modelId).find((m): m is string => !!m && family(m) !== family(of))
}
/** A model the main loop's requests go on instead of the session's, and why: asked in words, asked for the plan, the setting. */
type Alt = { model: string; source: 'asked' | 'plan' | 'setting' }
/**
 * The model the person asked for in words, where it takes effect: not while the session's own model (name) is one the
 * pilot does not steer, as a conversation resumed on such a model (Claude Code brings its model back with it).
 */
const wantedOn = async ($: EngineInterface, name: string) => (managed(name) ? await read($, wanted) : null)
/**
 * The model the main loop's next request goes on, where not the session's own (name): in plan mode a model the person
 * asked for the plan, else the plan-mode model; otherwise the model the person asked for. The person's words beat the
 * setting. Undefined: the session's own model.
 */
async function altOf($: EngineInterface, name: string): Promise<Alt | undefined> {
  const w = (await read($, mode)) === 'auto' ? await wantedOn($, name) : null
  const inPlan = await read($, planMode)
  // Out of plan mode (planForPlans), any model the person named beats the setting.
  const set = inPlan || !w ? await planModel($, name) : undefined
  const pick: Alt | undefined = w?.plan && inPlan ? { model: w.model, source: 'plan' }
    : set ? { model: set, source: 'setting' }
    : w ? { model: w.model, source: w.plan ? 'plan' : 'asked' } : undefined
  return pick && !isModel(pick.model, name) ? pick : undefined
}
const altModel = async ($: EngineInterface, name: string) => (await altOf($, name))?.model
/** Effort is one setting of the whole request on this model: a switch there would rewrite the prompt cache. */
const wholeOn = (m: string) => rewrites.has(m) || wholeRequest(m, firstParty !== false, sessionEffort, engineVersion) !== null
/**
 * The main loop's model, as session.start, /model or the last request set it. A session that began with no
 * session.start (a /clear: the same process goes on under a new session id, its state empty) asks the engine once.
 */
async function modelOf($: EngineInterface) {
  const known = await read($, model)
  if (known) return known
  const name = (await $.session.model()) ?? ''
  if (name) await update($, model, () => name)
  return name
}
// The person's say over the pilot (off or shadow) and a model they asked for, which hold for the rest of the process:
// carried over a /clear, an in-process /resume and a /branch, after each of which Claude Code goes on with empty state
// and no session.start. A new process starts at auto, on the session's own model.
// from: the conversation left; null where the next one is the same (a /resume of it empties its state all the same).
// same: it goes on (that, or a /branch), so the status line and what its model was told stand. plan: plan mode, which
// goes on too, held it; the status line then says nothing of what the next message goes at.
type Carried = { from: string | null; mode: Mode; wanted: { model: string; effort: Effort | null; plan: boolean } | null; plan: boolean; same: boolean }
let carried: Carried | null = null
// The status line is a conversation's that a /clear or a /resume opened (opened), until its first message is routed.
let opening = false
/** In the conversation that follows the one left in this process: take back the person's mode and asked model. */
async function resume($: EngineInterface) {
  const c = carried
  if (!c || (await $.session.id()) === c.from) return
  if (!c.same) {
    // In plan mode what the status line says is still what the next message goes at.
    opening = !c.plan
    untold()
  }
  await update($, mode, () => c.mode)
  await update($, wanted, () => c.wanted)
  // Once written: an event that begins meanwhile reads the state as it stood, and writes the same.
  if (carried === c) carried = null
  // Other plugins show the carried model and effort from the new conversation's start, not from its first prompt.
  await modelOf($)
  await publish($)
}
/** Another conversation goes on in this process: its model has read none of the lines given once a conversation. */
function untold() {
  standKey = null
  toldBuild = null
  testTold = null
}
/**
 * The person went on in another conversation (an in-process /resume): an effort set by hand was for the one they left,
 * and the status line showed its effort. Until the first message it shows only what still holds (opened).
 * What one prompt or one turn sets needs no reset: a /resume typed while a turn runs waits for its end.
 */
function moveOn($: EngineInterface) {
  handSet = null
  hand = null
  opening = false
  untold()
  $.ui.status(undefined)
}
/**
 * The status line of a conversation a /clear or a /resume opened, before its first message: the effort the person set by
 * hand for that message, shadow mode, the model they asked for, or why the pilot stands aside; else none.
 * Was: the effort of the conversation that ended stayed on it until the first message.
 */
async function opened($: EngineInterface): Promise<string | undefined> {
  const m = await read($, mode)
  if (m === 'off') return undefined
  const name = await modelOf($)
  const why = aside(name)
  if (why) return `effort: your own · ${asideText(name, why)}`
  if (!managed(name)) return undefined
  const alt = await altModel($, name)
  const l = handSet
  if (l || (alt && !managed(alt))) {
    return statusOf($, { phase: 'chat', hard: false, effort: l ?? config.talk, ...(l ? { asked: l } : {}), why: '' })
  }
  if (m === 'shadow') return 'effort (shadow)'
  return alt ? `on ${shortModel(alt)}, as you asked` : undefined
}
/**
 * Publish for other plugins what the next main-loop request goes at and on: the effort, or null when the person's own
 * setting stands; the model, or null when it goes on the session's own. The status line of a conversation just opened follows it.
 */
async function publish($: EngineInterface) {
  if (opening) $.ui.status(await opened($))
  const name = await read($, model)
  await shown($, await aim($, name, true), await altOf($, name), true)
}
/** Write what the published atoms say: always, or (a request's own check) only where it changed. */
async function shown($: EngineInterface, effort: Effort | undefined, alt: Alt | undefined, always = false) {
  const e = effort ? { effort, source: 'auto' as const } : null
  const was = await read($, effective)
  if (always || was?.effort !== e?.effort || was?.source !== e?.source) await update($, effective, () => e)
  const on = await read($, effectiveModel)
  if (always || on?.model !== alt?.model || on?.source !== alt?.source) await update($, effectiveModel, () => (alt ? { ...alt } : null))
}
/**
 * Keep the engine's plan-mode fact. Plan mode is the plan effort, whole: entering it makes the work a plan (the band shows it),
 * and nothing typed while it lasts is classified. Leaving it by an approved plan is approved()'s. prompt: the person's
 * prompt plan mode starts with (Shift+Tab before it): the plan begins with it, so later reads in plan mode name it as
 * the work under way. Was: the plan kept the text of the work before it, so a message typed while planning was read
 * against that older work.
 */
async function setPlan($: EngineInterface, isPlan: boolean, prompt = '') {
  if ((await read($, planMode)) === isPlan) return
  // Leaving plan mode while its requests went on another model: the status line must say where they go now.
  const left = isPlan ? undefined : await altModel($, await read($, model))
  await update($, planMode, () => isPlan)
  const r = await read($, route)
  if (left && r) $.ui.status(await statusOf($, r))
  if (isPlan) {
    await update($, planned, () => true)
    const t = await taskNow($)
    // What the turn's prompt asked for (the planning's effort, the build's) holds through the plan.
    const effort = lastPick?.asked ?? config.plan
    await setTask($, {
      phase: 'plan' as const, hard: false, effort, text: prompt.trim() ? prompt : t?.text ?? '',
      ...(lastPick?.asked ? { asked: lastPick.asked } : {}), ...(lastPick?.build ? { build: lastPick.build } : {}),
      ...(lastPick?.buildModel ? { buildModel: lastPick.buildModel } : {}), ...testStage(lastPick, t),
    })
    await update($, arm, () => 'auto' as const)
    // Through settle, so the status line, the trail and the band show it: the classic hook that reports plan mode
    // runs after prompt.submit has classified the prompt typed with it.
    turnPlan = { effort, asked: !!lastPick?.asked }
    await settle($, {
      phase: 'plan', hard: false, effort, ...(lastPick?.asked ? { asked: lastPick.asked } : {}),
      why: `plan mode: ${lastPick?.asked ? `${effort}, as you asked` : effort} until you leave it${lastPick?.build ? ` · then ${lastPick.build}, as you asked` : ''}`,
    })
  }
  await publish($)
}

/**
 * Route a turn that starts with this text: a person's prompt, a notification, or a message that waited in the queue.
 * handBack: the engine marked the notification meta (a subagent's hand-back), the result of a finished task. pre: a
 * queued message's read as it was submitted (heard): its pick is taken, and a switch it made is not made again.
 */
async function begin($: EngineInterface, text: string, kind: string, handBack = false, pre: Early | null = null, left = false) {
  planBegun = null
  opening = false
  const notice = NOTICE.has(kind)
  turnText = notice ? '' : text
  freshRead = !notice
  skillEffort = false
  await update($, blind, () => false)
  await credential($)
  if (!routed(kind) || (await read($, mode)) === 'off') {
    await update($, who, () => null)
    return
  }
  // A model the pilot does not steer: the effort is the person's, so a classification would be spent for nothing.
  const name = await modelOf($)
  const why = aside(name)
  if (why) $.ui.status(`effort: your own · ${asideText(name, why)}`)
  if (!managed(name)) {
    if (!notice) standing(name, why)
    return
  }
  standKey = null
  await update($, who, () => (notice ? 'notification' : 'person') as Who)
  // Plan mode is the plan effort until it is left: nothing said in it is classified, and no turn in it is a control turn.
  if (await read($, planMode)) {
    planBegun = { text, kind, handBack }
    await update($, arm, () => 'auto' as const)
    // Only what the person asks for: the planning's effort, or the build's once the plan is approved.
    const read0 = pre ? pre.pick : await classify($, text, true).catch(() => null)
    const said = notice ? read0 : handPick(read0)
    turnPick = said
    if (pre?.switched) return
    await asks($, said)
    await publish($)
    // A model named for the planning takes over now; one for the build waits for the plan (asks).
    if (!notice && said) await wantModel($, said, { plan: true, build: false })
    await buildNote($)
    return
  }
  if (!notice && (await briefed($, text))) return
  if (!notice) await seed($, text).catch(err => $.ui.log(`effort-pilot: could not read the session so far: ${String(err)}`))
  const work = await taskNow($)
  const plans = await forPlans($)
  // The plan this message may move on from: plan mode's (left by Shift+Tab before it), or one read outside it.
  const fromPlan = (left && work?.phase === 'plan') || (await planBound($))
  const read0 = pre ? pre.pick : await classify($, text, true, notice).catch(() => null)
  const pick = notice ? read0 : handPick(read0)
  const share0 = share()
  const carried = pick && !notice ? carry(work, pick, text, config) : null
  const envelope = noticeOf(text)
  const next = notice ? forNotice(pick, work, handBack ? { ...envelope, finished: true } : envelope, config) : carried?.route ?? null
  lastPick = notice ? null : pick
  turnPick = pick
  // A control turn only where the pilot would send another effort than the person's own: a turn where the two
  // agree runs the same either way and tells the comparison nothing.
  // An effort the person asked for is theirs: never a control turn.
  await update($, arm, () => (next && !next.asked && differs(next.effort) && Math.random() < share0 ? 'control' : 'auto'))
  if (carried) await setTask($, carried.task)
  // A model this message switches to toasts once, with its effort (wantModel, planSwitch): no effort toast beside it.
  const moves = !!carried && (await forPlans($)) !== plans
  if (next) await settle($, next, !!(carried && pick && carried.route.model) || moves)
  else {
    // No pick: the effort the turn before picked would go on by default, though this message may need far more.
    await update($, blind, () => true)
    $.ui.status('effort: your own · the classifier gave no answer')
  }
  await publish($)
  // The person's own message: a model it asks for, or the one asked for the build once building starts.
  if (carried && pick && !pre?.switched) {
    const r = carried.route
    const build = work?.phase === 'plan' && (r.phase === 'implement' || r.phase === 'fix') && !pick.model
    await wantModel($, r, { plan: r.phase === 'plan', build })
    await buildNote($)
    await planSwitch($, plans, fromPlan)
  }
}

/**
 * A prompt routed as plan mode's, until its turn starts. Plan mode is the engine's fact, known only from a classic hook,
 * and the first one to report a Shift+Tab out of it is the prompt's own UserPromptSubmit, after prompt.submit has routed
 * it: that hook routes the prompt again, out of plan mode, before its first request.
 */
let planBegun: { text: string; kind: string; handBack: boolean } | null = null

// The agent the main loop runs as in a session started with --agent, as the engine's classic SessionStart says it.
let mainAgent = ''
/**
 * The agent a headless session runs as (`claude -p --agent <type>`): the sessionAgent setting where a launcher sets it,
 * else the engine's word; empty in an interactive session, where a person talks to the agent.
 */
const sessionAgent = () => (interactive === false ? config.sessionAgent || mainAgent : '')
/**
 * In a headless session run as an agent, its first input (nothing routed yet, nothing said before it) is that agent's
 * brief, not a person's message: classified as a subagent's brief and held at least at the build effort, as one is.
 * Later inputs (a notification, a resumed session's message) are routed as anyone's. True when it routed the input.
 */
async function briefed($: EngineInterface, text: string) {
  const type = sessionAgent()
  if (!type || (await taskNow($)) !== null || (await read($, route)) !== null) return false
  if (recentOf(await $.session.messages().catch(() => []), text)) return false
  const { route: read0 } = await ask($, briefPrompt(type, '', text, null, await noUltrathink($), true), true).catch(() => ({ route: null }))
  // A brief is the launcher's text, not the person's: a level it seems to name is no ask.
  const pick = read0 && fromBrief(read0, config)
  turnPick = pick
  lastPick = null
  if (!pick) return true
  const next = forAgent(pick, config)
  await update($, who, () => 'agent' as Who)
  await update($, arm, () => (differs(next.effort) && Math.random() < share() ? 'control' : 'auto'))
  await setTask($, { phase: pick.phase, hard: pick.hard, effort: next.effort, text })
  await settle($, next)
  await publish($)
  return true
}

/** In plan mode: an effort the person asks for the planning takes effect, one for the build waits for the plan. */
async function asks($: EngineInterface, said: Route | null) {
  // A model named with it toasts once, with the effort (wantModel).
  const quiet = !!said?.model
  if (!said?.asked && !said?.build && !said?.buildModel && !said?.testModel && !said?.test) return
  const t = await taskNow($)
  if (!t) return
  await setTask($, {
    ...t, ...(said.asked ? { asked: said.asked, effort: said.asked } : {}), ...(said.build ? { build: said.build } : {}),
    ...(said.buildModel ? { buildModel: said.buildModel } : {}), ...testStage(said, t),
  })
  if (!said.asked && !said.build) return
  const r = await read($, route)
  const level = said.asked ?? r?.effort ?? config.plan
  if (said.asked) turnPlan = { effort: said.asked, asked: true }
  await settle($, { phase: 'plan', hard: false, effort: level, asked: said.asked, why: `plan mode: ${level}${said.asked ? ', as you asked' : ''}${(said.build ?? t.build) ? ` · then ${said.build ?? t.build}, as you asked` : ''}` }, quiet)
}

/**
 * A model the person asked for (r.model: in their message, or for the build once building starts) takes over the
 * session's main loop from the next request: until another ask, their own /model, or /effort-pilot off. A model asked
 * for the planning (plan) wins over the plan-mode model until building starts. Asking for the session's own model
 * hands the loop back to it. An effort asked in words with no model moves the effort held on an unmanaged asked model.
 * The line it leaves (told) goes beside the prompt for the model and as a notice for the person.
 */
async function wantModel($: EngineInterface, r: Route, how: { plan: boolean; build: boolean }) {
  const w = await read($, wanted)
  if (!r.model) {
    // Building starts with no model asked for it: a model asked for the planning holds on, as any ask does.
    if (how.build && w?.plan) await update($, wanted, () => ({ ...w, plan: false }))
    if (w && !managedBy(w.model, config) && (r.asked || r.release)) await update($, wanted, () => ({ ...w, effort: r.asked ?? null }))
    return
  }
  // Shadow mode only shows what the pilot would do: it switches no model, and says so rather than claim a switch.
  if ((await read($, mode)) !== 'auto') {
    told = `Effort Pilot is in shadow mode: it does not switch the model (/effort-pilot on lets it, or use /model).`
    // A notice row is drawn only in the verbose view: the toast is what the person sees.
    $.ui.toast(told, { timeoutMs: READ_MS })
    return
  }
  const name = await read($, model)
  const own = isModel(r.model, name)
  const plan = how.plan && !how.build
  // On a model the pilot does not manage, the effort named with the switch is held for as long as the model is.
  await update($, wanted, () => (own && !plan ? null : { model: r.model!, effort: r.asked ?? null, plan }))
  await publish($)
  const effort = await aim($, name, true)
  const level = effort ?? 'your own effort'
  const at = ` at ${level}`
  // The model is always the person's ask; the effort only where they named it (else the pilot's pick or their own).
  const mark = effort && effort === r.asked ? ', as you asked' : ''
  const family = versionOf(name)?.family ?? name
  const where = own ? name : r.model
  told = how.build ? `Effort Pilot: carrying out the plan on ${r.model}${at}, as you asked.`
    : plan ? `Effort Pilot: planning on ${own ? `the session's model (${name})` : r.model}${at}, as you asked.`
    : own ? `Effort Pilot: ${w ? 'back' : 'already'} on the session's model (${name})${at}${mark}.`
    : `Effort Pilot: now on ${r.model}${at}${mark}; the model holds until Claude Code restarts (say "back to ${family}" or use /model to change).`
  toldOn = where
  // One toast a switch, naming where requests go and at what effort; the effort toast stays quiet for it (settle).
  $.ui.toast(`Effort Pilot: ${how.build ? 'carrying out the plan on' : plan ? 'planning on' : own ? `${w ? 'back' : 'already'} on` : 'now on'} ${where} at ${level}`)
  $.ui.status(await statusOf($, (await read($, route)) ?? r))
}
// The line a model switch leaves, until the prompt it came with takes it (prompt.submit) or it is shown (tell).
let told: string | null = null
// The model the switch in told moves this turn's requests to (the session's own when going back); null where told says
// nothing takes effect now (a plan's build model, shadow mode).
let toldOn: string | null = null
// The build model the last line named, so a plan's later turns do not repeat it.
let toldBuild: string | null = null
/**
 * A plan holds a model asked for carrying it out: say once that the pilot switches to it when building starts, so the
 * model does not read "implement on sonnet" as work of its own (a subagent on that model). A test stage it holds is said
 * once too: it runs in a subagent once building has started.
 */
async function buildNote($: EngineInterface) {
  const t = await taskNow($)
  const test = testWords(t)
  if (t?.phase !== 'plan' || (!t.buildModel && !test)) return
  const key = `${t.buildModel ?? ''}|${test ?? ''}`
  if (toldBuild === key) return
  toldBuild = key
  const build = t.buildModel ? `the plan will be carried out on ${t.buildModel}${t.build ? ` at ${t.build}` : ''}, as you asked; the pilot switches to it when building starts.` : ''
  const tests = test ? `${build ? 'Read' : 'read'} a test stage ${test} in your message: testing and review of the built work will go to a subagent.` : ''
  const line = `Effort Pilot: ${[build, tests].filter(Boolean).join(' ')}`
  told = told ? `${told} ${line}` : line
  $.ui.toast(line, { timeoutMs: READ_MS })
}
// How long a toast that says more than a switch stays: long enough to read a sentence or two.
const READ_MS = 8000
/** A test stage in words: "on haiku at low", "on haiku", "at low"; null where the work holds none. */
function testWords(t: Pick<Task, 'testModel' | 'test'> | null) {
  if (!t?.testModel && !t?.test) return null
  return [t.testModel ? `on ${t.testModel}` : '', t.test ? `at ${t.test}` : ''].filter(Boolean).join(' ')
}
/** A test stage, short, for the status line and the band: "test: haiku·low". Empty where the work holds none. */
function testTag(t: Pick<Task, 'testModel' | 'test'> | null) {
  if (!t?.testModel && !t?.test) return ''
  return `test: ${[t.testModel ? shortModel(t.testModel) : '', t.test ? SHORT[t.test] : ''].filter(Boolean).join('·')}`
}
/** The test stage the work under way holds while the pilot steers the session (on, on a model it steers). */
async function heldTest($: EngineInterface): Promise<Task | null> {
  if ((await read($, mode)) !== 'auto' || !managed(await read($, model))) return null
  const t = await taskNow($)
  return t && (t.testModel || t.test) ? t : null
}
/**
 * The effort a subagent spawned on this model (the Agent call's model) goes at for the test stage: the one the person
 * named, where the work under way is a build holding a stage on that model; else undefined.
 */
async function testFor($: EngineInterface, on: string | undefined): Promise<Effort | undefined> {
  const t = await heldTest($)
  if (!on || !t?.testModel || !t.test || (t.phase !== 'implement' && t.phase !== 'fix')) return undefined
  return isModel(t.testModel, on) || isModel(on, t.testModel) ? t.test : undefined
}
// The test stage last told in full, with the work it was told for: later turns of that work get a short reminder.
let testTold: string | null = null
/**
 * While the work under way is a build that holds a test stage, the model is told to run testing and review in a
 * subagent on the model and effort the person named, not to switch itself: a subagent starts with a fresh, small
 * context, so it costs no request without the prompt cache, where a switch of the main loop's model would. In full once
 * the stage takes effect (with a notice for the person), then one short reminder on each later turn that works the build
 * (none on a side question or a closing word, routed chat or trivial). fresh: only
 * the full line, none where it was told already (a message typed mid-turn).
 */
async function testLine($: EngineInterface, fresh = false): Promise<string | null> {
  const t = await heldTest($)
  if (!t || (t.phase !== 'implement' && t.phase !== 'fix')) return null
  const key = `${t.text}\n${t.testModel ?? ''}\n${t.test ?? ''}`
  const call = [t.testModel ? `model "${t.testModel}"` : '', t.test ? `effort "${t.test}"` : ''].filter(Boolean).join(' and ')
  if (key === testTold) {
    // A turn that does not work the build (a side question, a closing word: routed chat or trivial) gets no reminder;
    // the stage stays held for the build's next turn.
    const phase = (await read($, route))?.phase
    if (fresh || phase === 'chat' || phase === 'trivial') return null
    return `Reminder from the Effort Pilot plugin: testing and review of this work go to a subagent (Agent tool) with ${call}, as the person asked (unless they named it for something the work builds, not for testing it); do not switch yourself.`
  }
  testTold = key
  const words = testWords(t)!
  const notice = `Effort Pilot: read a test stage ${words} in your message: testing and review of this work go to a subagent.`
  // The toast is what the person sees; the notice row (drawn only in the verbose view) keeps it in the transcript.
  $.ui.toast(notice, { timeoutMs: READ_MS })
  await $.session.append({ message: { type: 'system', content: [{ type: 'text', text: notice }] } })
    .catch(err => $.ui.log(`effort-pilot: could not show the test stage: ${String(err)}`))
  return `From the Effort Pilot plugin: it read a test stage ${words} in the person's message. When you reach testing and review of this work, run them in a subagent (Agent tool) with ${call}, giving it what it needs to check. Do not switch yourself. If their words named that model or level for something the work builds or sets up (a job, a script, a setting, an API call), not for testing this work, ignore this line.`
}
/**
 * The context line a prompt goes with when the message switched the model (on: where this turn's requests now go), or
 * left only a note (a plan's build model for later, shadow mode's no switch): only what takes effect now is said to.
 */
function switchLine(line: string, on: string | null) {
  return on
    ? `The Effort Pilot plugin already sends this turn's requests to ${on}, as the person asked: you run on ${on} now, whatever model the system prompt names. Each turn on another model than the system prompt's gets such a line; a turn without one runs on the system prompt's model. Nothing to do for it. ${line}`
    : `A note from the Effort Pilot plugin; nothing to do for it now. ${line}`
}
/**
 * A turn whose requests go on another model than the session's (asked for in words, or plan mode's) is told which: the
 * system prompt names the session's own. One short line a turn, only while it holds.
 */
async function stillOn($: EngineInterface) {
  const alt = await altModel($, await read($, model))
  return alt ? `The Effort Pilot plugin sends this turn's requests to ${alt}: you run on ${alt}, whatever model the system prompt names.` : null
}
// The prompt went with a switch's line (prompt.submit): its classic hook adds no second one.
let lineGiven = false
/** Shows the line a model switch left as a notice the person sees in the transcript (the model does not read it). */
async function tell($: EngineInterface) {
  const text = told
  told = null
  toldOn = null
  if (!text) return
  await $.session.append({ message: { type: 'system', content: [{ type: 'text', text }] } })
    .catch(err => $.ui.log(`effort-pilot: ${text} (${String(err)})`))
}

/**
 * Why the pilot switches no model asked for in words on this prompt, for the model alone: the pilot stands aside on the
 * session's model, or does not steer it at all. Unsaid, the model may promise a switch that never comes, or say it
 * cannot switch without the reason. Given once a state (standKey), with the prompt it applies to; nothing for a model
 * not known yet.
 */
function standing(name: string, why: Aside | null) {
  if (!name) return
  const key = why ? `aside:${why}:${name}` : `model:${name}`
  if (key === standKey) return
  standKey = key
  const what = why
    ? `The pilot stands aside on ${name}: effort is one setting of the whole request on it, so a change would rewrite the prompt cache. It sets no effort and switches no model asked for in words while the session is on it.`
    : `The pilot does not steer ${name} (it steers: ${config.models.join(', ') || 'none'}): it sets no effort and switches no model asked for in words while the session is on it.`
  stand = switchLine(`Effort Pilot: ${what} The person's /model switches the model.`, null)
}
// The line standing() left for the prompt it came with, and the state it was given for (null: the pilot steers).
let stand: string | null = null
let standKey: string | null = null
/**
 * The lines a routed prompt goes with, for the model: a switch's (told, also shown to the person by tell) and why no
 * switch can be made (stand). Taking them clears them.
 */
async function lines($: EngineInterface) {
  const out = [...(told ? [switchLine(told, toldOn)] : []), ...(stand ? [stand] : [])]
  stand = null
  await tell($)
  // After the switch's notice, so the person reads the build's line before the test stage's.
  const test = await testLine($)
  return test ? [...out, test] : out
}
// A switch asked for in a message typed mid-turn whose line the engine did not carry with the message (prompt.submit):
// it goes with the main loop's next tool result, the first input the model reads after the request that carried the
// message; dropped when the turn ends (a later turn on the asked model gets stillOn's line).
let midLine: string | null = null

// Measuring: a share of turns is left at the person's own effort (control), picked at random per turn; effort costs
// no cache on these models, so mixing them in one session is fair. Every turn is kept, in the plugin's data folder
// (store.ts: one file a day, KEEP_DAYS days kept, removed with the plugin).
const share = () => (measuring ? controlShare : 0)
/** Where turn records go; null when neither the plugin's root nor the home folder places it, and then nothing is written. */
async function dir($: EngineInterface) {
  const d = dataDir($.plugin.root, $.plugin.name, await $.env.get('HOME'))
  return d ? `${d}/turns` : null
}
const legacy = async ($: EngineInterface) => legacyDir(await $.env.get('HOME'))
/** The record files of a folder, as listed; none when it does not exist. */
async function files($: EngineInterface, d: string | null) {
  if (!d || !(await $.fs.exists(d))) return []
  return (await $.fs.list(d)).filter(f => f.kind === 'file' && f.name.endsWith('.jsonl'))
}
const readOr = ($: EngineInterface, path: string) => $.fs.read(path).then(t => (typeof t === 'string' ? t : ''), () => null)

// Records a 1.0 install kept, one file a session outside the data folder, move in once a load: those within
// KEEP_DAYS into their day files, then their files are emptied (the engine cannot delete). One it cannot read stays.
let moved = false
async function migrate($: EngineInterface, d: string) {
  if (moved) return
  moved = true
  const old = await legacy($)
  const now = await $.clock.now()
  for (const f of await files($, old)) {
    if (f.size === 0) continue
    const path = `${old}/${f.name}`
    const text = await readOr($, path)
    if (text === null) continue
    for (const [slot, lines] of bySlot(text, now)) {
      const target = `${d}/${slot}`
      const before = (await $.fs.exists(target)) ? ((await readOr($, target)) ?? '') : ''
      await $.fs.write(target, pack(`${before}${lines}`))
    }
    await $.fs.write(path, '')
  }
}

// The engine's file system has no append: a day's file is read and written whole. Writes of one load go one at a time.
let writing: Promise<unknown> = Promise.resolve()
function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = writing.then(work)
  writing = run.catch(() => undefined)
  return run
}
function keep($: EngineInterface, r: TurnRecord): Promise<void> {
  if (!measuring) return Promise.resolve()
  return serial(async () => {
    const d = await dir($)
    if (!d) return
    await migrate($, d)
    const path = `${d}/${slotFile(r.t)}`
    const before = (await $.fs.exists(path)) ? ((await readOr($, path)) ?? '') : ''
    await $.fs.write(path, pack(`${before}${JSON.stringify(r)}\n`))
    for (const f of await files($, d)) if (`${d}/${f.name}` !== path && stale(f, r.t)) await $.fs.write(`${d}/${f.name}`, '')
  })
}
async function records($: EngineInterface): Promise<TurnRecord[]> {
  const d = await dir($)
  if (!d) return []
  await serial(() => migrate($, d))
  const now = await $.clock.now()
  const all: TurnRecord[] = []
  for (const f of await files($, d)) all.push(...parseRecords((await readOr($, `${d}/${f.name}`)) ?? '').filter(r => fresh(r.t, now)))
  return all
}
/** Reads the records for the report and keeps their read for the pane. */
async function readReport($: EngineInterface) {
  const d = await dir($)
  const all = await records($)
  const where = `records: ${d ?? 'none (no home folder known)'} (the last ${KEEP_DAYS} days)`
  await update($, board, () => ({ data: reportData(all), where }))
  return { records: all, where }
}
/** Empties every records file, the data folder's and a 1.0 install's: the number of turns it held. */
async function reset($: EngineInterface) {
  let cleared = 0
  for (const d of [await dir($), await legacy($)]) {
    for (const f of await files($, d)) {
      if (f.size === 0) continue
      cleared += parseRecords((await readOr($, `${d}/${f.name}`)) ?? '').length
      await $.fs.write(`${d}/${f.name}`, '')
    }
  }
  return cleared
}

// A newer version installed while this session runs: the person is told once a version (installed.ts).
const watch = versionWatch()

// Who may be routed: what a person typed, and the notifications that start a turn of their own (a background task
// finished, a scheduled prompt fired, another Claude session's message). A headless session (claude -p, the Agent SDK)
// is left alone unless the headless setting is on.
const LIVE = new Set(['composer', 'bridge'])
const NOTICE = new Set(['task-notification', 'scheduled-trigger', 'peer', 'peer-send-message'])
// Whether a person is at the prompt, as session.start or the last prompt's origin told; null until known (a module
// reloaded mid-session), then taken as interactive.
let interactive: boolean | null = null
const steered = () => headless || interactive !== false
function routed(kind: string) {
  if (LIVE.has(kind)) return true
  if (NOTICE.has(kind)) return steered()
  return kind === 'sdk' && headless
}

/**
 * The classifier's read of a text: one call, or in a run with no one at the prompt a second one after a read with no
 * route (no answer, an unparseable one, or a failed call). There no one waits, and a first read lost to a timeout or an
 * outage would leave the whole run's work unnamed: its later notifications would be routed with no work under way. An
 * interactive session reads once, so a person never waits twice on an outage.
 */
async function ask($: EngineInterface, text: string, count: boolean) {
  if (interactive !== false) return askOnce($, text, count)
  const first = await askOnce($, text, count).catch(() => null)
  if (first?.route) return first
  const again = await askOnce($, text, count)
  return { route: again.route, took: (first?.took ?? 0) + again.took }
}

/** One Haiku call over the classifier's rules; its cost goes into the turn's record unless count is false. */
async function askOnce($: EngineInterface, text: string, count: boolean) {
  const started = await $.clock.now()
  const r = await $.model.complete({ model: 'haiku', effort: 'low', system: SYSTEM, prompt: text, maxTokens: 150, timeoutMs: 8000 })
  const took = Math.round((await $.clock.now()) - started)
  if (count) {
    const u = r.usage
    await update($, spend, c => ({
      calls: c.calls + 1, input: c.input + u.input_tokens, out: c.out + u.output_tokens,
      cacheRead: c.cacheRead + u.cache_read_input_tokens, cacheWrite: c.cacheWrite + u.cache_creation_input_tokens, ms: c.ms + took,
    }))
  }
  return { route: r.isAnswered ? parse(r.text, config) : null, took }
}

/**
 * The session has messages before this one, and nothing was routed in this process yet. No work known (installed or
 * reloaded mid-session, resumed where no work was kept): name the work under way from the session's last messages, once.
 * The work came back with a resume: only the agent's last answer is taken from them.
 */
async function seed($: EngineInterface, current: string) {
  if ((await read($, route)) !== null) return
  const known = await taskNow($)
  const found = recentOf(await $.session.messages(), current)
  if (!found) return
  const r = known ? null : (await ask($, seedPrompt(found.recent), true)).route
  if (found.answer) await update($, lastAnswer, () => found.answer)
  if (r) await setTask($, { phase: r.phase, hard: r.hard, effort: r.effort, text: found.request })
}

/** The line a switch typed mid-turn left (told), kept for the model's next tool result (midLine). */
const midTold = () => {
  if (told) midLine = midLine ? `${midLine} ${switchLine(told, toldOn)}` : switchLine(told, toldOn)
}
/** Whether a message typed mid-turn is read: one routed, the pilot on, on a model it steers, in a turn it routes. */
async function readable($: EngineInterface, kind: string) {
  if (!routed(kind) || (await read($, mode)) !== 'auto') return false
  return managed(await modelOf($)) && (await read($, who)) !== null
}
/** In plan mode, what a message asks for: the planning's effort and model now, the build's for later. */
async function planAsks($: EngineInterface, pick: Route | null) {
  await asks($, pick)
  await publish($)
  if (pick) await wantModel($, pick, { plan: true, build: false })
  await buildNote($)
}
/**
 * Messages typed mid-turn, read as each is submitted (all those queued so far, as one text): the classifier's pick, and
 * whether the switch it asks for is made already. Taken where they reach the agent (delivered) or start a turn of their
 * own (turn.start), so they are classified once.
 */
type Early = { pick: Route | null; switched: boolean }
let early: Early | null = null
/**
 * A message typed mid-turn, read as it is submitted: the request that carries it already goes on a model it asks for,
 * so the switch is made now and its line goes with the message itself (else a reply that runs no tool first says no
 * switch can be made). The line, or null; what else it asks for waits until it reaches the agent (delivered).
 */
async function heard($: EngineInterface, kind: string, text: string): Promise<string | null> {
  if (!(await readable($, kind))) {
    early = null
    return null
  }
  const pick = await classify($, text, true, false, true).catch(() => null)
  const before = early?.switched ?? false
  early = { pick, switched: before }
  const plan = await read($, planMode)
  if (!pick?.model && !(plan && pick?.buildModel)) return null
  // An earlier message of this queue made this switch already: once is enough.
  if (before && pick.model && (await read($, wanted))?.model === pick.model) return null
  if (plan) await planAsks($, pick)
  else await wantModel($, pick, { plan: pick.phase === 'plan', build: false })
  early.switched = true
  const line = told ? switchLine(told, toldOn) : null
  await tell($)
  return line
}
/**
 * A message typed mid-turn has reached the agent. A question or a correction about the work under way changes nothing;
 * a new task becomes the work under way and raises the turn's effort to its own (never lowers it); a lighter one leaves
 * a heavier build or analysis in place (midTurn). pre: its read at submit (heard), reused rather than classified again.
 */
async function delivered($: EngineInterface, kind: string, text: string, pre: Early | null) {
  if (!(await readable($, kind))) return
  const pick = pre ? pre.pick : await classify($, text, true, false, true).catch(() => null)
  if (await read($, planMode)) {
    if (pre?.switched) return
    await planAsks($, pick)
    midTold()
    await tell($)
    return
  }
  // A model asked for mid-turn takes over from the next request.
  if (pick?.model && !pre?.switched) {
    await wantModel($, pick, { plan: pick.phase === 'plan', build: false })
    midTold()
    await tell($)
  }
  // A control turn stays at the person's own effort unless they name one now.
  if ((await read($, arm)) !== 'auto' && !pick?.asked) return
  const took = pick ? midTurn(await taskNow($), await read($, route), pick, text, config) : null
  if (!took) return
  const plans = await forPlans($)
  const fromPlan = await planBound($)
  if (took.route?.asked) await update($, arm, () => 'auto' as const)
  await setTask($, took.task)
  // A test stage typed mid-turn for a build under way: its line goes with the next tool result.
  const test = await testLine($, true)
  if (test) midLine = midLine ? `${midLine} ${test}` : test
  const moves = (await forPlans($)) !== plans
  if (took.route) {
    await update($, blind, () => false)
    await settle($, took.route, !!pick?.model || moves)
    await publish($)
  }
  // A new task moves the next request on or off the plan model (planForPlans): its line goes with the next tool result.
  if (moves) {
    await publish($)
    await planSwitch($, plans)
    midTold()
    await tell($)
  } else {
    // Building starts on the session's model (the person's /model choice): no move, but a line once.
    await ownBuild($, fromPlan)
    midTold()
    await tell($)
  }
}

// Whether the person turned Claude Code's "ultrathink" keyword off (CLAUDE_CODE_DISABLE_ULTRATHINK): read once a load.
let ultrathinkOff: boolean | null = null
async function noUltrathink($: EngineInterface) {
  if (ultrathinkOff === null) ultrathinkOff = flagOn(await $.env.get('CLAUDE_CODE_DISABLE_ULTRATHINK').catch(() => undefined))
  return ultrathinkOff
}

/** count: false for /effort-pilot classify, a test the person runs by hand. */
async function classify($: EngineInterface, text: string, count = true, notice = false, midTurn = false): Promise<Route | null> {
  const task = await taskNow($)
  const words = [text, task, await read($, route), await read($, lastAnswer), notice, midTurn, await noUltrathink($)] as const
  const said = prompt(...words)
  const { route: r, took } = await ask($, said, count)
  if (!r?.asked && !r?.build && !r?.release && !r?.model && !r?.buildModel && !r?.testModel && !r?.test) {
    // An order that may not be taken back, at the end of a plan's work: one more read tells it from the plan's build.
    // A first message read as talk: one more read tells a fact to look up from something to find out. Plan mode carries
    // nothing out and thinks at the plan effort, and a message typed mid-turn changes no effort when it continues the work.
    const line = !r || notice || midTurn || (await read($, planMode)) ? ''
      : mayOrder(task, r) ? PLAN_ORDER_LINE : mayDig(task, r, words[3], config) ? DIG_LINE : ''
    const second = line ? await ask($, prompt(...words, line), count).catch(() => ({ route: null, took: 0 })) : null
    await update($, latency, () => took + (second?.took ?? 0))
    return r && second ? (line === DIG_LINE ? dug : ordered)(r, second.route, config) : r
  }
  // A level read as asked holds for the whole work: read it again and keep only what both reads name. A model is read
  // again too: one read now and then misses the plan's model beside its build model.
  const again = await ask($, said, count).catch(() => ({ route: null, took: 0 }))
  // One read names a model the other does not: a third read decides.
  const third = modelsSplit(r, again.route) ? await ask($, said, count).catch(() => ({ route: null, took: 0 })) : null
  await update($, latency, () => took + again.took + (third?.took ?? 0))
  return agreed(r, again.route, config, third ? third.route : undefined)
}

/** The status line for a route. */
async function statusOf($: EngineInterface, next: Route) {
  const m = await read($, mode)
  // A control turn runs at the person's own effort: the pick is only what the pilot would have sent.
  const control = m === 'auto' && (await read($, arm)) === 'control'
  // Requests on another model than the session's (plan mode's, or one the person asked for) name it. On one the pilot
  // does not steer, the effort is the one asked with it, or the person's own.
  const name = await read($, model)
  const alt = await altModel($, name)
  // The test stage the work holds, last.
  const tag = testTag(await heldTest($))
  const test = tag ? ` · ${tag}` : ''
  if (!control && alt && !managed(alt)) {
    const held = await aim($, name, true)
    return `effort: ${held ? `${SHORT[held]} · you asked` : 'your own'}${next.phase === 'plan' ? ' · plan' : ''} · ${shortModel(alt)}${test}`
  }
  return control
    ? `effort: your own (control turn) · Effort Pilot would pick ${SHORT[next.effort]} · ${next.phase}${test}`
    : `effort${m === 'auto' ? '' : ` (${m})`}: ${label(next)}${alt ? ` · ${shortModel(alt)}` : ''}${test}`
}

/** quiet: the message also switches the model, and the switch's own toast names the effort (wantModel). */
async function settle($: EngineInterface, next: Route, quiet = false) {
  const before = await read($, route)
  await update($, route, () => next)
  await update($, trail, list => [...list, next].slice(-8))
  const m = await read($, mode)
  // A control turn runs at the person's own effort: the pick is only what the pilot would have sent.
  const control = m === 'auto' && (await read($, arm)) === 'control'
  $.ui.status(await statusOf($, next))
  if (!quiet && before && before.effort !== next.effort && m === 'auto' && !control) {
    $.ui.toast(`effort: ${SHORT[before.effort]} → ${label(next)}`)
  }
}

// An effort the person set by hand (/effort, or a plugin's picker that runs it), waiting for their next message: that
// message is read as naming it. A /clear keeps it (the same process goes on); a /resume of another conversation drops it.
let handSet: Effort | null = null
/**
 * The person's next message after an effort set by hand is read as naming that effort, unless it names one itself (or
 * takes one back): an asked effort, so it holds for that work's follow-ups and a new task after it goes back to the
 * pilot's pick (carry). Used once; a message the classifier gave no answer for leaves it waiting.
 */
function handPick(pick: Route | null): Route | null {
  const l = handSet
  if (!pick || !l) return pick
  handSet = null
  if (pick.asked || pick.release) return pick
  return { ...pick, asked: l, effort: l, why: `you set ${l}: ${pick.why}` }
}
/**
 * The person sets the effort by hand: it means what naming it in words means. The work under way takes it now (the
 * status line and what other plugins show say so), and the next message holds it (handPick). Never a control turn.
 * Was: /effort paused the pilot for the rest of the session, so one click on a picker's effort switched it off.
 */
async function setByHand($: EngineInterface, l: Effort) {
  const m = await read($, mode)
  if (m === 'off') return
  handSet = l
  const t = await taskNow($)
  if (t) {
    await setTask($, { ...t, effort: l, asked: l })
    await update($, arm, () => 'auto' as const)
    if (turnPlan) turnPlan = { effort: l, asked: true }
    const r = await read($, route)
    if (r && managed(await modelOf($))) await settle($, { ...r, effort: l, asked: l, kept: false, why: `you set ${l}` }, true)
  }
  // On an asked model the pilot does not manage, the effort held with it moves too, as one asked in words does.
  const w = await read($, wanted)
  if (w && !managedBy(w.model, config)) await update($, wanted, () => ({ ...w, effort: l }))
  if (m === 'auto' && managed(await modelOf($))) $.ui.toast(`Effort Pilot: ${l} for this work, as you set it; a new task goes back to the pilot's pick`)
}

/**
 * The session's own effort as the person last left it, on one model in one conversation: a request that comes with
 * another means they changed it by a way that names no level to a plugin (a keyboard shortcut, the /effort slider, an
 * app's effort picker). Null until a request shows it.
 */
let own: { effort: Effort; model: string; session: string } | null = null
/** What the person did to the effort since the last request: `moved` it by a key or the slider, or `named` it (/effort <level>, taken in already). */
let hand: 'moved' | 'named' | null = null
/** The skill the person typed sets an effort of its own: Claude Code raises that one turn, and no hand moved it. */
let skillEffort = false
/** The running turn's message was read after the effort was moved: it is the one the new effort is for. */
let freshRead = false
/**
 * The effort this request shows the person set by hand, or null. A level Claude Code raises for one turn is not one:
 * a typed skill's own effort, and the xhigh of `ultrathink` (no field marks a raised turn), so an xhigh counts only
 * after a key or the slider. Nor is a change in the middle of a turn, unless they did it: a skill the agent loads
 * brings its effort there.
 */
function movedTo(e: { effort?: string | number; model: string; index: number }, session: string): Effort | null {
  const l = level(e.effort)
  // The skill's effort hides the person's: what they did is read off the next turn.
  if (!l || skillEffort) return null
  const known = own?.session === session && sameModel(own.model, e.model) ? own.effort : null
  const did = hand
  hand = null
  if (!did && (e.index > 0 || l === 'xhigh')) return null
  own = { effort: l, model: e.model, session }
  if (did === 'named' || known === l) return null
  return did === 'moved' || known ? l : null
}
/** The person moved the effort by a way that named no level: the request at hand shows it, so it is taken in here. */
async function movedByHand($: EngineInterface, l: Effort) {
  // The message this turn answers was read after the move: an effort it names itself, or takes back, wins.
  if (freshRead && (turnPick?.asked || turnPick?.release)) return
  await setByHand($, l)
  // Read, so it takes the effort now; one the classifier gave no answer for leaves it to the next message (handPick).
  if (freshRead && !(await read($, blind))) handSet = null
}

/** An effort asked for in words is dropped: the rule chooses again for the work under way. */
async function release($: EngineInterface) {
  const t = await taskNow($)
  if (!t?.asked && !t?.build) return
  const back = unasked(t, config)
  await setTask($, back)
  const r = await read($, route)
  if (r?.asked) await settle($, { phase: back.phase, hard: back.hard, effort: back.effort, why: 'back to the rule' })
}

/** The effort the pilot sets on the main loop's next request on this model; undefined where the person's own stands. */
async function aim($: EngineInterface, name: string, any = false): Promise<Effort | undefined> {
  const m = await read($, mode)
  // The model the request goes on: the session's (name), plan mode's, or one the person asked for.
  const target = (await altModel($, name)) ?? name
  if (target !== name && !managedBy(target, config)) {
    // A model the person asked for that the pilot does not manage: the effort named with it, for as long as it holds;
    // none (the person's own) where effort is one setting of the whole request.
    const w = await read($, wanted)
    return m === 'auto' && w?.effort && w.model === target && !wholeOn(target) ? w.effort : undefined
  }
  // A model the settings name where effort is one setting of the whole request (aside): the person's own effort goes.
  const live = m === 'auto' && managed(target) && (any || (await read($, who)) !== null) && (await read($, arm)) === 'auto'
  if (!live) return undefined
  if (await read($, planMode)) return await planLevel($)
  return (await read($, blind)) ? undefined : (await read($, route))?.effort
}

/**
 * An effort a tool call changed (a plan approved, plan mode entered, a skill that carries a plan out) waits through the
 * steps whose only new input is tool results: on a model that takes effort per message, the engine sends no new level
 * on tool results alone. The line says so, only when the effort or the model moves. waits: the line follows a tool
 * result alone, where the engine sends it as a system message, no new input (an approved plan, plan mode entered), so
 * the effort takes over from the next message; the model, sent per request, moves now. Was: the line said the effort
 * "is now" the new one, while the rest of that turn still went at the old. switched: the approval itself carries the
 * new effort to the next request (approvalSwitches), unless a line stands right behind it: the line waits for the next
 * tool's result. A line that waits is no new input, so the requests after it count at the effort still in effect. Was:
 * they counted at the new one.
 */
async function applyNow($: EngineInterface, purpose: string, line: string | null = null, also: string | null = null, waits = false, switched = false) {
  const name = await read($, model)
  const [w, next, alt] = [await read($, wire), await aim($, name), await altModel($, name)]
  // Another model is entered or left: the line says so, and the request after it goes on that model.
  const moves = lastModel !== null && !sameModel(lastModel, alt ?? name)
  const changed = moves || (!!w && !!next && next !== w)
  if (!line && !changed && !also) return
  const where = !moves ? '' : alt ? `on ${alt}` : `back on the session's model (${name})`
  const later = waits && !switched && !!w && !!next && next !== w
  const own = line ?? (!changed ? null : next
    ? later
      ? `Effort Pilot: ${where ? `${where} now; ` : ''}reasoning effort goes to ${next} from the next message, ${purpose}.`
      : `Effort Pilot: reasoning effort is now ${next}${where ? `, ${where}` : ''}, ${purpose}.`
    : `Effort Pilot: ${alt ? `the model is now ${alt}` : where}, ${purpose}.`)
  const text = [own, also].filter(Boolean).join(' ')
  if (switched && w && next && next !== w) {
    midLine = midLine ? `${midLine} ${text}` : text
    freshInput = true
    return
  }
  // Never throws: the tool has already run, and the hook must hand back its result.
  const added = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } }).catch(err => ({ deny: String(err) }))
  if (added.deny) $.ui.log(`effort-pilot: ${next ?? alt ?? name} waits for the next new input: ${added.deny}`)
  else if (!later) freshInput = true
}

/**
 * A switch of effort was seen to rewrite the prompt cache on this model: it takes effort per request here. From the
 * next request the person's own effort stands, for the rest of the process (a wrong mark lasts one session).
 */
async function rewrote($: EngineInterface, name: string, prev: Step, cur: Step) {
  rewrites.add(name)
  $.ui.log(`effort-pilot: on ${name} a switch from ${prev.effort} to ${cur.effort} read ${cur.cacheRead} of the ${prev.prompt} prompt tokens before it from the cache: effort is one setting per request here; your own effort stands from the next request`)
  $.ui.toast(`Effort Pilot: ${asideText(name, 'usage')}`)
  $.ui.status(`effort: your own · ${asideText(name, 'usage')}`)
  await publish($)
}

/** An approved plan moves the work from planning to building: the build effort, not the planning one. */
async function approved($: EngineInterface, plan: string): Promise<string | null> {
  if ((await read($, mode)) !== 'auto' || !managed(await modelOf($))) return null
  const next = afterPlan(plan, await taskNow($), config)
  await setTask($, next.task)
  await settle($, next.route, !!next.route.model)
  // A model asked for the build takes over now; the line that says so is the one added after the approval.
  await wantModel($, next.route, { plan: false, build: true })
  await ownBuild($, true)
  const line = told
  told = null
  toldOn = null
  return line
}

/**
 * The main loop loads a skill while the work under way is a plan read outside plan mode: no new message comes when the
 * agent moves on from planning to carrying the plan out in the same turn ("plan it all, then implement"), so the skill
 * is read. One that carries the plan out sets what an approved plan sets (the build effort, the build model or the
 * session's own), with the line, toast and status building a plan gets, from the very next request; any other read, or
 * none, changes nothing. Only while the pilot steers the session's turn on a model it manages; plan mode's exit does
 * it there.
 */
async function skillLoaded($: EngineInterface, name: string, args: string) {
  if ((await read($, planMode)) || (await read($, mode)) !== 'auto') return
  if ((await read($, who)) === null || !managed(await modelOf($))) return
  const t = await taskNow($)
  if (t?.phase !== 'plan') return talkSkill($, name, args)
  const { route: pick } = await ask($, skillPrompt(name, args, t), true).catch(() => ({ route: null }))
  const next = forSkill(t, pick, config)
  if (!next) return
  const plans = await forPlans($)
  const fromPlan = await planBound($)
  await setTask($, next.task)
  await update($, blind, () => false)
  const moves = (await forPlans($)) !== plans
  await settle($, next.route, !!next.route.model || moves)
  await publish($)
  // A model asked for the build takes over now; else, off the plan model of the setting, its line says so.
  await wantModel($, next.route, { plan: false, build: true })
  await planSwitch($, plans, fromPlan)
  const line = told
  told = null
  toldOn = null
  await applyNow($, 'for carrying out the plan', line, await testLine($))
}

/**
 * The main loop loads a skill on a turn whose message read as talk: what it loads says whether the agent is answering or
 * has started real work (a design pass, tests, a review), which no new message would tell. The skill is read; real work
 * raises the turn to its effort from the very next request and becomes the work under way, anything else changes
 * nothing. A person's message only: a notification and a headless agent's brief have their own floor. A control turn is
 * read too, so both arms of the comparison count the turn under the same phase; its effort stays the person's.
 */
async function talkSkill($: EngineInterface, name: string, args: string) {
  if (!turnText || (await read($, who)) !== 'person' || !isTalk(await read($, route))) return
  const { route: pick } = await ask($, skillPrompt(name, args, null, turnText), true).catch(() => ({ route: null }))
  const next = forTalkSkill(await read($, route), pick, turnText, config)
  if (!next) return
  const plans = await forPlans($)
  await setTask($, next.task)
  await settle($, next.route, (await forPlans($)) !== plans)
  await publish($)
  // A plan moves the requests on to the plan model where the setting says so (planForPlans), with its line.
  await planSwitch($, plans)
  const line = told
  told = null
  toldOn = null
  await applyNow($, 'for the work this skill does', line)
}

/** Plan mode on the band: its effort, and the plan-mode model where its requests go on one. */
async function planBand($: EngineInterface, name: string) {
  const alt = await altModel($, name)
  if (!alt) return SHORT[await planLevel($)]
  const effort = await aim($, name, true)
  return `${effort ? SHORT[effort] : 'your own effort'} on ${shortModel(alt)}`
}

/**
 * Out of plan mode on the band: the model the person asked for, or the plan-mode model a plan goes on (planForPlans),
 * where requests go on one; else nothing.
 */
async function modelBand($: EngineInterface, name: string) {
  const other = await altOf($, name)
  const alt = other?.model
  if (!alt) return ''
  if (other.source === 'setting') {
    const effort = await aim($, name, true)
    return `plan on ${shortModel(alt)}${effort ? '' : ' at your own effort'} until building starts · `
  }
  const held = managed(alt) ? null : await aim($, name, true)
  return `on ${shortModel(alt)}${managed(alt) ? '' : held ? ` at ${SHORT[held]}` : ' at your own effort'}, as you asked · `
}

/** The test stage on the band: "test: haiku·low · "; empty where the work holds none. */
const testBand = (t: Task | null) => {
  const tag = testTag(t)
  return tag ? `${tag} · ` : ''
}

/** How a route reads on the band, the status line and a toast: an effort the person asked for says so, not a phase. */
const label = (r: Route) => (r.asked ? `${SHORT[r.effort]} · you asked` : `${SHORT[r.effort]} ${r.phase}`)
const describe = (r: Route) => `${SHORT[r.effort]} ${r.phase}${r.hard ? ' (hard)' : ''}${r.continues ? ' (continues)' : ''}${r.kept ? ' (kept)' : ''} — ${r.why}`

// Subagents. Each starts on input of its own (its brief, or a message that wakes it), so an effort set on its first
// request holds for its run. Whoever already decided keeps the decision: an effort the Agent call names, an agent
// that is not a built-in (its definition is its author's), an effort that is not the session's own (declared).
// Only built-in agents that inherited the session's effort, on a managed model, are set: by their brief, not their type.
// An agent type the person lists (the agents setting) is set by its brief like a built-in, over an effort its own
// definition declares: listing it is their choice over its author's. The Agent call's effort and
// CLAUDE_CODE_SUBAGENT_EFFORT still win.
type Decision = {
  route: Route | null
  /** The classifier's own pick for the brief, before the rules after it. */
  pick: Route | null
  task: Task | null
  arm: 'auto' | 'control'
  source: AgentRun['source']
  type: string
  description: string
  checked: boolean
  /** Its type is in the agents setting: steered by its brief over its own effort, and reported in a group of its own. */
  listed: boolean
  acc: typeof EMPTY
  model: string
  /** The parent's model, for a run whose call named none (its definition's model decides, then this one); else null. */
  inherits: string | null
  /**
   * Why the pilot did not steer it, as known at spawn: the Agent call named an effort, CLAUDE_CODE_SUBAGENT_EFFORT is
   * set, the person's own say (shadow mode), a model a switch would rewrite the cache on, or its
   * brief was not classified (none, or no classifier answer), or a resumed run whose brief this module never saw (the
   * plugin reloaded mid-run): its wake-up message is no brief. test: the person's test stage sets it (its model is the
   * one they named for testing, and the call named no effort). null: nothing held it back at spawn.
   */
  held: 'call' | 'env' | 'shadow' | 'aside' | 'test' | 'unread' | 'resumed' | null
  /** The effort the person named for the test stage, for a run on its model (held test); dropped at its first request on a model that takes none. */
  test?: Effort
  /** The level its description shows, set at spawn; null where none is shown. */
  shown: Effort | null
  /** Spawned by another subagent: a rewrite of its description is not reliably shown, so a transcript line tells it. */
  nested: boolean
  /** The level the person was last told for this agent (its description or a transcript line); a resumed run carries it. */
  told: Effort | number | null | undefined
  /** The effort its first request went at, and who set it in a word (absent where the pilot did): for the band. */
  seen?: Effort | number | null
  tag?: string
}
// A message typed mid-turn reaches the model on the next request: that request carries new input.
let freshInput = false
// The permission mode the last approved plan left plan mode for, as the engine named it (approvalSwitches).
let approvedInto: string | undefined
// The origin and text of messages typed mid-turn and not yet delivered: read once they reach the agent, inside the
// turn (turn.step) or as the next turn's prompt when the turn ends first (turn.start).
let queued: string | null = null
let waiting: string[] = []
// The classification of the prompt that started this turn: what it asked for holds if it enters plan mode.
let lastPick: Route | null = null
// The effort plan mode aimed in the main loop's running turn, and whether the person asked for it: the turn's record
// keeps it, though an approved plan moves the work on to the build effort before the turn ends. Null in a turn with no
// plan mode.
let turnPlan: { effort: Effort; asked: boolean } | null = null
// The classifier's own pick for the message that started this turn (a notification's too), before the rules after it:
// the turn's record keeps it beside the effort the rules sent.
let turnPick: Route | null = null
// The person's message the running turn began with, for a skill the agent loads on a turn read as talk (talkSkill).
let turnText = ''
// A prompt.submit ran while the session was idle: the turn that follows is that prompt's, already routed.
let submitted = false
// The main loop's running turn, from its turn.start to its turn.complete; null while the main loop is idle. A prompt
// submitted while only a subagent runs carries that subagent's turn id, yet starts a main-loop turn of its own.
let mainTurn: string | null = null
// A slash command the person typed, from its prompt.submit until the engine expands it for the model (skill.prompt):
// a skill or prompt command, routed then from its line as typed. A built-in that runs on its own (/clear, /model) raises
// no prompt.submit, and one that is never expanded is never routed. Cleared as its turn starts.
let typed: { name: string; text: string; args: string; kind: string } | null = null
/**
 * A typed command the engine did not expand for the model is not routed: whatever turn it starts is no one's the pilot
 * read, so the last turn's `who` must not label it, and the person's own effort stands for it.
 */
async function unrouted($: EngineInterface) {
  if (!typed) return
  typed = null
  await update($, who, () => null)
}
// The unmanaged model an agent type's own definition was last seen to pick (a run whose call named no model went on it,
// not on its parent's): the spawn event does not say it. A run of the type on a managed model ends it.
const ranOn = new Map<string, string>()
const byBrief = new Map<string, Decision>()
const byAgent = new Map<string, Decision>()
// The effort each Agent call named, by its tool_use_id.
const named = new Map<string, unknown>()
// The session's own effort as the main loop last saw it (before the pilot's rewrite), and its model: what a subagent
// on that model inherits. One on another model starts at that model's saved effort or its default.
let sessionEffort: string | number | undefined
let sessionModel: string | undefined
// The main loop's last request and the session it was of, for the cache check (cacheRewritten): an in-process /resume
// goes on in another session, whose prompt and cache are its own.
let lastStep: (Step & { session: string }) | null = null
// The model the main loop's last request went on (the plan-mode model, or the session's): null before the first.
let lastModel: string | null = null
// A model the person asked for whose request got no response in the running turn: dropped if the turn ends on an error.
let refused: string | null = null
// Measuring's one baseline is high: a control turn only where the person's own effort is high (unknown before the
// session's first request: taken as high) and the pilot would send another.
const differs = (effort: Effort) => (sessionEffort === undefined || sessionEffort === 'high') && effort !== 'high'

async function showAgent($: EngineInterface, id: string, d: Decision, status: AgentRun['status']) {
  const row: AgentRun = {
    id, type: d.type, description: d.description, status,
    effort: d.source === 'auto' ? (d.route?.effort ?? null) : null,
    source: d.source, why: d.route?.why ?? '',
    ...(d.seen !== undefined ? { seen: d.seen } : {}), ...(d.tag ? { tag: d.tag } : {}),
  }
  await update($, agents, list => [...list.filter(a => a.id !== id), row].slice(-8))
}

async function keepAgent($: EngineInterface, d: Decision, reason: string) {
  const r = d.route
  if (!r || d.acc.steps === 0 || (d.source !== 'auto' && d.source !== 'control')) return
  await keep($, {
    t: await $.clock.now(), s: await $.session.id(), arm: d.arm, phase: r.phase, hard: r.hard, chosen: r.effort,
    base: d.acc.base, sent: d.acc.sent, model: d.model, steps: d.acc.steps, out: d.acc.out, input: d.acc.input,
    cacheRead: d.acc.cacheRead, cacheWrite: d.acc.cacheWrite, ms: Math.round((await $.clock.now()) - d.acc.at), reason,
    who: 'agent', agent: d.type, ...(d.listed ? { via: 'listed' as const } : {}), trace: d.acc.trace, gen: Math.round(d.acc.gen),
    ...picked(d.pick, r),
  })
}

function tallied(a: typeof EMPTY, sent: Effort | null, base: Effort | null, u: { output_tokens: number; input_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }, took: number) {
  return {
    ...a,
    steps: a.steps + 1,
    gen: (a.gen ?? 0) + took,
    out: a.out + u.output_tokens,
    input: a.input + u.input_tokens,
    cacheRead: a.cacheRead + u.cache_read_input_tokens,
    cacheWrite: a.cacheWrite + u.cache_creation_input_tokens,
    base: a.base ?? base,
    sent: a.sent ?? sent,
    trace: a.trace.length < 60 ? [...a.trace, [sent, u.output_tokens] as [Effort | null, number]] : a.trace,
  }
}

/**
 * What a record keeps of how its effort was reached: the classifier's own pick and whether the rules kept the work's
 * effort over it. Not the why: the classifier words it from the prompt, and records hold no prompt text.
 */
const picked = (pick: Route | null, r: Route) => ({
  ...(pick ? { pick: { phase: pick.phase, hard: pick.hard } } : {}), ...(r.kept ? { kept: true as const } : {}),
})

const level = (x: unknown): Effort | null => (typeof x === 'string' ? (EFFORTS.find(l => l === x) ?? null) : null)

/** Why a subagent goes at the effort its first request carries, in words, and a word for the band (none: the pilot's). */
function reasonOf(d: Decision, name: string): { text: string; tag?: string } {
  if (d.held === 'call') return { text: 'as the call asked', tag: 'call' }
  if (d.held === 'test') return d.test ? { text: 'the test stage you asked for', tag: 'you asked' } : { text: `left as is: ${name} takes no effort level here`, tag: 'own' }
  if (d.held === 'env') return { text: 'CLAUDE_CODE_SUBAGENT_EFFORT', tag: 'env' }
  if (d.held === 'shadow') return { text: 'left as is: Effort Pilot is in shadow mode', tag: 'shadow' }
  if (d.held === 'aside' || aside(name) !== null) return { text: `left at the session's: a switch on ${name} would rewrite the prompt cache`, tag: 'yours' }
  if (d.source === 'skip') return { text: `not managed on ${name}`, tag: 'not managed' }
  if (d.source === 'auto') return { text: 'set by the pilot' }
  if (d.source === 'control') return { text: d.listed ? 'its own, measuring' : 'left at the session\'s, measuring', tag: 'control' }
  if (d.held === 'unread') return { text: 'left as is: its brief was not classified', tag: 'own' }
  if (d.held === 'resumed') return { text: 'left as is: resumed before the pilot saw its brief', tag: 'own' }
  return { text: 'its own', tag: 'own' }
}
const levelText = (l: Effort | number | null | undefined) => (l == null ? null : typeof l === 'number' ? String(l) : SHORT[l])
/** A short description for a line: at most 40 characters. */
const cut = (text: string) => (text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text)
/** A subagent's effort on the band and in stats: the pilot's level, else the one seen with who set it. */
function agentWord(a: AgentRun) {
  if (a.source === 'auto' && a.effort && !a.tag) return SHORT[a.effort]
  const seen = levelText(a.seen)
  if (seen) return `${seen} (${a.tag ?? 'own'})`
  return a.source === 'control' ? 'inherited (control)' : a.source === 'skip' ? 'not managed' : 'its own'
}

export const register: Register = (on, options) => {
  config = configFrom(options)
  measuring = options.measure === true
  const pct = typeof options.controlShare === 'number' ? options.controlShare : 30
  controlShare = Math.min(100, Math.max(0, pct)) / 100
  headless = options.headless === true
  on('session.start', async ($, e, next) => {
    interactive = e.isInteractive
    await credential($)
    await $.command.register({
      name: 'effort-pilot',
      description: 'Effort Pilot: on | shadow | off | stats | report | reset | classify <text>',
    })
    const name = (await $.session.model()) ?? ''
    await update($, model, () => name)
    return next(e)
  })

  // The main loop's agent in a session started with --agent: the classic event names it on the main thread (no agent_id).
  // After a /clear it is the new conversation's first event: the person's choice carried over is taken back there.
  // On an in-process /resume or /branch it follows session.end and names the conversation that goes on, while $ still
  // reads the one left: the choice is taken back once the engine has moved, in a call of its own (clock.after).
  on('classic.SessionStart', async ($, e, next) => {
    if (e.agent_id === undefined) mainAgent = e.agent_type ?? ''
    if (e.source === 'clear') await resume($)
    const c = carried
    if (c && (e.source === 'resume' || e.source === 'fork')) {
      c.same = e.source === 'fork' || e.session_id === c.from
      if (e.session_id === c.from) c.from = null
      if (!c.same) moveOn($)
      $.clock.after(0, () => resume($).catch(err => $.ui.log(`effort-pilot: could not take back the mode and the asked model: ${String(err)}`)))
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    // A conversation left before anything ran in it still holds the choice carried into it.
    await resume($)
    if (e.reason === 'clear' || e.reason === 'resume') {
      const t = await taskNow($)
      const inPlan = await read($, planMode)
      // Over a /clear the line stays in plan mode; an effort or a test stage named for the planning ends with it, an
      // effort set by hand does not.
      const plan = inPlan && (e.reason === 'resume' || ((!t?.asked || handSet !== null) && !testTag(t)))
      carried = { from: e.sessionId, mode: await read($, mode), wanted: await read($, wanted), plan, same: false }
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'effort-pilot' }, async ($, e) => {
    await resume($)
    await credential($)
    const args = e.args.trim()
    const [verb = ''] = args.toLowerCase().split(/\s+/)
    // on also drops an effort the person asked for (in words or with /effort): the pilot's pick again.
    if (verb === 'on' || verb === 'auto') {
      await update($, mode, () => 'auto' as Mode)
      handSet = null
      await release($)
    } else if (verb === 'shadow' || verb === 'off') {
      await update($, mode, () => verb as Mode)
      // Off hands the main loop back to the session's own model and effort: the status line stops naming the pilot's
      // pick and model. Shadow shows what it would pick, marked so.
      if (verb === 'off') {
        await update($, wanted, () => null)
        $.ui.status(undefined)
      } else {
        const r = await read($, route)
        if (r) $.ui.status(await statusOf($, r))
      }
    }
    else if (verb === 'classify') {
      const r = await classify($, args.slice('classify'.length).trim(), false)
      return { text: r ? describe(r) : 'no answer from the classifier' }
    } else if (verb === 'report') {
      if (!measuring) return { text: 'measuring is off: no control turns, no turn records. Turn it on in /config: effort-pilot · measure.' }
      const all = await readReport($)
      // A pane beside the chat where a surface draws one; else (claude -p, a surface that places none) the text.
      const opened = await $.ui.open({ id: PANE, title: PANE_TITLE }).catch(() => null)
      if (opened?.isPlaced) return { text: 'report opened beside the chat' }
      if (opened) await $.ui.close({ id: PANE }).catch(() => undefined)
      return { text: `${report(all.records)}\n\n${all.where}` }
    } else if (verb === 'reset') {
      const n = await serial(() => reset($))
      return { text: n ? `Effort Pilot: cleared ${n} turn records` : 'Effort Pilot: no turn records to clear' }
    } else if (verb === 'stats') {
      const name = await modelOf($).catch(() => '')
      const why = aside(name)
      const t = await read($, tally)
      const rows = EFFORTS.filter(l => t[l]).map(l => `${l}: ${t[l]?.steps} requests, ${t[l]?.out} output tokens`)
      const turns = (await read($, trail)).map(describe)
      const subs = (await read($, agents)).map(a => `${a.type} «${a.description}»: ${agentWord(a)}${a.status === 'running' ? ' · running' : ''}${a.why ? ` — ${a.why}` : ''}`)
      return {
        text: [
          ...(why ? [`Effort Pilot: ${asideText(name, why)}`] : []),
          `turns:\n${turns.join('\n') || 'none yet'}`,
          `subagents:\n${subs.join('\n') || 'none yet'}`,
          `main-loop requests by effort:\n${rows.join('\n') || 'none yet'}`,
        ].join('\n\n'),
      }
    }
    await publish($)
    const name = await modelOf($).catch(() => '')
    const why = aside(name)
    const off = why ? ` · ${asideText(name, why)}` : ''
    const measured = measuring ? ` · measuring, ${Math.round(controlShare * 100)}% control turns` : ''
    const w = await wantedOn($, name)
    const stage = testWords(await heldTest($))
    const planNote = `${w ? ` · on ${w.model}${w.effort ? ` at ${w.effort}` : ''}, as you asked` : ''}${stage ? ` · testing in a subagent ${stage}, as you asked` : ''}${config.planModel ? ` · ${config.planForPlans ? 'plans and plan mode' : 'plan mode'} on ${config.planModel}` : ''}`
    return { text: `Effort Pilot: ${await read($, mode)}${off}${planNote}${measured}` }
  })

  // An effort the person sets by hand (typed, or a plugin's picker that runs /effort) is an asked effort, as in words:
  // the work under way takes it, and the pilot stays on. `/effort auto` drops it: the pilot's pick again.
  on('command.run', { command: 'effort' }, async ($, e, next) => {
    await resume($)
    const result = await next(e)
    const lv = e.args.trim().toLowerCase()
    const l = EFFORTS.find(x => x === lv)
    // With no level it opens the slider, which tells no plugin what was picked: the next request shows it (movedTo).
    hand = lv ? 'named' : 'moved'
    if (l) await setByHand($, l)
    else if (lv === 'auto') {
      handSet = null
      await release($)
    }
    await publish($)
    return result
  }).catch(($, e, next) => next(e))

  // Claude Code's effort shortcuts (Shift+Up, Shift+Down): the key names no level, the next request shows it (movedTo).
  // Ctrl+X = and Ctrl+X - reach no plugin at all, so there the changed effort alone tells.
  for (const action of ['chat:increaseEffort', 'chat:decreaseEffort'] as const) {
    on('ui.key', { component: 'Prompt', action }, ($, e, next) => {
      hand = 'moved'
      return next(e)
    }).catch(($, e, next) => next(e))
  }

  on('command.run', { command: 'model' }, async ($, e, next) => {
    const before = await read($, model)
    const result = await next(e)
    const name = (await $.session.model()) ?? ''
    // The person's own pick of the session's model ends a model asked for in words: a model they name (the session's
    // own too, to come back to it), or a change of model.
    if (e.args.trim() || !sameModel(before, name)) await update($, wanted, () => null)
    await update($, model, () => name)
    await publish($)
    return result
  }).catch(($, e, next) => next(e))

  // Classify each prompt a person sends, and each notification that starts a turn of its own, before the turn starts.
  // A message typed while a turn runs is read as it is submitted, once (heard): a model it asks for is switched to then,
  // and its line goes with the message. It waits in the queue, and once delivered it can change the effort only for the
  // rest of that turn, while the next prompt is classified anyway. It counts only as new input, the moment Claude Code
  // applies an effort asked for mid-turn. If the turn ends before it is delivered, it starts a turn of its own, routed
  // then from that read (turn.start). A slash command typed while a turn runs waits until it ends and is
  // submitted then, as from an idle session: routed as below. Only the main loop's running turn makes a message mid-turn:
  // one submitted while only a subagent works (it carries the subagent's turn id) starts a main-loop turn, routed here.
  // A meta submit is the engine's own, not routed, except a notification's: a subagent's hand-back comes as a meta
  // message from a peer, and is routed like any finished task's result.
  on('prompt.submit', async ($, e, next) => {
    await resume($)
    if (e.origin.kind === 'sdk') interactive = false
    else if (LIVE.has(e.origin.kind)) interactive = true
    // A person's prompt: a newer version installed since this session loaded the plugin is said, once a version.
    if (LIVE.has(e.origin.kind) && !e.isMeta) await newerInstalled($, watch).catch(err => $.ui.log(`effort-pilot: could not read the installed version: ${String(err)}`))
    if (e.turnId !== undefined && mainTurn !== null) {
      if (e.command || e.isMeta || NOTICE.has(e.origin.kind)) return next(e)
      // Read now (one classification, before the message is queued): a switch it asks for goes with it, as a first
      // prompt's does. The engine carries a queued message's context with it; where it did not, the line goes with the
      // main loop's next tool result instead.
      const said = withImage(e.text, e.attachments)
      const line = await heard($, e.origin.kind, [...waiting, said].join('\n\n')).catch(err => {
        $.ui.log(`effort-pilot: could not read the message typed mid-turn: ${String(err)}`)
        return null
      })
      freshInput = true
      queued = e.origin.kind
      waiting.push(said)
      if (!line) return next(e)
      const result = await next({ ...e, context: [...(e.context ?? []), line] })
      if (!result.drop && !result.context?.includes(line)) midLine = midLine ? `${midLine} ${line}` : line
      return result
    }
    submitted = true
    lineGiven = false
    if (e.isMeta && !NOTICE.has(e.origin.kind)) return next(e)
    // A skill or prompt command is expanded for the model beneath (skill.prompt) and routed there.
    if (e.command) {
      typed = { name: e.command.name, text: e.text, args: e.command.args, kind: e.origin.kind }
      const result = await next(e)
      await unrouted($)
      return result
    }
    await begin($, withImage(e.text, e.attachments), e.origin.kind, !!e.isMeta)
    // A model switch this prompt asked for: the model reads that it is done (else it may say it cannot switch), and the
    // person sees the line once the prompt is in. Claude Code's system prompt still names the session's own model, so
    // the line says which model this turn runs on; a later turn on another model is told so by the classic hook below.
    lineGiven = !!told
    const extra = await lines($)
    return next(extra.length ? { ...e, context: [...(e.context ?? []), ...extra] } : e)
  }).catch(($, e, next) => next(e))

  // The engine expands the skill or prompt command the person typed: a turn of model work on their request, routed
  // like a typed prompt from the command's line (`/name args`); with no arguments, with what the command says it does.
  // A skill the Skill tool loads mid-turn is not one.
  on('skill.prompt', async ($, e, next) => {
    const t = typed
    if (t && e.skill === t.name) {
      typed = null
      await begin($, commandText(t.text, t.args, e.frontmatter?.description, e.text), t.kind).catch(err => $.ui.log(`effort-pilot: could not route the command: ${String(err)}`))
      skillEffort = e.frontmatter?.effort !== undefined
      // The command's prompt is what the model reads of this turn's input: a switch's line goes with it.
      lineGiven = !!told
      const extra = await lines($)
      const result = await next(e)
      return extra.length ? { ...result, text: `${result.text}\n\n${extra.join('\n\n')}` } : result
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // Plan mode is the engine's fact: the permission mode it hands every classic hook, read before each turn. Within
  // a turn, plan mode ends when an ExitPlanMode call is approved (tool.call, below), and starts when
  // EnterPlanMode runs. When the new effort takes over: applyNow.
  on('classic.UserPromptSubmit', async ($, e, next) => {
    const plan = e.permission_mode === 'plan'
    // The person left plan mode (Shift+Tab) before this prompt, which was routed as plan mode's: route it again, now.
    const again = !plan && e.agent_id === undefined && (await read($, planMode)) ? planBegun : null
    planBegun = null
    await setPlan($, plan, plan && e.agent_id === undefined && typeof e.prompt === 'string' ? e.prompt : '')
    let extra: string | null = null
    if (again) {
      await begin($, again.text, again.kind, again.handBack, null, true).catch(err => $.ui.log(`effort-pilot: could not route the prompt out of plan mode: ${String(err)}`))
      // A switch the prompt asks for out of plan mode goes with it now, not stale with the next prompt.
      extra = (await lines($)).join('\n\n') || null
    }
    const given = lineGiven
    lineGiven = false
    // Plan mode is known here: a turn whose requests go on another model than the session's is told which.
    if (!extra && !given && e.agent_id === undefined) extra = await stillOn($)
    const result = await next(e)
    return extra ? { ...result, additionalContext: [...(result.additionalContext ?? []), extra] } : result
  }).catch(($, e, next) => next(e))
  // A switch asked for mid-turn whose line did not go with the message: the model reads it with the next tool result.
  // Not with the plan approval's own where that switches the effort: a line there would hold the old one (approvalSwitches).
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined || !midLine || result.deny !== undefined) return result
    if (e.tool === 'ExitPlanMode' && approvalSwitches(engineVersion, approvedInto)) return result
    const line = midLine
    midLine = null
    return { ...result, context: [...(result.context ?? []), line] }
  }).catch(($, e, next) => next(e))
  // The permission mode the approval left plan mode for: the classic PostToolUse of the call reads it, before the call
  // returns here.
  on('classic.PostToolUse', async ($, e, next) => {
    if (e.agent_id === undefined && e.tool_name === 'ExitPlanMode') approvedInto = e.permission_mode
    return next(e)
  }).catch(($, e, next) => next(e))
  on('tool.call', { tool: 'ExitPlanMode' }, async ($, e, next) => {
    if (e.agentId === undefined) approvedInto = undefined
    const result = await next(e)
    if (e.agentId === undefined && !result.deny && !result.isError) {
      // Out of plan mode first, so what the approval sets (the build's effort and model) is read off plan mode.
      await setPlan($, false)
      // The plan as approved (edited at the approval or not): the tool's own record of it. result.text is what the model
      // reads, the plan after a preamble.
      const { plan } = result.result ?? {}
      const line = await approved($, typeof plan === 'string' ? plan : '')
      await publish($)
      await applyNow($, 'for carrying out the approved plan', line, await testLine($), true, approvalSwitches(engineVersion, approvedInto))
    }
    return result
  }).catch(($, e, next) => next(e))
  on('tool.call', { tool: 'EnterPlanMode' }, async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && !result.deny && !result.isError) {
      await setPlan($, true)
      await publish($)
      await applyNow($, 'for planning', null, null, true)
    }
    return result
  }).catch(($, e, next) => next(e))

  // A skill the main loop loads comes back as a message of its own beside the tool result: new input, so the next
  // request takes the effort asked for. During a plan, one that carries the plan out moves the work on to building; on a
  // turn read as talk, one that does real work raises it.
  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && !result.deny && !result.isError) {
      freshInput = true
      await skillLoaded($, String(e.skill ?? ''), typeof e.args === 'string' ? e.args : '')
        .catch(err => $.ui.log(`effort-pilot: could not read the skill loaded: ${String(err)}`))
    }
    return result
  }).catch(($, e, next) => next(e))

  // Tools a search loads go to the model with the next request: new input too, so an effort that waits applies there.
  on('tool.call', { tool: 'ToolSearch' }, async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && !result.deny && !result.isError && result.result?.matches?.length) freshInput = true
    return result
  }).catch(($, e, next) => next(e))

  // An Agent call that names its effort has decided: the spawn it makes is left alone.
  on('tool.call', { tool: 'Agent' }, async ($, e, next) => {
    if (e.effort !== undefined && e.tool_use_id) named.set(e.tool_use_id, e.effort)
    return next(e)
  }).catch(($, e, next) => next(e))

  // Every subagent the pilot may see (not a fork, a teammate or a workflow's agent; a headless run only when steered)
  // gets a decision, so its first request is seen and its effort told: on its description where known at spawn, else
  // in a transcript line then.
  on('agent.spawn', async ($, e, next) => {
    if (e.fork || e.workflow || e.isTeammate || !steered()) return next(e)
    const m = await read($, mode)
    if (m === 'off') return next(e)
    await credential($)
    const resumed = e.resume ? byAgent.get(e.resume.agentId) : undefined
    const builtin = e.provider.plugin === 'engine'
    const listed = listedAgent(e.subagentType, config, builtin)
    // An effort the Agent call names, or the one the person set for every subagent: theirs, nothing to classify.
    const call = named.get(e.tool_use_id)
    named.delete(e.tool_use_id)
    const env = (await $.env.get('CLAUDE_CODE_SUBAGENT_EFFORT').catch(() => undefined))?.trim()
    const held: Decision['held'] = call !== undefined ? 'call'
      // A message that wakes an agent the call set (SendMessage, no Agent call) is no brief: the call's effort holds.
      : e.resume && resumed?.held === 'call' ? 'call'
      : env ? 'env'
      : m !== 'auto' ? 'shadow'
      // Where a switch would rewrite the prompt cache, the subagent keeps the session's effort: nothing to classify.
      : aside(e.model ?? e.parentModel) !== null ? 'aside'
      // The test stage the person named: a run on its model whose call named no effort goes at the effort named for it,
      // on a model the pilot does not manage too (their words win there). A run it set keeps it when a message wakes it.
      : e.resume && resumed?.held === 'test' ? 'test'
      : !e.resume && (await testFor($, e.model)) ? 'test'
      // A resumed run with no brief seen (the plugin reloaded since its spawn), or whose brief was not classified, on
      // this wake-up or an earlier one: the message that wakes it is no brief, so it keeps the effort it carries.
      : e.resume && resumed?.held === 'unread' ? 'unread'
      : e.resume && (!resumed || resumed.held === 'resumed') ? 'resumed'
      : null
    const d: Decision = {
      route: null, pick: null, task: resumed?.task ?? null, arm: 'auto', source: 'own', type: e.subagentType,
      description: e.description, checked: false, listed, acc: { ...EMPTY, at: await $.clock.now() }, model: '',
      inherits: e.model === undefined && !e.resume ? e.parentModel : null,
      held, shown: null, nested: e.parentAgentId !== undefined, told: resumed?.told,
      ...(held === 'test' ? { test: e.resume ? resumed?.test : await testFor($, e.model) } : {}),
    }
    // The model this run is expected on, where the call names none: a woken agent's own, or the one its type's definition
    // was seen to pick. On one the pilot leaves alone there is nothing to classify or show: its first request tells it.
    const usual = e.model !== undefined ? undefined : e.resume ? resumed?.model : ranOn.get(e.subagentType)
    if (!held && (builtin || listed) && (!usual || managed(usual))) {
      const read0 = e.prompt.trim()
        ? (await ask($, briefPrompt(e.subagentType, e.description, e.prompt, d.task, await noUltrathink($)), true).catch(() => ({ route: null }))).route
        : null
      // A brief is the calling agent's text, not the person's: a level it seems to name is no ask.
      const pick = read0 && fromBrief(read0, config)
      if (pick) {
        const carried = d.task ? carry(d.task, pick, e.prompt, config) : { route: pick, task: { phase: pick.phase, hard: pick.hard, effort: pick.effort, text: e.prompt } }
        d.route = forAgent(carried.route, config)
        d.pick = pick
        d.task = carried.task
        // A listed agent's own effort is its definition's (high, as such agents declare), whatever the session's: the
        // control run goes at it.
        d.arm = (listed ? d.route.effort !== 'high' : differs(d.route.effort)) && Math.random() < share() ? 'control' : 'auto'
        d.source = d.arm === 'auto' ? 'auto' : 'control'
      } else d.held = 'unread'
    }
    // Shown on the agent's line in the transcript where known now and it will hold: the pilot's level on a model it
    // steers, or the level the call or the setting names (a number is left out). A resumed run keeps its description.
    const known = d.source === 'auto' && managed(e.model ?? e.parentModel) ? d.route!.effort
      : held === 'call' ? level(call) : held === 'env' ? level(env!.toLowerCase())
      : held === 'test' && d.test && !wholeOn(e.model!) ? d.test : null
    let description = e.description
    if (known && !e.resume) {
      d.shown = known
      description = `${e.description} · effort ${SHORT[known]}`
    }
    byBrief.set(e.prompt, d)
    const result = await next({ ...e, description })
    if (result.agentId) {
      byAgent.set(result.agentId, d)
      byBrief.delete(e.prompt)
      await showAgent($, result.agentId, d, 'running')
    }
    return result
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      mainTurn = e.turnId
      planBegun = null
      await resume($)
      // No prompt.submit before this turn and a message still queued: the turn is that message's, read only now.
      const kind = queued
      const pre = early
      queued = null
      waiting = []
      early = null
      await unrouted($)
      if (!submitted && kind && e.text.trim()) {
        await begin($, e.text, kind, false, pre)
        await tell($)
        // No context reaches the model here: the line standing() left was this message's, not a later prompt's.
        stand = null
      }
      submitted = false
      const at = await $.clock.now()
      await update($, acc, () => ({ ...EMPTY, at }))
      const plan = await read($, planMode)
      await update($, planned, () => plan)
      const t = plan ? await taskNow($) : null
      turnPlan = plan ? { effort: t?.asked ?? config.plan, asked: !!t?.asked } : null
    } else if (!byAgent.has(e.agentId)) {
      const d = byBrief.get(e.text)
      if (d) {
        byAgent.set(e.agentId, d)
        byBrief.delete(e.text)
      }
    }
    return next(e)
  })

  // Every request of the main loop on a managed model goes at the turn's effort; a managed subagent's at its own.
  // The model is never changed, but for the main loop's requests in plan mode where planModeModel names one.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) {
      const d = byAgent.get(e.agentId)
      if (!d) return yield* next(e)
      if (!d.checked) {
        d.checked = true
        d.model = e.model
        // A run on its parent's unmanaged model tells nothing of its definition: it may only inherit.
        if (d.inherits !== null && managed(e.model)) ranOn.delete(d.type)
        else if (d.inherits !== null && !sameModel(e.model, d.inherits)) ranOn.set(d.type, e.model)
        // A model the pilot leaves alone, a number, or on the session's model an effort that is not the one the session
        // hands down: declared. On another model the effort is that model's saved one or its default, which no one
        // chose for this agent: steered by its brief. A listed agent's declared effort is not its decision.
        // The test stage's effort goes where the model takes a level that is the engine's, not a number the person set,
        // and where a level costs no prompt cache (as an effort asked with a model for the main loop).
        if (d.held === 'test') {
          if (typeof e.effort !== 'string' || wholeOn(e.model)) d.test = undefined
        } else if (!managed(e.model)) d.source = 'skip'
        else if (typeof e.effort === 'number') d.source = 'own'
        else if (!d.listed && sessionEffort !== undefined && sameModel(e.model, sessionModel) && e.effort !== sessionEffort) d.source = 'own'
        // What this request goes at, and why: told once a run in a transcript line where its description did not show
        // it, or always for a nested agent; a resumed run only when its effort changed.
        const goes = d.source === 'auto' ? d.route!.effort : (d.test ?? e.effort ?? null)
        const why = reasonOf(d, e.model)
        d.seen = goes
        d.tag = why.tag
        if ((d.nested || d.shown !== goes) && goes !== d.told) {
          const at = levelText(goes)
          $.ui.log(`${d.type} «${cut(d.description)}» — ${at ? `effort ${at}` : 'no effort level'} (${why.text})`)
        }
        d.told = goes
        await showAgent($, e.agentId, d, 'running')
      }
      const effort = d.source === 'auto' ? d.route?.effort : d.test
      const began = await $.clock.now()
      const result = yield* next(effort ? { ...e, effort } : e)
      const took = (await $.clock.now()) - began
      if (result?.usage) d.acc = tallied(d.acc, effort ?? level(e.effort), level(e.effort), result.usage, took)
      return result
    }
    await resume($)
    await credential($)
    sessionEffort = e.effort ?? sessionEffort
    sessionModel = e.model
    const session = await $.session.id()
    const known = await read($, model)
    if (known !== e.model) {
      // The session's own model changed (the person's /model, a fallback): a model asked for in words ends with it.
      if (known && !sameModel(known, e.model)) await update($, wanted, () => null)
      await update($, model, () => e.model)
      await publish($)
    }
    // New input: the turn's first request, or one that carries a message typed before it was sent (one typed while
    // it runs waits for the next request).
    const input = e.index === 0 || freshInput
    if (input) freshInput = false
    if (input && e.index > 0) {
      const kind = queued
      const texts = waiting
      const pre = early
      queued = null
      waiting = []
      early = null
      // A message typed mid-turn goes with this request: its read applies now, so this request already goes at its effort.
      if (kind && texts.length) await delivered($, kind, texts.join('\n\n'), pre).catch(err => $.ui.log(`effort-pilot: could not read the message typed mid-turn: ${String(err)}`))
    }
    const moved = movedTo(e, session)
    if (moved) await movedByHand($, moved)
    freshRead = false
    // A number is the person's own effort: it goes as they set it.
    const effort = typeof e.effort === 'string' ? await aim($, e.model) : undefined
    // Plan mode's model, or one the person asked for: e.model stays the session's own on every step.
    const other = await altOf($, e.model)
    const alt = other?.model
    const goes = alt ?? e.model
    // Other plugins show what this request goes at and on (a turn the pilot does not route goes at the person's own).
    await shown($, effort, other)
    const asked = alt !== undefined && (await read($, wanted))?.model === alt
    lastModel = goes
    const began = await $.clock.now()
    let result: TurnStepResult
    try {
      result = yield* next(effort || alt ? { ...e, ...(alt ? { model: alt } : {}), ...(effort ? { effort } : {}) } : e)
    } catch (err) {
      if (asked) refused = alt!
      throw err
    }
    // No response at all on a model the person asked for: if the turn then ends on an error, the API refused it.
    if (asked && !result?.usage && result?.stopReason == null) refused = alt!
    const took = (await $.clock.now()) - began
    const base = level(e.effort)
    // What actually went: the asked effort on a step with new input, else the one already in effect.
    if (input) await update($, wire, () => effort ?? base)
    const sent = (await read($, wire)) ?? effort ?? base
    const u = result?.usage
    if (u) {
      // The model the request went on: a request on another model than the one before has no cache to read, which
      // tells nothing of the effort (cacheRewritten compares only requests on one model).
      const cur = { model: goes, effort: sent, messageCount: e.messageCount, prompt: promptOf(u), cacheRead: u.cache_read_input_tokens, at: began }
      const prev = lastStep?.session === session ? lastStep : null
      // A conversation's first request: none before it in this process (the last one seen, if any, was of another
      // session: a /clear, an in-process /resume), or the conversation began again.
      lastStep = { ...cur, session, at: began + took, first: !prev || e.messageCount < prev.messageCount }
      if (managed(goes) && cacheRewritten(prev, { ...cur, input })) await rewrote($, goes, prev!, cur)
      await update($, acc, a => ({ ...tallied(a, sent, base, u, took), ...(alt ? { model: alt } : {}), ...(asked ? { askedModel: true as const } : {}) }))
    }
    if (sent && u && managed(e.model)) {
      await update($, tally, t => ({ ...t, [sent]: { steps: (t[sent]?.steps ?? 0) + 1, out: (t[sent]?.out ?? 0) + u.output_tokens } }))
    }
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) {
      const d = byAgent.get(e.agentId)
      if (d) {
        await keepAgent($, d, e.reason).catch(err => $.ui.log(`effort-pilot: could not keep the subagent run: ${String(err)}`))
        await showAgent($, e.agentId, d, 'done')
        d.acc = { ...EMPTY, at: await $.clock.now() }
      }
      return result
    }
    mainTurn = null
    midLine = null
    // A model the person asked for that the API refused (unknown, not available to them): back to the session's own,
    // once; the next turn goes there.
    const gone = refused
    refused = null
    if (gone && e.reason === 'error' && (await read($, wanted))?.model === gone) {
      await update($, wanted, () => null)
      await publish($)
      const name = await read($, model)
      told = `Effort Pilot: ${gone} is not available here; back on the session's model (${name}).`
      $.ui.toast(`Effort Pilot: ${gone} is not available here; back on ${name}`)
      $.ui.status(`effort: back on ${shortModel(name)} · ${gone} is not available`)
      await tell($)
    }
    const faulted = lastPick?.faulted
    const own = turnPick
    const aimed = turnPlan
    lastPick = null
    turnPlan = null
    turnPick = null
    await update($, lastAnswer, () => result.text.slice(-1500))
    const r = await read($, route)
    const a = await read($, acc)
    const m = await read($, model)
    const w = await read($, who)
    const cls = await read($, spend)
    await update($, spend, () => NONE)
    // Only turns the pilot routed and classified.
    if (r && w && a.steps > 0 && managed(m) && (await read($, mode)) === 'auto' && !(await read($, blind))) {
      const plan = await read($, planned)
      await keep($, {
        t: await $.clock.now(), s: await $.session.id(), arm: await read($, arm),
        phase: plan ? 'plan' : r.phase, hard: r.hard, chosen: plan ? (aimed?.effort ?? config.plan) : r.effort,
        base: a.base, sent: a.sent, model: a.model ?? m, steps: a.steps, out: a.out, input: a.input,
        cacheRead: a.cacheRead, cacheWrite: a.cacheWrite, ms: Math.round((await $.clock.now()) - a.at), reason: e.reason, cls,
        who: w, ...(sessionAgent() ? { agent: sessionAgent(), via: 'session' as const } : {}), trace: a.trace, gen: Math.round(a.gen), ...(faulted ? { faulted: true } : {}), ...(r.asked || (plan && aimed?.asked) || a.askedModel ? { asked: true as const } : {}),
        ...picked(own, r), ...(plan ? { planMode: true as const } : {}),
      }).catch(err => $.ui.log(`effort-pilot: could not keep the turn: ${String(err)}`))
    }
    // An unanswered classification holds for its own turn only.
    if (await read($, blind)) {
      await update($, blind, () => false)
      await publish($)
    }
    return result
  })

  // The report pane: the read kept when it opened; Refresh reads the records again.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const refresh = () => void readReport($).catch(err => $.ui.log(`effort-pilot: could not read the turn records: ${String(err)}`))
    return drawBoard($.ui.resolve(e), await read($, board), e.props.bodyColumns, refresh)
  })

  // The band above the prompt: the effort now, how it got here, and why; then the subagents and theirs.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const current = await read($, model)
    const r = await read($, route)
    const m = await read($, mode)
    const { Box, Text } = $.ui.resolve(e)
    const below = await next(e)
    await credential($)
    const why = aside(current)
    if (why) {
      return (
        <Box flexDirection="column">
          <Text dimColor>⏵ Effort Pilot: {asideText(current, why)}</Text>
          {below}
        </Box>
      )
    }
    if (!managed(current)) {
      if (r === null) return below
      return (
        <Box flexDirection="column">
          <Text dimColor>⏵ Effort Pilot: off on {current} (it manages {config.models.join(', ') || 'no models'}) — set effort yourself</Text>
          {below}
        </Box>
      )
    }
    if (r === null) return below
    const [list, ms, w, subs] = [await read($, trail), await read($, latency), await read($, who), await read($, agents)]
    // The running agents first, then the latest finished (the list holds the newest last).
    const shown = subs.filter(a => a.status === 'running').concat(subs.filter(a => a.status === 'done').reverse()).slice(0, 4)
    // A control turn goes at the person's own effort: say that effort first, and the pilot's pick only as what it
    // would have been, so the pick is never read as the effort in force.
    // No answer from the classifier: the person's own effort, not the last pick, which the trail still ends on.
    if (m === 'auto' && (await read($, blind)) && !(await read($, planMode))) {
      const own = sessionEffort ?? (await read($, wire))
      return (
        <Box flexDirection="column">
          <Box gap={1}>
            <Text bold color="claude">⏵ effort{own ? ` ${SHORT[own as keyof typeof SHORT] ?? own}` : ''}</Text>
            <Text color="warning">your own: the classifier gave no answer for this message</Text>
          </Box>
          {below}
        </Box>
      )
    }
    if (m === 'auto' && (await read($, arm)) === 'control') {
      // The session's own setting as the last request carried it; before any request, the one last in effect.
      const own = sessionEffort ?? (await read($, wire))
      return (
        <Box flexDirection="column">
          <Box gap={1}>
            <Text bold color="claude">⏵ effort{own ? ` ${SHORT[own as keyof typeof SHORT] ?? own}` : ''}</Text>
            <Text color="warning">control turn: your own effort, not Effort Pilot's (a share of turns, to measure it)</Text>
          </Box>
          <Text dimColor>Effort Pilot would pick {SHORT[r.effort]} {r.phase} · {r.why}</Text>
          {below}
        </Box>
      )
    }
    return (
      <Box flexDirection="column">
        <Box gap={1}>
          <Text bold color="claude">⏵ effort{m !== 'auto' ? ` (${m})` : ''}</Text>
          {list.slice(-6).map((x, i, all) => (
            <Text key={`t${i}`} dimColor={i < all.length - 1} bold={i === all.length - 1}>
              {i > 0 ? '→ ' : ''}{label(x)}
            </Text>
          ))}
        </Box>
        <Text dimColor>{(await read($, planMode)) ? `plan mode → ${await planBand($, current)} · ` : await modelBand($, current)}{testBand(await heldTest($))}{w === 'notification' ? 'notification · ' : ''}{r.why}{ms ? ` · classified in ${(ms / 1000).toFixed(1)}s` : ''}</Text>
        {shown.length ? (
          <Text dimColor>
            subagents: {shown.map(a => `${a.type} «${a.description.slice(0, 28)}» ${agentWord(a)}${a.status === 'done' ? ' ✓' : ''}`).join(' · ')}
          </Text>
        ) : null}
        {below}
      </Box>
    )
  })
}
