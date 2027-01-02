import type { ArmRead, Config, Effort, MeasureRead, Phase, PhaseRead, ReportData, Route, Spend, Task, TurnRecord, Who } from '../types'

export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
export const PHASES: readonly Phase[] = ['plan', 'analyze', 'implement', 'fix', 'trivial', 'chat']

/** The settings' defaults: the effort table and the models it applies to. */
export const DEFAULTS: Config = { plan: 'high', analyze: 'high', build: 'medium', hardBuild: 'high', talk: 'low', models: ['opus', 'fable'], agents: [], sessionAgent: '', planModel: '', planForPlans: false }

/**
 * The settings as the plugin's options hold them (userConfig): a missing or unknown value falls back to its default,
 * so a bad entry in settings never stops the plugin.
 */
export function configFrom(options: Readonly<Record<string, unknown>>): Config {
  const effort = (key: string, fallback: Effort) => EFFORTS.find(x => x === options[key]) ?? fallback
  const listed = typeof options.managedModels === 'string'
    ? options.managedModels.split(',').map(x => x.trim().toLowerCase()).filter(Boolean)
    : DEFAULTS.models
  const agents = typeof options.agents === 'string' ? options.agents.split(',').map(x => x.trim().toLowerCase()).filter(Boolean) : DEFAULTS.agents
  const sessionAgent = typeof options.sessionAgent === 'string' ? options.sessionAgent.trim() : DEFAULTS.sessionAgent
  const planModel = typeof options.planModeModel === 'string' ? options.planModeModel.trim() : DEFAULTS.planModel
  return {
    plan: effort('planEffort', DEFAULTS.plan),
    analyze: effort('analyzeEffort', DEFAULTS.analyze),
    build: effort('buildEffort', DEFAULTS.build),
    hardBuild: effort('hardBuildEffort', DEFAULTS.hardBuild),
    talk: effort('talkEffort', DEFAULTS.talk),
    models: listed,
    agents,
    sessionAgent,
    planModel,
    planForPlans: options.planModelForPlans === true,
  }
}

/**
 * An agent type the settings list (agents): steered by its brief like a built-in, even where its own definition sets an
 * effort. An entry names one type exactly, case aside: a plugin's agent (`plugin:agent`) or a person's or project's own
 * (`reviewer`, from ~/.claude/agents or .claude/agents); `plugin:*` names every agent of a plugin, `*` every agent that
 * is not a built-in.
 */
export function listedAgent(type: string, config: Config = DEFAULTS, builtin = false) {
  const t = type.trim().toLowerCase()
  return t !== '' && config.agents.some(x => (x === '*' ? !builtin : x.endsWith(':*') ? t.startsWith(x.slice(0, -1)) : t === x))
}

/** The models whose effort the plugin sets: a name holding one of the configured words. Others are left to the person. */
export function managed(model: string | null | undefined, config: Config = DEFAULTS) {
  const m = (model ?? '').toLowerCase()
  return m !== '' && config.models.some(x => m.includes(x))
}

/**
 * Why a model's effort is one setting of the whole request, so that changing it rewrites the conversation's prompt
 * cache; null where the effort goes per message and a change costs no cache.
 * - model: Claude 4.x and older, and of the 5 generation Opus 5, Sonnet 5, Haiku 5 and Fable 5 (per message from Opus,
 *   Sonnet and Haiku 5.5 and Fable 5.1 on, as Claude Code's model catalog gives them per-turn effort);
 * - provider: no first-party Anthropic credential (Bedrock, Vertex, Foundry, a gateway) on a Claude Code older than
 *   PROVIDER_PER_MESSAGE; from that release the newer models take effort per message there too;
 * - number: the effort is a number, which goes out with every request;
 * - usage: a switch was seen to rewrite the cache (cacheRewritten), on a model not known here.
 * A model not known here counts as per message: the usage check catches it.
 */
export type Aside = 'model' | 'provider' | 'number' | 'usage'
/**
 * A model id's family and version in the newer naming, which puts the family first: claude-opus-4-6,
 * claude-sonnet-4-5-20250929, claude-fable-5-1[1m]. A minor version is one or two digits; eight are a date. Null for
 * another naming.
 */
export function versionOf(model: string | null | undefined) {
  const v = /(?:^|[^a-z])(opus|sonnet|haiku|fable)[-\s](\d+)(?:[-.](\d{1,2}))?(?![0-9])/.exec((model ?? '').toLowerCase())
  return v ? { family: v[1]!, major: Number(v[2]), minor: v[3] === undefined ? undefined : Number(v[3]) } : null
}
/** Per family, the first minor version of the 5 generation that takes effort per message. */
const PER_MESSAGE_FROM: Record<string, number> = { opus: 5, sonnet: 5, haiku: 5, fable: 1 }
/**
 * The first Claude Code release that sends effort per message without a first-party login: on Bedrock and Vertex
 * before it, effort went only as the request's top-level setting, so every switch rewrote the prompt cache.
 */
export const PROVIDER_PER_MESSAGE = '2.1.347'
/**
 * The first Claude Code release where approving a plan can switch the effort by itself: an approval that leaves plan
 * mode for a mode that asks for fewer permissions (APPROVAL_MODES) adds the engine's own note of that mode, which
 * counts as new input. A line of the pilot's right behind the approval would undo that: the engine then holds the
 * plan's effort until the next message, as it always did before this release.
 */
export const APPROVAL_SWITCHES = '2.1.348'
/** The permission modes whose approval switches the effort; `default` (each edit approved by hand) adds no note. */
const APPROVAL_MODES = ['auto', 'acceptEdits', 'bypassPermissions']
/** An approval into this permission mode, on this Claude Code, sends the build's effort with the very next request. */
export const approvalSwitches = (engine: string | null | undefined, mode: string | null | undefined) =>
  atLeast(engine, APPROVAL_SWITCHES) && APPROVAL_MODES.includes(mode ?? '')
/** A Claude Code version (`2.1.347`, `2.1.347-dev.…`) is this release or later; false for none or another spelling. */
export function atLeast(version: string | null | undefined, min: string) {
  const parts = (v: string) => /^(\d+)\.(\d+)\.(\d+)/.exec(v.trim())?.slice(1).map(Number)
  const a = parts(version ?? ''), b = parts(min)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) if (a[i]! !== b[i]!) return a[i]! > b[i]!
  return true
}
/** engine: the Claude Code version the session runs on; without one, a login other than Anthropic's stands aside. */
export function wholeRequest(model: string | null | undefined, firstParty: boolean, effort?: string | number, engine?: string): Aside | null {
  const m = (model ?? '').toLowerCase()
  if (m) {
    // The older naming puts the generation first: claude-3-5-sonnet, claude-2.1.
    if (/claude-\d/.test(m)) return 'model'
    // The newer one puts the family first (versionOf).
    const v = versionOf(m)
    if (v) {
      if (v.major < 5) return 'model'
      const from = PER_MESSAGE_FROM[v.family]
      if (v.major === 5 && from !== undefined && (v.minor ?? 0) < from) return 'model'
    }
  }
  if (!firstParty && !atLeast(engine, PROVIDER_PER_MESSAGE)) return 'provider'
  if (typeof effort === 'number') return 'number'
  return null
}
/** The effort goes per message on this model and setup: switching it costs no prompt cache. */
export const perMessage = (model: string | null | undefined, firstParty: boolean, effort?: string | number, engine?: string) => wholeRequest(model, firstParty, effort, engine) === null
/** One model under two spellings: case aside, and a trailing tag such as [1m] dropped. */
export const sameModel = (a: string | null | undefined, b: string | null | undefined) => {
  const bare = (m: string | null | undefined) => (m ?? '').trim().toLowerCase().replace(/\[[^\]]*\]$/, '')
  return bare(a) !== '' && bare(a) === bare(b)
}

/** A model's name, short, for the status line and the band: claude-fable-5-2 → fable-5-2; an alias as it is. */
export const shortModel = (model: string) => model.trim().replace(/^claude-/i, '')

/**
 * The model the classifier read as asked for, as Claude Code takes it: an alias (`sonnet`), or a full id when a version
 * is named (`fable 5.1` → `claude-fable-5-1`). Undefined for none or anything else.
 */
export function modelId(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const m = /^\s*(?:claude[\s-]+)?(opus|sonnet|haiku|fable)(?:[\s-]*(\d+)(?:[.\-](\d{1,2}))?)?\s*$/i.exec(v)
  if (!m) return undefined
  const family = m[1]!.toLowerCase()
  return m[2] ? `claude-${family}-${m[2]}${m[3] ? `-${m[3]}` : ''}` : family
}
/** An asked model is this session model: the same id, or a bare family (an alias) the session's model belongs to. */
export const isModel = (asked: string, session: string | null | undefined) =>
  sameModel(asked, session) || (!versionOf(asked) && versionOf(session)?.family === asked.trim().toLowerCase())

/** How the band, the status and stats say the pilot stands aside on a model (after "Effort Pilot: "). */
export function asideText(model: string, why: Aside) {
  const detail = { model: '', provider: ` (no first-party Anthropic login: Bedrock, Vertex, Foundry or a gateway; Claude Code ${PROVIDER_PER_MESSAGE} or later sets it per message there)`, number: ' (your effort is a number)', usage: ' (a switch was seen to rewrite the prompt cache)' }[why]
  return `off on ${model} — effort is one setting per request here${detail}, so a change would rewrite the prompt cache; your own effort stands`
}

/**
 * One main-loop request as the cache check needs it. at: when it started (cur) or ended (prev), in ms. first: the
 * conversation's first request the pilot saw, or its first after another conversation (an in-process /resume).
 */
export type Step = { model: string; effort: string | number | null; messageCount: number; prompt: number; cacheRead: number; at: number; first?: boolean }
/** Below this the API caches nothing, and five minutes is the cache's life: a miss after either tells nothing. */
const CACHED = 4096
const LIFE = 5 * 60_000
/** The whole prompt a request carried: uncached, read from the cache and written to it. */
export const promptOf = (u: { input_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }) =>
  u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
/**
 * A request with new input went at another effort than the one before it, on the same model, with the conversation
 * only grown and the cache still alive and read, yet lost part of the prompt before it from the cache: the effort is
 * one setting of the whole request here. With the cache kept, the request reads back about all of the prompt before
 * it (Claude Code caches up to the last message); a rewrite often reads only the system and tools prefix, which on a
 * short conversation is over half the prompt. So it is judged by what was not read back: at least CACHED tokens (a
 * smaller loss costs nothing worth acting on) and more than a fifth of the prompt before it. Never against the
 * conversation's first request: Claude Code itself sends part of the first turn again on the second (its start-of-session
 * context), so the second request reads back only the system and tools prefix whatever the effort, a switch or none.
 */
export function cacheRewritten(prev: Step | null, cur: Step & { input: boolean }) {
  if (!prev || prev.first || !cur.input) return false
  if (cur.effort === null || prev.effort === null || cur.effort === prev.effort) return false
  if (cur.model !== prev.model || cur.messageCount < prev.messageCount) return false
  if (cur.at - prev.at >= LIFE || prev.cacheRead <= 0 || prev.prompt < CACHED) return false
  const lost = prev.prompt - cur.cacheRead
  return lost >= CACHED && lost > prev.prompt / 5
}

/**
 * The rule: the plan effort only for a plan, which is plan mode or the person explicitly asking for one;
 * a hard question the analyze effort; building the build effort, the hard-build one when hard; talk and small edits
 * the talk effort.
 */
export function effortFor(phase: Phase, hard: boolean, planMode = false, config: Config = DEFAULTS): Effort {
  if (planMode) return config.plan
  switch (phase) {
    case 'plan':
      return config.plan
    case 'analyze':
      return config.analyze
    case 'implement':
    case 'fix':
      return hard ? config.hardBuild : config.build
    case 'trivial':
    case 'chat':
      return config.talk
  }
}

export const SYSTEM = `You classify one message a person sends to a coding agent (Claude Code), to set how hard the agent thinks on this turn. Reply with one JSON object and nothing else:
{"phase":"plan|analyze|implement|fix|trivial|chat","hard":true|false,"continues":true|false,"restate":true|false,"asked":"low|medium|high|xhigh|max|auto|none","build":"low|medium|high|xhigh|max|none","faulted":true|false,"why":"<=8 words"}

- plan: ONLY when the person explicitly asks you to make a plan: to plan, design or lay out how something will be built before building it, or to redo a plan. Anything else is not plan: a request to build or change something ("can you make it so that…", "add…", "¿puedes hacer que…?") is implement; a question, an analysis, research or "think about X" without asking for a plan is analyze or chat.
- analyze: reason through a hard question or investigate something, with nothing to build: a subtle bug's cause to explain, a trade-off to judge, a proof, "think carefully whether…". Also: why something is slow or fails, how something works or will work under the hood, whether a claim is technically true (and what to tell a user about it), whether we could or should do something ("don't you think we should…?").
- implement: carry out an agreed plan or build a clear, scoped feature or change; write tests; refactor. "go", "do it", "давай", "ja, setz das um" right after a plan is implement. A message that orders an action (start it, run it again, test it now, buy or pay, delete, merge, push, deploy, log in) is implement or fix, never chat or trivial.
- fix: correct, finish or adjust something already built: a bug, a failing test, a review comment, "this is wrong, redo X".
- trivial: a tiny edit (rename, typo, one line, a config value); a word to go on with nothing new to build: "ok", "continue", or "done"/"готово" when the person did what the agent asked of them (trivial even after a plan).
- chat: a question about what was done, an explanation of the agent's answer, a summary, status, small talk.
hard (only for implement and fix): what the agent itself will do on this turn, not how hard or important the subject is. true when it does the hard part itself: investigates a bug of unknown cause, writes tricky or many-file code (a redesign or rework of a screen or flow too), or runs a risky operation (merge, push, deploy, deletes, production data, money): an order to push, merge, deploy, release or delete is hard. false when it briefs or messages a subagent, relays a result, records a decision, runs a known command, or changes a look, wording, order or colour.
continues: true only when the message is about the same subject as the work under way, and that work is not finished: it adds a requirement, refines or narrows it, asks a question about it or about the agent's findings so far, answers the agent's question, or pushes back on its reasoning; a word to go on ("done", "ok", "готово") when the agent's last answer said more of that work is to come. false when it is about another subject (a side question, however short, is not part of the work), starts a different task, only closes the work (thanks, ok, a recap after it is done). On the first turn it is false.
restate: true when the message only asks to restate the agent's last answer with nothing new to work out: translate it, shorten it, rephrase it simpler, reformat it, repeat it. A question about the answer, a doubt about it or a request to check it is not restate.
asked: the effort level the person tells the agent to think at itself, now, for the work this message hands it, in any words or language ("do it on high", "hazlo en xhigh", "medium is enough", "think at max"); for a message that asks for a plan, the level named for making the plan ("plan it on max"). none when the message names no level for it. Talking about effort is not asking: a level named as a default, a rule or a setting (for a tool, a plugin, an autopilot, a config), as what some kind of work should get in general, or as the subject of the code to change ("make the autopilot default to high for fixes", "nach einem Plan soll es medium sein" are not asking); a model's name. When unsure, none. The word "ultrathink" (Claude Code's own keyword) is asked xhigh, never max, in a message that asks for a plan too, unless it is quoted or talked about.
asked is auto when the person takes back a level they named before and lets the effort be chosen again ("back to auto", "vuelve a automático").
build: the effort level the person tells the agent to carry out a plan at, once it is made ("plan it, then implement on high"); none otherwise. The same: talking about effort in general is not asking.
faulted: true when the message says the agent's last work fell short: what it did or answered is wrong, broken, does not work, missed or ignored part of what the person had asked (an action it was told to take and did not: "you did not open X either"), misunderstood it, or must be redone ("не працює", "das ist nicht, was ich wollte", "still broken", "you forgot X", "I did not ask you to…"). Not faulted: a new request or requirement, even one the person forgot to give before (a reminder of one given before is faulted); a change of taste in work that works (another colour, layout, order or wording, "I don't like how it looks"); the person deciding otherwise than the agent proposed; a problem in something the agent's last work did not make (a tool, a plugin, another system); a question or a change of mind. When unsure, false.
plan costs the most: when unsure whether the person asked for a plan, they did not. When unsure between two phases, pick the cheaper.
The person may write in any language. Judge by what the turn will make the agent do, not by the message's length.`

const NOTICE_LINE = 'This message is not from the person: it is an automatic notification (a background task or agent finished, a scheduled prompt fired) or a message from another Claude session. Classify what the agent will do next with it. A finished agent\'s result that the agent only relays to the person or hands to the next agent is light: chat, or implement or fix with hard false. So is a report that the work is built, committed, or passes its checks or QA (minor findings at most). When the result reports a failure, a blocker, a cause still unknown, results that miss the target, or a decision to make, the agent must work it out: the work under way\'s phase, analyze, or fix with hard true. continues: true when it belongs to the work under way.'

const MID_LINE = 'The person typed this message while the agent was still working on the work under way; it reaches the agent in the middle of that work. continues: true when it is about that work in any way (a question about it, a correction, a detail, a narrowing, an extra requirement for it, a reply to the agent). false only when it hands the agent a different task or asks about another subject. A call to be thorough or careful with that work that names no level ("think it all through", "consider everything") is not asked: none.'

/**
 * The work under way builds a plan the person approved: there the build effort holds (carry), and hard marks only an
 * order that cannot be taken back, which goes at the hard-build effort for its own turn. Its own line, given only inside
 * such a build: in SYSTEM it would move every read.
 */
export const PLAN_BUILD_LINE = 'The work under way carries out a plan the person approved: the plan already did the hard thinking. In it, hard is true only when this message orders something that cannot be taken back: a push, a merge, a deploy or release, a delete, a change to production data, or spending money. A requirement or change added to the build, however many files it touches, is hard false.'

/**
 * The second question about a message that ends a plan's work (mayOrder): does it order something that cannot be taken
 * back? Every plan's build reads as hard in the first read, so carry() drops hard there, and "go" after "merge and
 * deploy?" went out at the build effort. Asked on its own, never in the first read: there the same words moved
 * unrelated follow-ups to a plan (a remark on an icon read as an analysis).
 */
export const PLAN_ORDER_LINE = 'The work under way began with a plan. An order to build or carry out that plan is implement with hard false, however big the build: the plan already did the hard thinking. hard is true only when this message orders something that cannot be taken back: a push, a merge, a deploy or release, a delete, a change to production data, or spending money. A short yes to the agent\'s question orders what the agent asked to do.'

/**
 * The second question about a first message read as talk (mayDig): is it a fact to look up, or something to find out and
 * judge? With no answer before it, such a message is no question about the agent's work, yet in casual words ("nothing
 * seems to work, are you watching it?", "did it get any faster?") it read as one, and the agent dug at the talk effort.
 * Asked on its own, never in the first read: each wording tried there moved levels and models named in other first
 * messages.
 */
export const DIG_LINE = 'This message opens the session. Would two careful people looking at the same records give the same one-line answer at once? Then it is chat: a fact to look up (a value, a name, a date, a count, whether something was done), plain knowledge, what something is or does, a matter of taste, small talk. Would they have to dig and then judge? Then it is analyze: what went wrong, whether something works or helped, whether to do or buy something, what to recommend, a complaint that things do not move.'

/** asked and build are the agent's own levels: one set for another AI tool or agent is that tool's setting. */
const OTHER_TOOL_LINE = 'A level set for another AI tool, model or agent to work at (Codex, GPT, Gemini, a subagent, a scheduled job: "let Codex write the articles with GPT on high effort") is that tool\'s setting: neither asked nor build.'

/**
 * A model the person asks the agent to work on: two fields more in the reply, asked only of a person's message (a
 * subagent's brief or a notification names no model to switch to, and their prompts stay as they were).
 */
export const MODEL_LINE = 'Also add "model" and "buildModel" to the JSON: "opus", "sonnet", "haiku" or "fable" (with a version when named: "fable 5.1"), or "none". model: the model the person tells the agent to switch to and work on from now ("switch me to sonnet", "back to opus"); for a plan request, the model named for making the plan. buildModel: the model named for carrying out the plan ("plan it, then build on sonnet"). A model for a subagent, a job or another tool, in code, a setting or an API call, compared, or the subject of the change is not asked: none. Nor is text the person hands the agent to write into a file, the README, docs, a commit message, an issue or a reply, quoted or not ("in the README, replace X with: plan this on fable at high, then build on opus"). A message that quotes a sentence, asks to fix or change it, and then gives words in the same shape gives the new wording, even where those words begin with "plan" or follow "write". There model, buildModel, asked and build are none, and the phase is the edit, not a plan. When unsure, none. Also add "testModel" and "test": the model (as above) and the level ("low|medium|high|xhigh|max|none") the person names for testing or reviewing the work once it is built ("then test it on haiku at low"); none otherwise, with the same exceptions.'

/**
 * A message that points at a link or an image. Asked what happened there or how it came out, the agent has to open it
 * and work the answer out; read as talk, such a question went at the talk effort through a dozen steps of digging. Its
 * own line, given only with a link or an image in the message: in SYSTEM it would move every read. The wording is
 * measured: near variants changed how a level named in passing, or a small look edit, was read.
 */
export const LOOK_LINE = 'The message points at a link or an image. When the person asks what happened there, why, how it came out or whether it is right, and the agent must open it and find that out, it is analyze, not chat. What a word or label on it means, or whether it is the one meant, is chat; an order to change it is implement or fix, hard as it would be without the link.'
const LOOK = /https?:\/\/|\[Image #\d/
/**
 * A message that is only a link or an image: with no words to classify it read as talk, though the agent has to open it
 * and find out what the person points at. In place of LOOK_LINE, so every message with words is read as before.
 */
export const BARE_LINE = 'The message has no words, only a link or an image, which shows the agent something to look into. Never chat or trivial: fix with hard false and continues true when the work under way is implement or fix, else analyze, with continues true when there is work under way.'
/**
 * Added to LOOK_LINE when only a few words go with the link or the image: there what it shows is the message. "What is
 * this?" about an error that turned up read as talk, and "not there" after work reported done read as a remark, so both
 * went at the talk effort through a run of digging. Its own line: the same clauses inside LOOK_LINE moved longer
 * messages that read right. The wording is measured, the word in each language too.
 */
export const FEW_LINE = 'It has only a few words, so what it shows carries the point. "What is this?" about something that turned up there (a window, an error, an email) is analyze: the agent must find out; about one number, icon or word in it, chat. When the agent\'s last answer said the work is done and the words say it is not there or has not changed ("not there", "nothing", "немає"), the work fell short: faulted true, fix with hard true, continues true. When that answer asked a question or asked for the image, the words only answer it: not faulted. Nor is a look the person dislikes.'
// The longest message, in characters without its links and image marks, that counts as a few words.
const FEW = 40
const lookLine = (text: string) => {
  if (!LOOK.test(text)) return ''
  const words = text.replace(/https?:\/\/\S+|\[Image #\d+\]/g, '').trim()
  if (!/[\p{L}\p{N}]/u.test(words)) return BARE_LINE
  return words.length <= FEW ? `${LOOK_LINE} ${FEW_LINE}` : LOOK_LINE
}

/**
 * A prompt's text as the classifier reads it. The terminal marks a pasted image in the text ("[Image #1]"); an app or the
 * SDK hands the image beside the text, with no mark: one is put first, so both read the same.
 */
export const withImage = (text: string, attachments: readonly { type: string }[] = []) =>
  attachments.some(a => a.type === 'image') && !/\[Image #\d/.test(text) ? `[Image #1] ${text}`.trim() : text

/** Claude Code turns its `ultrathink` keyword off when CLAUDE_CODE_DISABLE_ULTRATHINK is set: the word asks for nothing then. */
export const NO_ULTRATHINK_LINE = 'Claude Code\'s "ultrathink" keyword is turned off here: the word asks for no level.'
/** An environment flag is on when set to anything but empty, "0" or "false". */
export const flagOn = (v: string | undefined) => {
  const x = (v ?? '').trim().toLowerCase()
  return x !== '' && x !== '0' && x !== 'false'
}

/** How much of a message the classifier reads, in characters. */
const MESSAGE_TEXT = 4000
/**
 * A person's message as the classifier reads it: whole, or, past MESSAGE_TEXT, its start and its end. What the person
 * asks for often stands under what they paste (a log, a review, a document): read from the start alone, "check each of
 * these findings" under a long review was never seen, and the turn ran at the talk effort. Never cut through the middle
 * of a character.
 */
export const messageText = (text: string) =>
  text.length <= MESSAGE_TEXT ? text
    : `${text.slice(0, MESSAGE_TEXT / 2).replace(/[\uD800-\uDBFF]$/, '')}\n[… the middle of a long message is left out …]\n${text.slice(-MESSAGE_TEXT / 2).replace(/^[\uDC00-\uDFFF]/, '')}`

export function prompt(text: string, task: Task | null, previous: Route | null, lastAnswer: string, notice = false, midTurn = false, noUltrathink = false, second = '') {
  return [
    OTHER_TOOL_LINE,
    notice ? '' : MODEL_LINE,
    task ? `The work under way (${task.phase}) began with the message:\n"""\n${task.text.slice(0, 600)}\n"""` : 'No work under way yet (first turn).',
    previous ? `Previous turn: ${previous.phase}.` : '',
    lastAnswer ? `The agent's last answer ended:\n"""\n${lastAnswer.slice(-1200)}\n"""` : '',
    notice ? NOTICE_LINE : '',
    midTurn ? MID_LINE : '',
    notice ? '' : lookLine(text),
    !notice && task?.fromPlan && BUILD.includes(task.phase) ? PLAN_BUILD_LINE : '',
    second,
    noUltrathink ? NO_ULTRATHINK_LINE : '',
    `The ${notice ? 'notification' : "person's new message"}:\n"""\n${notice ? text.slice(0, MESSAGE_TEXT) : messageText(text)}\n"""`,
    'Do not answer the message: classify it. Reply with the JSON object only.',
  ].filter(Boolean).join('\n\n')
}

/**
 * A headless session run as an agent (a scheduled job, a queue, a worker) begins with its launcher's brief and acts on
 * the world alone. Its own line, not a clause in the brief text every subagent's read shares: worded there, the same
 * point moved code-mapping briefs off chat.
 */
export const SESSION_LINE = 'This brief starts a headless session that a scheduler or another session launched, and it acts on its own: sending emails or messages to people, posting publicly or spending money is hard true there, even as its routine daily pass within its caps.'

/**
 * The last line of a subagent's brief, as prompt() ends a message's. Without it the classifier read a long brief as
 * work to do, and about half of those that only map code or collect facts as analyze. Never on a headless session's
 * brief: that one decides what to do, and its reads stay as they are. Its clause on a rename or a translation: the shared
 * text calls a sweep across many files hard, so a rename spelled out to the word ran at the hard-build effort.
 */
export const BRIEF_END_LINE = 'Do not carry out the brief: classify it. A brief that only has the subagent find, read, map, list or collect things and report them, with sources or file references, is chat: long or thorough read-only research is not analyze, nor is describing how something works today. It is analyze when the brief asks for a verdict, a cause, an audit of what is wrong or missing, a recommendation or a design, and never chat when the subagent is to post, send or change something. A brief to rename a word or a name, or to translate texts, by words or rules it gives is implement with hard false, however many files it takes. Reply with the JSON object only.'

/**
 * A subagent's brief, or a new message to a subagent already at work (task: the brief it began with).
 * The subagent works alone on it; classify the work it will do. session: the brief starts a headless session run as
 * an agent (SESSION_LINE).
 */
export function briefPrompt(type: string, description: string, brief: string, task: Task | null, noUltrathink = false, session = false) {
  return [
    `A coding agent hands work to a subagent of type "${type}" (${description}). The subagent works on it alone and reports back. Classify the work the subagent will do, as if the text below were the new message. Finding, listing or mapping code, collecting facts or sources, an inventory, a comparison of what exists, or reading many files to report what is there is chat, however thorough the brief asks it to be. It is analyze when the brief asks the subagent itself for a conclusion, however short the work: the cause of a problem, a verdict on whether something is correct, safe or good enough, judging or labelling cases against a criterion, finding the defects of a text, skill or change, comparing options and recommending one, a design. An Explore subagent searches and reports: chat unless the brief asks it for a verdict. Designing how to build something (a plan, an architecture; a Plan subagent) is analyze. Checking that a change works (QA, a verifier) is analyze. A session that runs a scheduled job or works its own queue (triaging signals, an item, an event, a review, an audit) decides what to do, which is analyze, unless the text shows its own check found nothing to act on, or only one small known item, or the steps are a fixed recipe whose result decides by itself: then chat. For a subagent, hard is the work itself, never its routine steps: committing, running tests, the project's usual deploy and reporting back do not make it hard. A fix whose cause the brief already names, a scoped change, layout, copy, style or config, wiring along an existing pattern, or applying review findings is hard false. Hard true: a defect of unknown cause to find, logic across several modules or layers, a sweep or cleanup across many files, a change to a prompt or other instructions a model follows, concurrency, auth or access, money, data migrations, deletes, production data, or acting on the world for real (messaging people, posting publicly, spending money).`,
    session ? SESSION_LINE : '',
    task ? `The subagent's work under way (${task.phase}) began with the brief:\n"""\n${task.text.slice(0, 600)}\n"""` : 'This is its first brief: continues false.',
    noUltrathink ? NO_ULTRATHINK_LINE : '',
    `The ${task ? 'new message to the subagent' : 'brief'}:\n"""\n${brief.slice(0, 12000)}\n"""`,
    session ? '' : BRIEF_END_LINE,
  ].filter(Boolean).join('\n\n')
}

/**
 * The plugin started in a session already under way (installed or reloaded mid-session, or a resumed session):
 * it knows no work yet. The session's last messages are handed to the classifier to name the work under way,
 * so a "continue" right after the load keeps that work's effort instead of reading as a first, trivial turn.
 */
export function seedPrompt(recent: string) {
  return [
    'The plugin started in a session already under way, so it does not know the work in progress. These are the session\'s last messages, oldest first:',
    `"""\n${recent}\n"""`,
    'Classify the person\'s latest real request among them (not a command\'s output, a notification or a summary) as if it were the new message. continues: false.',
  ].join('\n\n')
}

/**
 * A row the engine writes for a command it ran itself (/clear, /effort, a plugin's own command): its record, its output,
 * or the caveat before it; nobody said it. Only a row that is such a record whole: text typed around one is a message.
 * A skill or prompt command is work the person asked for: the engine writes its row with `<command-message>` first.
 */
const LOCAL_COMMAND = /^(?:<command-name>[^<]*<\/command-name>\s*<command-message>[^<]*<\/command-message>\s*<command-args>[\s\S]*<\/command-args>|<(local-command-(?:caveat|stdout|stderr))>[\s\S]*<\/\1>)$/

/** The last few messages with text (a local command's record is none), oldest first, each cut short; null when no one has written anything yet. */
export function recentOf(rows: readonly { role: string; text: string; toolResults?: readonly unknown[] }[], current: string) {
  const said = rows.filter(r => r.text.trim() && !(r.role === 'user' && LOCAL_COMMAND.test(r.text.trim())) && !(r.role === 'user' && r.toolResults?.length))
  if (said.at(-1)?.role === 'user' && said.at(-1)!.text.trim() === current.trim()) said.pop()
  if (!said.some(r => r.role === 'user')) return null
  const tail = said.slice(-6)
  return {
    recent: tail.map(r => `[${r.role}] ${r.text.trim().slice(0, 500)}`).join('\n\n'),
    request: [...tail].reverse().find(r => r.role === 'user')?.text.trim() ?? '',
    answer: [...said].reverse().find(r => r.role === 'assistant')?.text.slice(-1500) ?? '',
  }
}

const RANK: Record<Effort, number> = { low: 0, medium: 1, high: 2, xhigh: 3, max: 4 }
const BUILD: readonly Phase[] = ['implement', 'fix']
const THINK: readonly Phase[] = ['plan', 'analyze']
const TALK: readonly Phase[] = ['chat', 'trivial']

/** How much of a command's own prompt the classifier reads when the command has no description. */
export const COMMAND_BODY = 800

/**
 * What the classifier reads for a slash command the person typed: its line as typed, where the arguments are their
 * request. With no arguments the line says nothing of the work, so what the command says it does goes with it: its
 * description, else the start of the prompt it expands to.
 */
export function commandText(line: string, args: string, description: unknown, body: string): string {
  if (args.trim()) return line
  const about = typeof description === 'string' && description.trim() ? description.trim() : body.trim().slice(0, COMMAND_BODY)
  return about ? `${line}\n\nWhat the command does: ${about}` : line
}

/** A follow-up's model for the build: its own, else the one the work under way holds. */
const laterModel = (pick: Route, task: Task) => {
  const buildModel = pick.buildModel ?? task.buildModel
  return { ...(buildModel ? { buildModel } : {}), ...testStage(pick, task) }
}
/**
 * The test stage a message sets, over the one the work under way holds (either part named anew replaces that part):
 * the model and the effort testing or review of the built work runs at.
 */
export function testStage(pick: Pick<Route, 'testModel' | 'test'> | null, task?: Pick<Task, 'testModel' | 'test'> | null) {
  const testModel = pick?.testModel ?? task?.testModel
  const test = pick?.test ?? task?.test
  return { ...(testModel ? { testModel } : {}), ...(test ? { test } : {}) }
}

/** How much of the message that began the work is kept: as much as the classifier's prompt reads of it. */
const TASK_TEXT = 600
/** The message that began the work, cut to what is kept; never through the middle of a character. */
export const taskText = (text: string) => text.slice(0, TASK_TEXT).replace(/[\uD800-\uDBFF]$/, '')
/**
 * A stored work under way, checked: it comes back from the transcript, a file anyone may edit, and its effort and models
 * go on requests. Null where any part of it is not what the pilot writes; a field it does not know is dropped.
 */
export function taskOf(v: unknown): Task | null {
  if (!v || typeof v !== 'object') return null
  const { phase, hard, effort, text, asked, build, test, buildModel, testModel, fromPlan } = v as Record<string, unknown>
  const isLevel = (x: unknown): x is Effort => EFFORTS.some(l => l === x)
  const isPhase = (x: unknown): x is Phase => PHASES.some(p => p === x)
  if (!isPhase(phase) || !isLevel(effort) || typeof hard !== 'boolean' || typeof text !== 'string') return null
  const out: Task = { phase, hard, effort, text: taskText(text) }
  for (const [key, x] of Object.entries({ asked, build, test }) as ['asked' | 'build' | 'test', unknown][]) {
    if (x === undefined) continue
    if (!isLevel(x)) return null
    out[key] = x
  }
  for (const [key, x] of Object.entries({ buildModel, testModel }) as ['buildModel' | 'testModel', unknown][]) {
    if (x === undefined) continue
    if (typeof x !== 'string' || modelId(x) !== x) return null
    out[key] = x
  }
  if (fromPlan === undefined) return out
  return fromPlan === true ? { ...out, fromPlan } : null
}

/** The work without the effort the person asked for: the rule's effort again. */
export function unasked(task: Task, config: Config = DEFAULTS): Task {
  const { asked: _a, build: _b, ...rest } = task
  return { ...rest, effort: effortFor(rest.phase, rest.hard, false, config) }
}

/**
 * The effort a message gets, given the work under way.
 * - a follow-up to unfinished work keeps that work's effort, unless it moves the work on from thinking (plan, analyze) to
 *   building, which the rule sets anew (after a plan: the build effort);
 * - during a build, an aside (chat: a question about it, a remark, a side question, pushback) keeps the build's effort:
 *   the agent answers it in the middle of that work and goes on building; only a new task moves off it;
 * - a question about a plan or an analysis (chat) takes its own effort and leaves the work under way in place: its
 *   answer is in the work so far, while one that needs new reasoning comes as analyze and one that says the work fell
 *   short as faulted, and both keep the work's effort;
 * - pushback on a plan (faulted, even when it reads as a fix or a build) redoes the plan: it stays the work under way,
 *   at the higher of its effort and the pick's, never the build effort of carrying it out; a faulted fix or build under
 *   an analysis starts that build at its own effort;
 * - a word to go on ("done", "ok", "continue": trivial) keeps the work's effort, a build's as a plan's: the agent goes on
 *   with that work;
 * - outside a build, a side question or a closing word takes its own effort and leaves the work under way in place;
 * - a new task, or one that needs more, takes its own effort;
 * - a message that says the work fell short but reads as talk (chat, trivial), with no build or thinking work under way
 *   (a first turn, after a side question), is a fix at the hard-build effort: the agent must find what went wrong.
 * A test stage (the model and effort for testing or review of the built work) belongs to the work: a follow-up may add
 * it, building a plan or what an analysis worked out keeps it, and a new task drops it.
 */
export function carry(task: Task | null, pick: Route, text: string, config: Config = DEFAULTS): { route: Route; task: Task } {
  const fresh: Task = { phase: pick.phase, hard: pick.hard, effort: pick.effort, text, asked: pick.asked, build: pick.build, ...(pick.buildModel ? { buildModel: pick.buildModel } : {}), ...testStage(pick) }
  // A message that says the work fell short, read as talk, where no build or thinking work is under way to redo (a
  // first turn, after a side question): the agent must find what went wrong and fix it, never at the talk effort. An
  // effort the person names stands.
  if (pick.faulted && !pick.asked && TALK.includes(pick.phase) && (!task || TALK.includes(task.phase))) {
    const effort = effortFor('fix', true, false, config)
    const route: Route = { ...pick, phase: 'fix', hard: true, effort, why: `${pick.why} (it fell short: fixing)` }
    return { route, task: { ...fresh, phase: 'fix', hard: true, effort } }
  }
  if (!task) return { route: pick, task: fresh }
  if (pick.release) task = unasked(task, config)
  // The person names the effort: it stands, and the work under way keeps it.
  if (pick.asked) return { route: pick, task: pick.continues ? { ...task, effort: pick.asked, asked: pick.asked, build: pick.build ?? task.build, ...laterModel(pick, task) } : fresh }
  if (pick.continues && pick.build) task = { ...task, build: pick.build }
  if (pick.continues && pick.buildModel) task = { ...task, buildModel: pick.buildModel }
  // A test stage named in a follow-up joins the work under way.
  if (pick.continues && (pick.testModel || pick.test)) task = { ...task, ...testStage(pick, task) }
  // An effort the person asked for this work holds for its follow-ups.
  // Restating that work's last answer (shorter, translated) is a follow-up too: light only where the pilot chose the effort.
  if ((pick.continues || pick.restates) && task.asked && !(THINK.includes(task.phase) && BUILD.includes(pick.phase))) {
    return { route: { ...pick, effort: task.asked, kept: true, asked: task.asked, why: `you asked for ${task.asked}` }, task }
  }
  const keep = (why: string) => ({
    route: { ...pick, phase: task.phase, hard: task.hard, effort: task.effort, kept: true, why },
    task,
  })
  // An aside during a build (implement, fix) keeps the build's effort: a question about it, a remark or a "by the way"
  // note, a side question on another subject (all read as chat). The agent answers it in the middle of that work and
  // goes on building in the same turn, where the talk effort would carry the build on shallow. The turn stays chat (a
  // side turn: no test-stage reminder), the build stays the work under way. Only a new task moves off it: a tiny request
  // of its own (trivial, not about the work), or another phase below. Pushback (faulted) redoes the build: kept below.
  // Was: since 1.0 (and 1.3.1) a question about the build, or a side question, took the talk effort, since answering it
  // builds nothing; a remark that adds to the build, often read as chat, then ran the build at low.
  if (BUILD.includes(task.phase) && pick.phase === 'chat' && !pick.faulted) {
    const why = `${pick.why} (${pick.continues ? 'about' : 'an aside during'} the ${task.phase}: keeps ${task.effort})`
    return { route: { ...pick, effort: task.effort, kept: true, why }, task }
  }
  // A question about thinking work (plan, analyze) takes its own effort: its answer is already in that work. A
  // follow-up that needs new reasoning comes as analyze, pushback on the work as faulted, and a word to go on
  // ("continue") as trivial: those keep the work's effort below.
  if (pick.continues && pick.phase === 'chat' && !pick.faulted && THINK.includes(task.phase)) {
    return { route: { ...pick, why: `${pick.why} (a question about the ${task.phase}: its own effort)` }, task }
  }
  // A side question or a closing word gets its own (talk) effort but does not end the work under way.
  if (!pick.continues) return { route: pick, task: TALK.includes(pick.phase) ? task : fresh }
  // Pushback on a plan (it fell short) redoes the plan, whatever phase the message reads as (often fix): pushback is not
  // carrying the plan out, so never the build effort. The plan stays the work under way, so later follow-ups carry
  // under it; the higher of its effort and the pick's goes. An analysis is not covered: a faulted fix or build under
  // one is as often a real request to change something, and starts that build at its own effort below.
  if (pick.faulted && task.phase === 'plan') {
    if (RANK[pick.effort] > RANK[task.effort]) return { route: pick, task: { ...task, effort: pick.effort } }
    return keep(`pushback on the ${task.phase}: keeps ${task.effort}`)
  }
  // Building what was planned takes the build effort, as an approved plan does: the hard thinking went into the plan.
  if (task.phase === 'plan' && BUILD.includes(pick.phase)) {
    const effort = task.build ?? effortFor(pick.phase, false, false, config)
    // A model asked for the build takes over now, unless this message names one itself.
    const model = pick.model ?? task.buildModel
    const built = {
      ...pick, hard: false, effort, ...(task.build ? { asked: task.build } : {}), ...(model ? { model } : {}),
      why: `${pick.why} (carrying out the plan: ${task.build || model ? 'as you asked' : effort})`,
    }
    const { buildModel: _m, ...rest } = fresh
    const carried: Task = { ...rest, hard: false, effort, asked: task.build, fromPlan: true, ...testStage(pick, task) }
    // An order that cannot be taken back ends the plan's work ("go" after "merge and deploy?"): the hard-build effort for
    // its own turn, as during the build of a plan below; a build effort the person asked for stands.
    // Was: c7deafa (1.20.8) raised such an order only once the build was the work under way. A plan and its build done
    // in one turn leave the plan there, and the order that ended it went out at medium.
    const once = effortFor(pick.phase, true, false, config)
    if (pick.final && !task.build && RANK[once] > RANK[effort]) {
      return { route: { ...built, hard: true, effort: once, why: `${pick.why} (can't be taken back: ${once} for this turn)` }, task: carried }
    }
    return { route: built, task: carried }
  }
  // Building what an analysis worked out is the same work: a test stage it holds stays.
  if (THINK.includes(task.phase) && BUILD.includes(pick.phase)) return { route: pick, task: { ...fresh, ...testStage(pick, task) } }
  // The build of a plan (approved, or built after one): a continuing build step keeps its effort, never the hard-build
  // one, as afterPlan sets it: the hard thinking went into the plan. A requirement added to it reads as a hard build
  // now and then, and raised the build, and every later turn of it, to the hard effort.
  // An order that cannot be taken back (a push, a deploy, a delete: hard, as PLAN_BUILD_LINE reads it there) goes at the
  // hard-build effort for its own turn, and the build stays where it was.
  // Was: 1.18.1 (90618e0) kept the build effort for every continuing step, such an order too: "deploy it all now" at
  // the end of a planned build went out at medium, against the README's push/merge/deploy row.
  if (task.fromPlan && BUILD.includes(task.phase) && BUILD.includes(pick.phase)) {
    if (!pick.hard) return keep(`building the plan: keeps ${task.effort}`)
    const effort = effortFor(pick.phase, true, false, config)
    if (RANK[effort] <= RANK[task.effort]) return keep(`building the plan: keeps ${task.effort}`)
    return { route: { ...pick, effort, why: `${pick.why} (can't be taken back: ${effort} for this turn)` }, task }
  }
  if (RANK[pick.effort] < RANK[task.effort]) return keep(`follow-up to ${task.phase}: keeps ${task.effort}`)
  return { route: pick, task: { ...task, phase: pick.phase, hard: pick.hard, effort: pick.effort } }
}

/**
 * What an approved plan sets: implementation at the build effort, never the hard-build one. The hard thinking went into
 * the plan; carrying it out does what it says. The plan is not judged for hardness: any real plan spans several modules,
 * so nearly every one would read as hard.
 */
export function afterPlan(plan: string, planning: Task | null = null, config: Config = DEFAULTS): { route: Route; task: Task } {
  // An effort the person asked for carrying out the plan stands over the build effort.
  const asked = planning?.build
  // A model the person asked for carrying out the plan takes over now.
  const model = planning?.buildModel
  const effort = asked ?? effortFor('implement', false, false, config)
  const why = model ? `plan approved: carrying it out on ${model}${asked ? ` at ${asked}` : ''}, as you asked`
    : asked ? `plan approved: carrying it out at ${asked}, as you asked` : `plan approved: carrying it out (planned at ${config.plan})`
  return {
    route: { phase: 'implement', hard: false, effort, continues: true, why, ...(asked ? { asked } : {}), ...(model ? { model } : {}) },
    task: { phase: 'implement', hard: false, effort, text: plan.slice(0, 600), fromPlan: true, ...(asked ? { asked } : {}), ...testStage(null, planning) },
  }
}

export const SKILL_LINE = 'This is not from the person: the agent itself loads a skill (its name and arguments below) while it works on the plan under way, which the person\'s message above began. Classify only what this skill makes the agent do next, judged first by the skill\'s name, and not what the person\'s message asks for overall. The rule that plan needs the person\'s explicit ask does not apply here. plan: the skill creates, writes, drafts, reviews, critiques or revises a plan (a name like create-plan, write-plan, review-plan, brainstorming; reviewing an implementation plan is still plan). implement: the skill carries out, executes or implements a plan or a step of it (a name like implement-plan, execute-plan, executing-plans: the word plan in it does not make it plan), or builds anything (writes code or tests, test-driven development, a migration, a deploy). analyze: it researches or judges something the plan needs. chat: it only looks something up, or gets ready to work: it makes a git worktree or a branch, starts an environment, or teaches the agent a tool, a workflow or the project\'s conventions. Getting ready is never implement, even where its arguments retell the whole task. But a develop skill builds: implement, also where its arguments name the plan and the worktree. continues: true. asked, build, model and the rest: none.'

/**
 * The agent loads a skill on a turn whose message read as talk: what it loads says more of the work than the words did.
 * "Did you run the checks? It should all look good" is a question, until the agent answers it with a design pass.
 */
export const TALK_SKILL_LINE = 'This is not from the person: the agent itself loads a skill (its name and arguments below) to deal with the person\'s message above, which read as a quick question or a small thing. Classify what the agent does next with this skill, judged by its name and arguments together with the message. implement or fix: it builds, writes, edits or improves anything (code, tests, pages, docs, a job, a design pass with fixes), tests how something works, or commits or deploys. analyze: it has to find a cause or give a verdict (a code, security or performance review, an audit, an investigation). plan: it writes or reviews a plan; the rule that plan needs the person\'s explicit ask does not apply here. chat: it only looks something up, reads a record, a number, a status or a page, or shows something. continues: false. asked, build, model and the rest: none.'

/**
 * The agent loads a skill: classify what it does next with it. While a plan is the work under way, the plan's message
 * goes with it (task); on a turn read as talk, that turn's message (talk).
 */
export function skillPrompt(name: string, args: string, task: Task | null, talk?: string) {
  return [
    talk !== undefined ? `The person's message:\n"""\n${talk.slice(0, 1500)}\n"""`
      : task ? `The work under way (${task.phase}) began with the person's message:\n"""\n${task.text.slice(0, 600)}\n"""` : 'No work under way yet (first turn).',
    talk !== undefined ? TALK_SKILL_LINE : SKILL_LINE,
    `The skill the agent loads: ${name}${args ? `\nIts arguments:\n"""\n${args.slice(0, 1500)}\n"""` : ' (no arguments)'}`,
    'Do not answer the message: classify it. Reply with the JSON object only.',
  ].join('\n\n')
}

/** A skill the agent loads while a plan is the work under way: carrying the plan out is what an approved plan sets; anything else changes nothing. */
export function forSkill(task: Task | null, pick: Route | null, config: Config = DEFAULTS): { route: Route; task: Task } | null {
  if (task?.phase !== 'plan' || !pick || !BUILD.includes(pick.phase)) return null
  const next = afterPlan(task.text, task, config)
  const how = task.build || task.buildModel ? 'as you asked' : next.route.effort
  return { ...next, route: { ...next.route, why: `${pick.why} (carrying out the plan: ${how})` } }
}

/** A turn read as talk, at its own effort: not one that keeps the effort of a build, nor one the person named. */
export const isTalk = (route: Route | null) => !!route && TALK.includes(route.phase) && !route.kept && !route.asked

/**
 * A skill the agent loads on a turn read as talk (isTalk): real work (building, an analysis, a plan) raises the turn to
 * its effort and becomes the work under way, so the follow-ups keep it; a lookup, or work that needs no more than the
 * turn has, changes nothing. Never lowers the turn.
 */
export function forTalkSkill(current: Route | null, pick: Route | null, text: string, config: Config = DEFAULTS): { route: Route; task: Task } | null {
  if (!isTalk(current) || !pick || TALK.includes(pick.phase)) return null
  const effort = effortFor(pick.phase, pick.hard, false, config)
  if (RANK[effort] <= RANK[current!.effort]) return null
  const { phase, hard } = pick
  return { route: { phase, hard, effort, continues: false, why: `the skill it loads: ${pick.why}` }, task: { phase, hard, effort, text } }
}

/**
 * A message typed while a turn runs, read as it reaches the agent. A question, a correction or anything else about the
 * work under way changes nothing (null). A new task becomes the work under way; the turn's effort rises to it, and
 * never falls: the turn still finishes the work it was doing. A lighter one ("also write a post about it") is done
 * beside a heavier build or analysis, which stays the work under way; one that names a level or a test stage of its own
 * takes over. During a plan it takes over too: a build task typed then is as often the plan's own build.
 * Was: since 1.0 a lighter task took the place of any work, so what a hard build's agents handed back after that turn
 * went at the lighter effort for hours.
 */
export function midTurn(task: Task | null, current: Route | null, pick: Route, text: string, config: Config = DEFAULTS): { route: Route | null; task: Task } | null {
  if (pick.release && task?.asked) {
    const back = unasked(task, config)
    return { route: { ...(current ?? pick), effort: back.effort, asked: undefined, why: 'back to the rule, as you asked' }, task: back }
  }
  // The person names an effort for the work under way: it takes effect now, up or down.
  if (pick.asked && pick.continues && task) {
    return { route: { ...(current ?? pick), effort: pick.asked, asked: pick.asked, kept: false, why: `you asked for ${pick.asked}` }, task: { ...task, effort: pick.asked, asked: pick.asked, ...testStage(pick, task) } }
  }
  if (pick.continues && (pick.build || pick.buildModel || pick.testModel || pick.test) && task) {
    return { route: null, task: { ...task, ...(pick.build ? { build: pick.build } : {}), ...(pick.buildModel ? { buildModel: pick.buildModel } : {}), ...testStage(pick, task) } }
  }
  if (pick.continues || TALK.includes(pick.phase)) return null
  const fresh: Task = { phase: pick.phase, hard: pick.hard, effort: pick.effort, text, ...testStage(pick) }
  const now = current?.effort ?? task?.effort
  if (now && RANK[pick.effort] <= RANK[now]) {
    const named = pick.asked || pick.build || pick.buildModel || pick.testModel || pick.test
    const beside = task && task.phase !== 'plan' && !named && RANK[pick.effort] < RANK[task.effort]
    return beside ? null : { route: null, task: fresh }
  }
  return { route: { ...pick, why: `new task while working: ${pick.why}` }, task: fresh }
}

/**
 * The classifier's pick for an agent's brief, without the levels it read as asked for: a brief is the calling agent's
 * text, not the person's, so a level it seems to name ("very thorough", a model's name) is no ask. The effort comes from
 * the phase alone; the Agent call's `effort` parameter is the channel for an explicit level.
 */
export function fromBrief(pick: Route, config: Config = DEFAULTS): Route {
  if (!pick.asked && !pick.build && !pick.release && !pick.model && !pick.buildModel && !pick.testModel && !pick.test) return pick
  return withLevels(pick, {}, config)
}

/**
 * Two reads of one prompt, for a level asked: the classifier now and then reads a level the person never named, and an
 * asked level holds for every follow-up of the work, so one misread would run a whole piece of work at it. The first
 * read is the route; it keeps only what both reads name: the lower asked level and the lower build level (a read that
 * names none counts lowest, so the level is dropped), the lower test level likewise, and a release only when both read
 * one. A model (to work on now, to build on, or to test on) is read twice too: kept when both name it, dropped when they name different models. When only one read
 * names it, a third read decides (third, made by the caller: models split): a read now and then misses a plan's model
 * beside its build model, and now and then takes a model named in text to be written for one to work on. With no third
 * read (a timeout), the model one read names stands, as the first read stands with no second: an outage must not
 * swallow a real ask.
 */
export function agreed(first: Route, second: Route | null, config: Config = DEFAULTS, third?: Route | null): Route {
  if (!second) return first
  const lower = (a?: Effort, b?: Effort) => (a && b ? (RANK[a] <= RANK[b] ? a : b) : undefined)
  const levels = { asked: lower(first.asked, second.asked), build: lower(first.build, second.build), test: lower(first.test, second.test), release: !!first.release && !!second.release }
  // Both reads name the model: taken; different models: dropped; one read: the third decides, or it stands without one.
  const vote = (a?: string, b?: string, c?: string) => (a && b ? (a === b ? a : undefined) : !(a ?? b) ? undefined : third ? (c === (a ?? b) ? c : undefined) : (a ?? b))
  const models = {
    model: vote(first.model, second.model, third?.model), buildModel: vote(first.buildModel, second.buildModel, third?.buildModel),
    testModel: vote(first.testModel, second.testModel, third?.testModel),
  }
  if (levels.asked === first.asked && levels.build === first.build && levels.test === first.test && levels.release === !!first.release
    && models.model === first.model && models.buildModel === first.buildModel && models.testModel === first.testModel) return first
  return {
    ...withLevels(first, levels, config), ...(models.model ? { model: models.model } : {}), ...(models.buildModel ? { buildModel: models.buildModel } : {}),
    ...(models.testModel ? { testModel: models.testModel } : {}),
  }
}
/**
 * The message may order something that cannot be taken back while a plan is the work under way: it reads as a hard build
 * of that plan, or as a word to go on. A second read tells (PLAN_ORDER_LINE). One that names a level or says the work
 * fell short has its own rule.
 */
export const mayOrder = (task: Task | null, pick: Route | null) =>
  task?.phase === 'plan' && !task.build && !!pick && !pick.asked && !pick.faulted && !pick.release
  && (pick.phase === 'trivial' || (BUILD.includes(pick.phase) && pick.hard && !!pick.continues))

/** The first read with what the second one says: an order that cannot be taken back, or the first read as it was. */
export function ordered(pick: Route, second: Route | null, config: Config = DEFAULTS): Route {
  if (!second || !BUILD.includes(second.phase) || !second.hard) return pick
  const { phase, why } = second
  const { restates: _r, ...rest } = pick
  return { ...rest, phase, hard: true, effort: effortFor(phase, true, false, config), continues: true, final: true, why }
}

/**
 * A conversation's first message read as talk may ask for something the agent has to find out: a second read tells
 * (DIG_LINE). One that says the work fell short has its own rule (carry), one that names a level or a model is read
 * again as it is, and where the settings give an analysis no more than talk there is nothing to tell apart.
 */
export const mayDig = (task: Task | null, pick: Route | null, answer: string, config: Config = DEFAULTS) =>
  !task && !answer.trim() && pick?.phase === 'chat' && !pick.asked && !pick.faulted && !pick.release && RANK[config.analyze] > RANK[config.talk]

/** The first read with what the second one says: an analysis, or the first read as it was. */
export function dug(pick: Route, second: Route | null, config: Config = DEFAULTS): Route {
  if (second?.phase !== 'analyze') return pick
  const why = second.asked ? second.why.replace(`you asked for ${second.asked}: `, '') : second.why
  return { ...pick, phase: 'analyze', hard: false, effort: effortFor('analyze', false, false, config), why }
}

/** Two reads split on a model: one names it, the other none. agreed() takes a third read then. */
export const modelsSplit = (first: Route, second: Route | null) =>
  !!second && (!first.model !== !second.model || !first.buildModel !== !second.buildModel || !first.testModel !== !second.testModel)

/**
 * A pick with its asked levels set anew: the effort is the asked level, else the rule's for the phase; the why's lead
 * that parse() puts on an asked level names the new one, or goes with it.
 */
function withLevels(pick: Route, levels: { asked?: Effort; build?: Effort; test?: Effort; release?: boolean }, config: Config): Route {
  const { asked: was, build: _b, test: _t, release: _r, model: _m, buildModel: _bm, testModel: _tm, ...rest } = pick
  const why = was ? rest.why.replace(`you asked for ${was}: `, '') : rest.why
  const { asked, build, test, release } = levels
  return {
    ...rest, effort: asked ?? effortFor(rest.phase, rest.hard, false, config), why: asked ? `you asked for ${asked}: ${why}` : why,
    ...(asked ? { asked } : {}), ...(build ? { build } : {}), ...(test ? { test } : {}), ...(release ? { release } : {}),
  }
}

/**
 * A subagent thinks at least at the build effort: it works alone, no one catches a shallow answer, and its mistakes flow
 * into the main work.
 */
export function forAgent(pick: Route, config: Config = DEFAULTS): Route {
  const floor = config.build
  return RANK[pick.effort] < RANK[floor] ? { ...pick, effort: floor, why: `${pick.why} (subagent: at least ${floor})` } : pick
}

/**
 * What a notification's envelope says of the task it reports on, read from the fields the engine writes: whether a task
 * finished (the envelope has a status; a monitor's event has none), whether it failed, and whether it was a background
 * command (a shell, not an agent).
 */
export type Notice = { finished: boolean; failed: boolean; command: boolean }
export function noticeOf(text: string): Notice {
  // The envelope's own tags come first: a result quoted inside it comes after them.
  const status = /<status>\s*([a-z_]+)\s*<\/status>/.exec(text)?.[1]
  const summary = /<summary>([\s\S]*?)<\/summary>/.exec(text)?.[1] ?? ''
  return { finished: status !== undefined, failed: status === 'failed', command: /^\s*Background command\b/.test(summary) }
}

/**
 * A notification with work under way. It keeps the work's effort when the agent must think it through (the classifier
 * reads plan or analyze, or a hard build), when the task failed, when a background command finished (its output is the
 * work's own next step, read only by the agent), or when the work is a hard build (what an agent hands back there often
 * leads into its risky or tricky part, which its text does not show); with no pick, too. A hard build step goes at least at its own
 * effort, above a plain build's. Otherwise (an agent's result to relay or hand to the next agent) its own pick, never
 * above the work's effort and at least the build effort; a finished task's result during a plan or an analysis at
 * least the analyze effort (high), since it feeds that thinking. With no work known, the notification's own pick.
 */
export function forNotice(pick: Route | null, task: Task | null, notice: Notice = { finished: false, failed: false, command: false }, config: Config = DEFAULTS): Route | null {
  if (!task) return pick
  // A hard step the work under way did not need yet (a check failed in a plain build) goes at its own effort.
  const keep = (why: string): Route => pick?.hard && RANK[pick.effort] > RANK[task.effort]
    ? { ...pick, continues: true, why: `notification: ${pick.why} (hard ${pick.phase}: above the work's ${task.effort})` }
    : { phase: task.phase, hard: task.hard, effort: task.effort, continues: true, kept: true, why }
  if (!pick) return keep('notification: at the work under way')
  if (notice.failed) return keep('notification: the task failed: at the work under way')
  if (notice.command) return keep('a command finished: at the work under way')
  if (task.hard) return keep(`notification: ${pick.why} (in a hard build: at the work under way)`)
  if (THINK.includes(pick.phase) || pick.hard) return keep(`notification: ${pick.why} (${pick.hard ? `hard ${pick.phase}` : pick.phase}: at the work under way)`)
  // A finished task's result during a plan or an analysis feeds that thinking: at least the analyze effort.
  const least = THINK.includes(task.phase) && notice.finished ? config.analyze : config.build
  const floor = RANK[pick.effort] < RANK[least] ? least : pick.effort
  const effort = RANK[floor] > RANK[task.effort] ? task.effort : floor
  return { ...pick, effort, continues: true, why: `notification: ${pick.why} (${effort})` }
}

/** The reply's JSON object; a small model now and then leaves a dangling comma or quote before the closing brace. */
function objectOf(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return JSON.parse(text.replace(/,\s*"?\s*\}\s*$/, '}')) as Record<string, unknown>
  }
}

/**
 * The reply's top-level `{…}` spans, in order. A small model now and then writes a second object after the first
 * ("Wait, correcting: {…}"): one greedy match over both parses as neither.
 */
function objectsIn(reply: string): string[] {
  const spans: string[] = []
  let depth = 0, start = -1, quoted = false, escaped = false
  for (let i = 0; i < reply.length; i++) {
    const c = reply[i]
    if (quoted) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') quoted = false
    } else if (c === '"' && depth > 0) quoted = true
    else if (c === '{') {
      if (depth === 0) start = i
      depth++
    } else if (c === '}' && depth > 0 && --depth === 0) spans.push(reply.slice(start, i + 1))
  }
  return spans
}

/** The object the reply settles on: its last one with a known phase (a correction comes after what it corrects). */
function settled(reply: string): Record<string, unknown> | null {
  const greedy = reply.match(/\{[\s\S]*\}/)
  const spans = objectsIn(reply).reverse()
  for (const text of greedy ? [...spans, greedy[0]] : spans) {
    try {
      const v = objectOf(text)
      if (PHASES.some(x => x === v?.phase)) return v
    } catch {}
  }
  return null
}

export function parse(reply: string, config: Config = DEFAULTS): Route | null {
  const v = settled(reply)
  if (!v) return null
  try {
    const phase = PHASES.find(x => x === v.phase)
    if (!phase) return null
    const hard = v.hard === true && (phase === 'implement' || phase === 'fix')
    const asked = EFFORTS.find(x => x === v.asked)
    const build = EFFORTS.find(x => x === v.build)
    const model = modelId(v.model)
    const buildModel = modelId(v.buildModel)
    const testModel = modelId(v.testModel)
    const test = EFFORTS.find(x => x === v.test)
    const why = String(v.why ?? '').slice(0, 80)
    const release = v.asked === 'auto'
    const faulted = v.faulted === true
    return {
      phase, hard, effort: asked ?? effortFor(phase, hard, false, config),
      // Restating the last answer is light work of its own, not a step of the work under way.
      continues: v.continues === true && v.restate !== true,
      ...(v.continues === true && v.restate === true ? { restates: true as const } : {}),
      why: asked ? `you asked for ${asked}: ${why}` : why,
      ...(asked ? { asked } : {}), ...(build ? { build } : {}), ...(release ? { release } : {}), ...(faulted ? { faulted } : {}),
      ...(model ? { model } : {}), ...(buildModel ? { buildModel } : {}), ...(testModel ? { testModel } : {}), ...(test ? { test } : {}),
    }
  } catch {
    return null
  }
}

export const SHORT: Record<Effort, string> = { low: 'low', medium: 'med', high: 'high', xhigh: 'xhigh', max: 'max' }

// Measuring: compare turns of the same phase with and without the pilot, and count what the pilot itself costs.

// $ per million tokens at API prices — one unit to weigh Opus, Fable and Haiku tokens against each other
// (on a subscription the same weights spend the usage limit). Cache writes at the 1-hour rate, 2× input.
type Tokens = { input: number; out: number; cacheRead: number; cacheWrite: number }
/** Each family's prices by version (major, or major.minor), the newest first. */
const PRICES: Record<'opus' | 'fable', [string, Tokens][]> = {
  opus: [
    ['5.6', { input: 4, out: 20, cacheRead: 0.2, cacheWrite: 8 }],
    ['5.5', { input: 4, out: 20, cacheRead: 0.2, cacheWrite: 8 }],
    ['5', { input: 5, out: 25, cacheRead: 0.5, cacheWrite: 10 }],
  ],
  fable: [
    ['5.2', { input: 8, out: 40, cacheRead: 0.2, cacheWrite: 16 }],
    ['5.1', { input: 10, out: 50, cacheRead: 0.25, cacheWrite: 20 }],
    ['5', { input: 10, out: 50, cacheRead: 1, cacheWrite: 20 }],
  ],
}
const HAIKU: Tokens = { input: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.2 }
/**
 * A main-loop model's prices: its family's at its version. A version not listed takes its family's newest price, and
 * a model of no known family Opus's newest.
 */
export function priceOf(model: string): Tokens {
  const v = versionOf(model)
  const family = v?.family === 'fable' || (!v && model.toLowerCase().includes('fable')) ? 'fable' : 'opus'
  const list = PRICES[family]
  const key = v && (v.family === 'fable' || v.family === 'opus') ? (v.minor ? `${v.major}.${v.minor}` : `${v.major}`) : ''
  return (list.find(([k]) => k === key) ?? list[0]!)[1]
}
const priced = (t: Tokens, p: Tokens) => (t.input * p.input + t.out * p.out + t.cacheRead * p.cacheRead + t.cacheWrite * p.cacheWrite) / 1e6
/** What a turn's main-loop requests cost: input, output and cache, so fewer steps at a lower effort count too. */
export const turnCost = (r: TurnRecord) => priced(r, priceOf(r.model))
/** What classifying a turn's messages cost on Haiku. */
export const classifierCost = (c: Spend) => priced(c, HAIKU)

const count = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)

/**
 * The turn records of one session file (JSONL). A line that does not parse (a write cut short) or lacks what a turn is
 * compared by (time, session, phase, arm) is skipped; a missing count reads as 0, a missing model as unknown.
 */
export function parseRecords(text: string): TurnRecord[] {
  const out: TurnRecord[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    let v: unknown
    try {
      v = JSON.parse(line)
    } catch {
      continue
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue
    const r = v as Record<string, unknown>
    if (typeof r.t !== 'number' || typeof r.s !== 'string' || !PHASES.some(x => x === r.phase) || (r.arm !== 'auto' && r.arm !== 'control')) continue
    out.push({
      ...(r as unknown as TurnRecord),
      model: typeof r.model === 'string' ? r.model : '',
      steps: count(r.steps), out: count(r.out), input: count(r.input), cacheRead: count(r.cacheRead), cacheWrite: count(r.cacheWrite), ms: count(r.ms),
    })
  }
  return out
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const median = (xs: number[]) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2
}
const usd = (x: number) => `${x < 0 ? '−' : ''}$${Math.abs(x) < 0.01 && x !== 0 ? Math.abs(x).toFixed(4) : Math.abs(x).toFixed(2)}`
const kTok = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : String(n))

/**
 * A turn fell short when it was aborted, or the person's answer to it says it did (faulted, read by the classifier).
 * A main-loop turn (the person's or a notification's) is answered only by the very next main-loop turn of its session,
 * and only when that one is the person's: a notification's turn in between means the person answered none of them,
 * so a complaint made later is not taken for theirs. A subagent's run is judged by the person's next prompt in the
 * session.
 * A rough sign of quality: the person does not always say so, and says so of work that was never the turn's.
 */
export function short(records: readonly TurnRecord[]) {
  const out = new Map<TurnRecord, boolean>()
  const bySession = new Map<string, TurnRecord[]>()
  for (const r of records) bySession.set(r.s, [...(bySession.get(r.s) ?? []), r])
  const person = (x: TurnRecord) => (x.who ?? 'person') === 'person'
  for (const list of bySession.values()) {
    list.sort((a, b) => a.t - b.t)
    list.forEach((r, i) => {
      const later = list.slice(i + 1)
      const judge = r.who === 'agent' ? later.find(person) : later.find(x => x.who !== 'agent')
      const said = judge && person(judge) ? judge.faulted === true : false
      out.set(r, r.reason === 'aborted' || said)
    })
  }
  return out
}

/** A seeded generator: the same records give the same range on every run. */
function seeded(seed: number) {
  let x = seed >>> 0
  return () => {
    x = (x + 0x6d2b79f5) >>> 0
    let t = Math.imul(x ^ (x >>> 15), 1 | x)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * How much less a pilot turn costs than a control turn, as a share of the control's cost, with the 90% range
 * of that share by resampling both arms (bootstrap): turns differ in size far more than efforts do, so a mean alone
 * says little until the range is narrow.
 */
export function saving(auto: readonly number[], control: readonly number[], rounds = 2000) {
  const share = (a: readonly number[], c: readonly number[]) => (mean([...c]) - mean([...a])) / (mean([...c]) || 1)
  const rand = seeded(auto.length * 7919 + control.length)
  const pick = (xs: readonly number[]) => Array.from(xs, () => xs[Math.floor(rand() * xs.length)]!)
  const shares = Array.from({ length: rounds }, () => share(pick(auto), pick(control))).sort((a, b) => a - b)
  return { share: share(auto, control), low: shares[Math.floor(rounds * 0.05)]!, high: shares[Math.floor(rounds * 0.95)]! }
}

/** The pilot's arm less the control's, in points of a 0/1 measure, with its 90% range (positive: fewer). */
export function gap(auto: readonly number[], control: readonly number[], rounds = 2000) {
  const diff = (a: readonly number[], c: readonly number[]) => mean([...c]) - mean([...a])
  const rand = seeded(auto.length * 104729 + control.length)
  const pick = (xs: readonly number[]) => Array.from(xs, () => xs[Math.floor(rand() * xs.length)]!)
  const diffs = Array.from({ length: rounds }, () => diff(pick(auto), pick(control))).sort((a, b) => a - b)
  return { share: diff(auto, control), low: diffs[Math.floor(rounds * 0.05)]!, high: diffs[Math.floor(rounds * 0.95)]! }
}

const percent = (x: number) => `${x >= 0 ? '−' : '+'}${Math.abs(Math.round(x * 100))}%`

/** The model's own time on a turn: its answering, without tools and subagents (a record with no gen: the whole turn). */
const speed = (r: TurnRecord) => r.gen ?? r.ms
const sec = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`
const points = (x: number) => `${x >= 0 ? '−' : '+'}${Math.abs(Math.round(x * 100))} pts`
export const fmt = { usd, sec, percent, points, kTok }

export const GROUPS = [['person', 'your prompts'], ['notification', 'notifications'], ['agent', 'subagents']] as const
/** A group's title: a listed agent's by its type, else by whose turns it holds. */
export const groupTitle = (who: Who, agent?: string) => (agent ? `agent ${agent}` : GROUPS.find(([w]) => w === who)![1])
/** Turns each arm needs before a phase is compared. */
export const ENOUGH = 5

/** A measure's verdict, lower being better for each (cost, time, falling short), and while it is unclear the turns
 * each arm would still need, if the gap holds, for the range to leave zero (it narrows as one over the root of n). */
function measured(r: { share: number; low: number; high: number }, a: number, c: number): MeasureRead {
  const verdict = r.low > 0 ? 'better' : r.high < 0 ? 'worse' : 'unclear'
  let more: MeasureRead['more'] = null
  if (verdict === 'unclear' && r.share !== 0) {
    const grow = ((r.high - r.low) / 2 / Math.abs(r.share)) ** 2
    more = { pilot: Math.max(1, Math.ceil(a * grow - a)), control: Math.max(1, Math.ceil(c * grow - c)) }
  }
  return { ...r, verdict, more }
}
export const VERDICT = { better: 'better with Effort Pilot: clear', worse: 'worse with Effort Pilot: clear', unclear: 'not clear yet' } as const
/** The net's verdict in words, the text report's and the pane's. */
export function netWords(n: NonNullable<ReportData['net']>) {
  if (n.verdict === 'pays') return 'Effort Pilot pays for itself'
  if (n.verdict === 'costs') return 'Effort Pilot costs more than it saves'
  return `not clear yet: the cost range spans zero in ${n.unclear} of ${n.phases} compared phase${n.phases === 1 ? '' : 's'}`
}

/**
 * The measurement's read, always against high: the person's own effort high is the one baseline. Three measures per
 * phase: cost, speed (the model's time) and quality (how often the turn fell short). Only turns where the efforts
 * differ are compared: pilot turns that went at another effort than high, against control turns left at high where
 * the pilot would have sent another. Turns at another own effort, efforts asked for in words, turns in plan mode and
 * turns marked as a test are left out.
 */
export function reportData(all: readonly TurnRecord[]): ReportData {
  const records = all.filter(r => !r.test && r.reason !== 'error')
  const fell = short(records)
  const phases: PhaseRead[] = []
  let saved = 0
  let faster = 0
  let compared = 0
  let done = 0
  let unclear = 0
  const arm = (xs: TurnRecord[]): ArmRead | null => xs.length
    ? { turns: xs.length, cost: mean(xs.map(turnCost)), time: median(xs.map(speed)), short: mean(xs.map(x => (fell.get(x) ? 1 : 0))) }
    : null
  // A listed agent's runs (via) are a group of their own per agent type, apart from the groups by who.
  const listed = [...new Set(records.filter(r => r.via && r.agent).map(r => r.agent!))].sort()
  const groups = [
    ...GROUPS.map(([who]) => ({ who: who as Who, agent: undefined as string | undefined, has: (r: TurnRecord) => !(r.via && r.agent) && (r.who ?? 'person') === who })),
    ...listed.map(agent => ({ who: 'agent' as Who, agent, has: (r: TurnRecord) => !!r.via && r.agent === agent })),
  ]
  for (const { who, agent, has } of groups) for (const phase of PHASES) {
    const turns = records.filter(r => has(r) && r.phase === phase)
    if (!turns.length) continue
    // A pilot turn counts where its own pick went (an effort held over from before the turn is not its pick). A turn
    // in plan mode is never a control turn, so it has no counterpart: on neither arm.
    const a = turns.filter(r => r.arm === 'auto' && !r.asked && !r.planMode && r.base === 'high' && r.sent === r.chosen && r.sent !== 'high')
    const c = turns.filter(r => r.arm === 'control' && !r.planMode && r.base === 'high' && r.sent === 'high' && r.chosen !== 'high')
    const read: PhaseRead = {
      who, ...(agent ? { agent } : {}), phase,
      efforts: [...new Set(a.map(x => x.sent).filter((x): x is Effort => Boolean(x)))],
      pilot: arm(a), control: arm(c),
      same: turns.length - a.length - c.length,
      need: { pilot: Math.max(0, ENOUGH - a.length), control: Math.max(0, ENOUGH - c.length) },
    }
    if (a.length >= ENOUGH && c.length >= ENOUGH) {
      done++
      saved += (mean(c.map(turnCost)) - mean(a.map(turnCost))) * a.length
      faster += (mean(c.map(speed)) - mean(a.map(speed))) * a.length
      compared += a.length
      const bit = (x: TurnRecord) => (fell.get(x) ? 1 : 0)
      read.measures = {
        cost: measured(saving(a.map(turnCost), c.map(turnCost)), a.length, c.length),
        time: measured(saving(a.map(speed), c.map(speed)), a.length, c.length),
        short: measured(gap(a.map(bit), c.map(bit)), a.length, c.length),
      }
      if (read.measures.cost.verdict === 'unclear') unclear++
    }
    phases.push(read)
  }
  const sent: ReportData['sent'] = {}
  for (const r of records) sent[r.sent ?? 'none'] = (sent[r.sent ?? 'none'] ?? 0) + 1
  // The classifier runs on every turn, control turns too (they need a phase to be compared by).
  const counted = records.filter(r => r.cls)
  const cls = counted.map(r => r.cls!)
  const spent = sum(cls.map(classifierCost))
  const perTurn = counted.length ? spent / counted.length : 0
  const calls = sum(cls.map(c => c.calls))
  return {
    turns: records.length,
    days: records.length ? (Math.max(...records.map(r => r.t)) - Math.min(...records.map(r => r.t))) / 86_400_000 : 0,
    sessions: new Set(records.map(r => r.s)).size,
    left: all.length - records.length,
    phases,
    sent,
    classifier: counted.length
      ? {
          calls, turns: counted.length, cost: spent, perTurn,
          input: sum(cls.map(c => c.input + c.cacheRead + c.cacheWrite)), out: sum(cls.map(c => c.out)),
          wait: sum(cls.map(c => c.ms)) / Math.max(1, calls) / 1000, missing: records.length - counted.length,
        }
      : null,
    net: compared
      ? {
          phases: done, turns: compared, saved: saved / compared, perTurn, faster: faster / compared, unclear,
          // The classifier's own cost is near-certain: once every phase's saving is clear, the sign decides.
          verdict: unclear ? 'unclear' : saved / compared - perTurn > 0 ? 'pays' : 'costs',
        }
      : null,
  }
}

/** The report as text: where no pane can be drawn (claude -p), and the pane's own words. */
export function report(all: readonly TurnRecord[]) {
  const d = reportData(all)
  if (!d.turns) return 'no turns recorded yet'
  const why = 'at high either way, another own effort, an effort you asked for, plan mode, or one held over'
  const row = (x: ArmRead) =>
    `${x.turns} turns · ${usd(x.cost)} a turn · model time ${sec(x.time)} median · fell short ${Math.round(x.short * 100)}%`
  const judged = (name: string, m: MeasureRead, show: (x: number) => string) =>
    `${name} ${show(m.share)} (90% range ${show(m.low)} … ${show(m.high)}) → ${VERDICT[m.verdict]}`
  const lines = d.phases.map(p => {
    const title = groupTitle(p.who, p.agent)
    if (!p.pilot && !p.control) return `${title} · ${p.phase}: ${p.same} turns, none comparable (${why})`
    const head = `${title} · ${p.phase} (pilot ${p.efforts.join('/') || '—'} vs high)`
    const verdict = p.measures
      ? [judged('cost a turn', p.measures.cost, percent), judged('model time', p.measures.time, percent), judged('fell short', p.measures.short, points)].join('\n  ')
      : `too few turns to compare (need ${ENOUGH}+ in each; ${p.need.pilot} pilot and ${p.need.control} control to go)`
    return `${head}:\n  pilot:   ${p.pilot ? row(p.pilot) : 'none'}\n  control: ${p.control ? row(p.control) : 'none'}${p.same ? `\n  ${p.same} more not compared (${why})` : ''}\n  ${verdict}`
  })
  const c = d.classifier
  const own = c
    ? `Effort Pilot's own cost (Haiku classifier): ${c.calls} calls on ${c.turns} turns, ${kTok(c.input)} in / ${kTok(c.out)} out tokens ≈${usd(c.cost)} — ${usd(c.perTurn)} a turn; it waits ${c.wait.toFixed(1)}s before a prompt${c.missing ? ` (${c.missing} turns carry no classifier cost)` : ''}`
    : 'Effort Pilot\'s own cost: not recorded yet'
  const n = d.net
  const net = n
    ? `net over ${n.phases} compared phases (${n.turns} pilot turns): cost ${usd(n.saved)} a turn saved − classifier ${usd(n.perTurn)} = ${usd(n.saved - n.perTurn)} → ${netWords(n)}; model time ${sec(Math.abs(n.faster))} a turn ${n.faster >= 0 ? 'faster' : 'slower'}; quality: see "fell short" per phase`
    : `net: not known yet — no phase has ${ENOUGH}+ turns on each arm`
  return [
    `${d.turns} turns over ${d.days.toFixed(1)} days, ${d.sessions} sessions${d.left ? ` (${d.left} test or failed turns left out)` : ''} · costs at API prices (a common unit for Opus, Fable and Haiku tokens)`,
    ...lines,
    own,
    net,
  ].join('\n\n')
}
