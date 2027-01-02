import type { On } from 'claude-code'
import { describe, expect } from 'claude-code/testing'
import { test } from './testkit'
import type { Engine } from 'claude-code/testing'

import type { Route, Task } from '../types'
import { carry, DEFAULTS, DIG_LINE, dug, forSkill, forTalkSkill, isTalk, mayDig, mayOrder, ordered, PLAN_ORDER_LINE, SKILL_LINE, skillPrompt } from './route'

// Two turns that ran at the wrong effort. A defect reported only as questions ("what is this? did you even test it?")
// on a first turn reads as chat. A plan and its build in one message ("plan it all, then implement"): no new message
// comes when the agent moves on from planning to carrying the plan out, so a skill the main loop loads during a plan is
// read. A message that reads as talk though the agent answers it with real work ("did you run the checks? it should all
// look good"): the skill it loads tells, and is read too. An order that ends a plan's work ("go" after "merge and
// deploy?"): the plan's build reads as hard too, so a second read tells the two apart. A first message that asks the agent
// to find something out in casual words ("did it get any faster?"): read as talk, so a second read tells it from a lookup.

type Usage = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }
const usage = (): Usage => ({ input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 })
const reply = (phase: string, continues: boolean, why: string) => `{"phase":"${phase}","hard":false,"continues":${continues},"asked":"none","build":"none","faulted":false,"why":"${why}"}`
const PLAN = reply('plan', false, 'plan the export, then build it')
const BUILD = reply('implement', false, 'add the export button')
const CARRY = reply('implement', true, 'the skill carries out the plan')
const REVIEW = reply('plan', true, 'the skill reviews the plan')
const RESEARCH = reply('analyze', true, 'the skill researches a library')
const LOOKUP = reply('chat', false, 'one fact to look up')
/** A classifier call that fails (a timeout, an outage). */
const FAIL = 'FAIL'
const SESSION = 'claude-opus-5-5'
const FABLE = 'claude-fable-5-2'
const ON = { planModeModel: FABLE, planModelForPlans: true }
const PLANNING = `Effort Pilot: planning on ${FABLE} at high (the plan-mode model, set for plans too); back on the session's model (${SESSION}) when building starts.`
const BACK = `Effort Pilot: back on the session's model (${SESSION}) at medium for the build.`

/** dig: what the second read of a first message read as talk (DIG_LINE) answers; it takes none of the replies. */
function engine(on: On, reply: string[], dig = LOOKUP) {
  const seen = { digs: [] as string[], models: [] as string[], sent: [] as unknown[], added: [] as string[], status: [] as string[], toasts: [] as string[], prompts: [] as string[] }
  const replies = [...reply]
  const answer = () => (replies.length > 1 ? replies.shift()! : replies[0]!)
  on('command.register', () => ({ value: { command: 'effort-pilot' } }))
  on('session.model', () => ({ value: SESSION }))
  on('session.id', () => ({ value: 's1' }))
  on('session.messages', () => ({ value: [] }))
  on('clock.now', () => ({ value: 0 }))
  on('model.complete', (_$, e) => {
    const second = e.prompt.includes(DIG_LINE)
    ;(second ? seen.digs : seen.prompts).push(e.prompt)
    const text = second ? dig : answer()
    if (text === FAIL) throw new Error('timed out')
    return { value: { isAnswered: true, text, usage: usage() } }
  })
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('ui.status', (_$, e) => {
    seen.status.push(e.text ?? '')
    return { value: undefined }
  })
  on('ui.toast', (_$, e) => {
    seen.toasts.push(String((e as { text?: unknown }).text ?? ''))
    return { value: undefined }
  })
  on('ui.log', () => ({ value: undefined }))
  on('env.get', () => ({ value: undefined }))
  on('turn.complete', () => ({ text: 'done' }))
  on('command.run', () => ({ text: '' }))
  on('classic.UserPromptSubmit', () => ({}) as never)
  on('session.append', (_$, e, next) => {
    seen.added.push(e.message.content.map(b => (b.type === 'text' ? b.text : '')).join(''))
    return next(e)
  })
  on('tool.call', () => ({ result: {}, text: 'Launching skill' }) as never)
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_$, e) {
    if (e.agentId === undefined) {
      seen.models.push(e.model)
      seen.sent.push(e.effort)
    }
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], usage: usage() } as never
  })
  return seen
}

let n = 0
let messages = 0
async function step($: Engine, turnId: string, index: number) {
  for await (const _ of $.turn.step({ turnId, index, model: SESSION, effort: 'high', messageCount: ++messages })) { /* drain */ }
}
async function turn($: Engine, text: string, permission: 'plan' | 'default' = 'default') {
  const id = `t${++n}`
  await $.prompt.submit({ text, origin: { kind: 'composer' } } as never)
  await $.classic.UserPromptSubmit({ prompt: text, permission_mode: permission } as never)
  await $.turn.start({ text, turnId: id })
  await step($, id, 0)
  return id
}
const skill = ($: Engine, name: string, args = '', agentId?: string) =>
  $.tool.call({ tool: 'Skill', skill: name, args, tool_use_id: `s${++n}`, ...(agentId ? { agentId } : {}) } as never)
const PLAN_IT = 'Plan the CSV export for the reports page, then implement it.'

describe('a skill the agent loads during a plan', () => {
  test('one that carries the plan out goes back on the session\'s model at the build effort from the next request, and says so', { options: ON }, async ($, on) => {
    const seen = engine(on, [PLAN, CARRY])
    const id = await turn($, PLAN_IT)
    await skill($, 'tools:implement-plan', 'docs/plans/csv-export.md')
    await step($, id, 1)
    expect(seen.models).toEqual([FABLE, SESSION])
    expect(seen.sent).toEqual(['high', 'medium'])
    expect(seen.added).toEqual([PLANNING, BACK])
    expect(seen.toasts.at(-1)).toBe(`Effort Pilot: back on ${SESSION} at medium for the build`)
    expect(seen.status.at(-1)).toBe('effort: med implement')
    // The classifier read the skill's name and arguments, with the person's message that began the plan.
    expect(seen.prompts).toHaveLength(2)
    expect(seen.prompts[1]).toContain('The skill the agent loads: tools:implement-plan')
    expect(seen.prompts[1]).toContain('docs/plans/csv-export.md')
    expect(seen.prompts[1]).toContain(PLAN_IT)
  })

  test('with the plan model off, the effort alone goes to the build\'s', async ($, on) => {
    const seen = engine(on, [PLAN, CARRY])
    const id = await turn($, PLAN_IT)
    await skill($, 'executing-plans')
    await step($, id, 1)
    expect(seen.models).toEqual([SESSION, SESSION])
    expect(seen.sent).toEqual(['high', 'medium'])
    expect(seen.added).toEqual(['Effort Pilot: reasoning effort is now medium, for carrying out the plan.'])
    expect(seen.toasts.at(-1)).toBe('effort: high → med implement')
  })

  test('a build effort the person named for the plan is the one the build goes at', async ($, on) => {
    const named = '{"phase":"plan","hard":false,"continues":false,"asked":"none","build":"high","faulted":false,"why":"plan, then build on high"}'
    // A level named is read twice.
    const seen = engine(on, [named, named, CARRY])
    const id = await turn($, 'Plan the CSV export, then implement it on high.')
    await skill($, 'implement-plan')
    await step($, id, 1)
    expect(seen.sent).toEqual(['high', 'high'])
    expect(seen.status.at(-1)).toBe('effort: high · you asked')
  })

  for (const [what, read] of [['writes or reviews the plan', REVIEW], ['researches something the plan needs', RESEARCH]] as const) {
    test(`one that ${what} changes nothing`, { options: ON }, async ($, on) => {
      const seen = engine(on, [PLAN, read])
      const id = await turn($, PLAN_IT)
      await skill($, 'review-plan')
      await step($, id, 1)
      expect(seen.models).toEqual([FABLE, FABLE])
      expect(seen.sent).toEqual(['high', 'high'])
      expect(seen.added).toEqual([PLANNING])
      expect(seen.prompts).toHaveLength(2)
    })
  }

  test('a read that fails changes nothing', { options: ON }, async ($, on) => {
    const seen = engine(on, [PLAN, FAIL])
    const id = await turn($, PLAN_IT)
    await skill($, 'implement-plan')
    await step($, id, 1)
    expect(seen.models).toEqual([FABLE, FABLE])
    expect(seen.sent).toEqual(['high', 'high'])
    expect(seen.added).toEqual([PLANNING])
  })

  test('with a build under way, no plan, the skill is not read', { options: ON }, async ($, on) => {
    const seen = engine(on, [BUILD])
    const id = await turn($, 'Add an export button to the reports page.')
    await skill($, 'test-driven-development')
    await step($, id, 1)
    expect(seen.prompts).toHaveLength(1)
    expect(seen.sent).toEqual(['medium', 'medium'])
  })

  test('in plan mode the skill is not read: leaving plan mode sets the build', { options: ON }, async ($, on) => {
    const seen = engine(on, [PLAN])
    const id = await turn($, 'Plan the CSV export for the reports page.', 'plan')
    const before = seen.prompts.length
    await skill($, 'implement-plan')
    await step($, id, 1)
    expect(seen.prompts).toHaveLength(before)
    expect(seen.sent).toEqual(['high', 'high'])
  })

  test('a subagent\'s skill is not read', { options: ON }, async ($, on) => {
    const seen = engine(on, [PLAN, CARRY])
    const id = await turn($, PLAN_IT)
    await skill($, 'implement-plan', '', 'a1')
    await step($, id, 1)
    expect(seen.prompts).toHaveLength(1)
    expect(seen.models).toEqual([FABLE, FABLE])
  })

  test('with the effort set by hand, the plan goes at it and the skill is still read: the build at the build effort', { options: ON }, async ($, on) => {
    const seen = engine(on, [PLAN, CARRY])
    await $.command.run({ command: 'effort', args: 'max', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
    const id = await turn($, PLAN_IT)
    await skill($, 'implement-plan')
    await step($, id, 1)
    expect(seen.prompts).toHaveLength(2)
    expect(seen.models).toEqual([FABLE, SESSION])
    expect(seen.sent).toEqual(['max', 'medium'])
  })
})

describe('a first message read as talk', () => {
  const CASUAL = 'We moved the search index last week, did it get any faster?'
  const FIND = reply('analyze', false, 'compare the times and judge')

  test('that asks for something to find out goes at the analyze effort, and is the work under way', async ($, on) => {
    const seen = engine(on, [LOOKUP, reply('trivial', true, 'a word to go on')], FIND)
    await turn($, CASUAL)
    await turn($, 'ok, go on')
    expect(seen.sent).toEqual(['high', 'high'])
    expect(seen.digs).toHaveLength(1)
    expect(seen.digs[0]).toContain(CASUAL)
    expect(seen.prompts).toHaveLength(2)
    expect(seen.status[0]).toBe('effort: high analyze')
  })
  test('that asks for a fact to look up stays at the talk effort', async ($, on) => {
    const seen = engine(on, [LOOKUP])
    await turn($, 'Which port does the dev server use?')
    expect(seen.sent).toEqual(['low'])
    expect(seen.digs).toHaveLength(1)
  })
  test('a second read that fails leaves the first one\'s effort', async ($, on) => {
    const seen = engine(on, [LOOKUP], FAIL)
    await turn($, CASUAL)
    expect(seen.sent).toEqual(['low'])
    expect(seen.digs).toHaveLength(1)
  })
  test('is read once more only as the first message, and only when it reads as talk', async ($, on) => {
    const seen = engine(on, [reply('implement', false, 'add a button'), LOOKUP], FIND)
    await turn($, 'Add an export button to the reports page.')
    await turn($, CASUAL)
    expect(seen.digs).toHaveLength(0)
    expect(seen.sent).toEqual(['medium', 'medium'])
  })
  test('in plan mode it goes at the plan effort, whatever the second read says', { options: { planEffort: 'xhigh' } }, async ($, on) => {
    const seen = engine(on, [LOOKUP], FIND)
    await turn($, CASUAL, 'plan')
    expect(seen.sent).toEqual(['xhigh'])
  })
  test('dug: only an analysis raises it, at the analyze effort, with no level the second read names; mayDig: only talk with nothing before it, no level named, and an analysis worth more', () => {
    const talk: Route = { phase: 'chat', hard: false, effort: 'low', continues: false, why: 'a question' }
    const find: Route = { phase: 'analyze', hard: false, effort: 'max', continues: true, asked: 'max', why: 'you asked for max: judge the times' }
    expect(dug(talk, find)).toEqual({ phase: 'analyze', hard: false, effort: 'high', continues: false, why: 'judge the times' })
    expect(dug(talk, find, { ...DEFAULTS, analyze: 'medium' }).effort).toBe('medium')
    expect(dug(talk, { ...find, phase: 'implement', hard: true })).toBe(talk)
    expect(dug(talk, null)).toBe(talk)
    expect(mayDig(null, talk, '')).toBe(true)
    expect(mayDig(null, talk, 'Done: the index is moved.')).toBe(false)
    expect(mayDig({ phase: 'chat', hard: false, effort: 'low', text: 'hi' }, talk, '')).toBe(false)
    expect(mayDig(null, null, '')).toBe(false)
    expect(mayDig(null, { ...talk, phase: 'trivial' }, '')).toBe(false)
    expect(mayDig(null, { ...talk, asked: 'low' }, '')).toBe(false)
    expect(mayDig(null, { ...talk, faulted: true }, '')).toBe(false)
    expect(mayDig(null, talk, '', { ...DEFAULTS, analyze: 'low' })).toBe(false)
  })
})

describe('an order at the end of a plan\'s work', () => {
  const hard = (phase: string, hard = true) => reply(phase, true, 'merge and deploy').replace('"hard":false', `"hard":${hard}`)

  test('one that cannot be taken back goes at the hard-build effort for its turn, and the next step at the build\'s', async ($, on) => {
    const seen = engine(on, [PLAN, hard('implement'), hard('implement'), reply('implement', true, 'add a header row')])
    await turn($, PLAN_IT)
    await turn($, 'go')
    await turn($, 'Also add a header row.')
    expect(seen.sent).toEqual(['high', 'high', 'medium'])
    expect(seen.prompts).toHaveLength(4)
    expect(seen.prompts.map(p => p.includes(PLAN_ORDER_LINE))).toEqual([false, false, true, false])
  })
  test('building the plan stays at the build effort, though it reads as hard at first', async ($, on) => {
    const seen = engine(on, [PLAN, hard('implement'), hard('implement', false)])
    await turn($, PLAN_IT)
    await turn($, 'go')
    expect(seen.sent).toEqual(['high', 'medium'])
  })
  test('a second read that fails leaves the first one\'s effort', async ($, on) => {
    const seen = engine(on, [PLAN, hard('implement'), FAIL])
    await turn($, PLAN_IT)
    await turn($, 'go')
    expect(seen.sent).toEqual(['high', 'medium'])
  })
  test('a question about the plan is read once', async ($, on) => {
    const seen = engine(on, [PLAN, reply('chat', true, 'a question')])
    await turn($, PLAN_IT)
    await turn($, 'Why a separate table?')
    expect(seen.prompts).toHaveLength(2)
  })
  test('ordered: a word to go on becomes the order; mayOrder: only under a plan with no build effort asked, and not pushback or an asked level', () => {
    const plan: Task = { phase: 'plan', hard: false, effort: 'high', text: PLAN_IT }
    const go: Route = { phase: 'trivial', hard: false, effort: 'low', continues: false, why: 'go' }
    const order: Route = { phase: 'implement', hard: true, effort: 'high', continues: true, asked: 'max', why: 'deploy' }
    const r = ordered(go, order)
    expect(r).toEqual({ phase: 'implement', hard: true, effort: 'high', continues: true, final: true, why: 'deploy' })
    expect(ordered(go, { ...order, hard: false })).toBe(go)
    expect(ordered(go, null)).toBe(go)
    const after = carry(plan, r, 'go')
    expect(after.route.effort).toBe('high')
    expect(after.task).toEqual(expect.objectContaining({ phase: 'implement', effort: 'medium', fromPlan: true }))
    expect(carry(plan, r, 'go', { ...DEFAULTS, hardBuild: 'medium' }).route.effort).toBe('medium')
    expect(mayOrder(plan, go)).toBe(true)
    expect(mayOrder({ ...plan, build: 'medium' }, go)).toBe(false)
    expect(mayOrder({ ...plan, phase: 'implement', fromPlan: true }, go)).toBe(false)
    expect(mayOrder(plan, { ...go, phase: 'fix', hard: true, continues: true, faulted: true })).toBe(false)
    expect(mayOrder(plan, { ...go, asked: 'low' })).toBe(false)
  })
})

describe('a message that says the work fell short, read as chat', () => {
  const FAULTED = '{"phase":"chat","hard":false,"continues":false,"asked":"none","build":"none","faulted":true,"why":"asks why it posts five times"}'
  const ASIDE = reply('chat', false, 'a side question')
  test('on a first turn goes as a fix at the hard-build effort', async ($, on) => {
    const seen = engine(on, [FAULTED])
    await turn($, 'What is this? It posts the same text five times. Did you even test it?')
    expect(seen.sent).toEqual(['high'])
    expect(seen.status.at(-1)).toBe('effort: high fix')
  })
  test('after a side question goes as a fix too; a question that does not say so stays at the talk effort, and one during that fix keeps it', async ($, on) => {
    const seen = engine(on, [ASIDE, ASIDE, FAULTED, ASIDE])
    for (const text of ['What time zone are the logs in?', 'And which file holds the rules?', 'Why did it pick the wrong country again? Don\'t you read the rules?', 'Which file holds the rules?']) {
      await $.turn.complete({ turnId: await turn($, text), answer: 'done', durationMs: 5, isAborted: false, reason: 'answer' } as never)
    }
    expect(seen.sent).toEqual(['low', 'low', 'high', 'high'])
  })
})

describe('forSkill', () => {
  const plan: Task = { phase: 'plan', hard: false, effort: 'high', text: 'plan it, then build it' }
  const pick = (phase: Route['phase']): Route => ({ phase, hard: phase === 'fix', effort: 'high', continues: true, why: 'the skill' })
  test('carrying the plan out, or fixing in it, is the build at the build effort, never the hard one', () => {
    for (const phase of ['implement', 'fix'] as const) {
      const r = forSkill(plan, pick(phase))!
      expect(r.route).toEqual(expect.objectContaining({ phase: 'implement', hard: false, effort: 'medium' }))
      expect(r.task).toEqual(expect.objectContaining({ phase: 'implement', effort: 'medium' }))
    }
  })
  test('a build model and a test stage the plan holds go with the build', () => {
    const r = forSkill({ ...plan, build: 'high', buildModel: 'sonnet', testModel: 'haiku', test: 'low' }, pick('implement'))!
    expect(r.route).toEqual(expect.objectContaining({ effort: 'high', model: 'sonnet', asked: 'high' }))
    expect(r.task).toEqual(expect.objectContaining({ testModel: 'haiku', test: 'low' }))
  })
  test('any other read, none, or no plan under way changes nothing', () => {
    for (const phase of ['plan', 'analyze', 'chat', 'trivial'] as const) expect(forSkill(plan, pick(phase))).toBeNull()
    expect(forSkill(plan, null)).toBeNull()
    expect(forSkill(null, pick('implement'))).toBeNull()
    expect(forSkill({ ...plan, phase: 'analyze' }, pick('implement'))).toBeNull()
  })
  test('the prompt names the skill, its arguments and the plan\'s message', () => {
    const p = skillPrompt('execute-plan', 'step 2', plan)
    expect(p).toContain('The skill the agent loads: execute-plan')
    expect(p).toContain('step 2')
    expect(p).toContain('plan it, then build it')
    expect(skillPrompt('brainstorming', '', plan)).toContain('brainstorming (no arguments)')
  })
  test('a skill that only gets ready for the plan is told apart from its build, in the line a skill during a plan carries', () => {
    const p = skillPrompt('using-git-worktrees', 'csv-export: plan it, then build it', plan)
    expect(p).toContain(SKILL_LINE)
    expect(SKILL_LINE).toContain('Getting ready is never implement')
    // On a turn read as talk the skill goes with its own line: getting ready is judged there with the message.
    expect(skillPrompt('using-git-worktrees', '', null, 'did it work?')).not.toContain('Getting ready')
  })
  test('a develop skill that names the plan and the worktree to build in carries the plan out, it does not get ready', () => {
    const p = skillPrompt('develop', 'CSV export, plan docs/csv-export-plan.md, worktree csv-export', plan)
    expect(p).toContain('a develop skill builds: implement, also where its arguments name the plan and the worktree')
    expect(skillPrompt('develop', '', null, 'did it work?')).not.toContain('a develop skill builds')
  })
})

describe('a skill the agent loads on a turn read as talk', () => {
  const CHAT = reply('chat', false, 'asks whether the checks ran')
  const EDITS = reply('implement', false, 'a design pass with fixes')
  const HARD = '{"phase":"implement","hard":true,"continues":false,"asked":"none","build":"none","faulted":false,"why":"reworks every page"}'
  const LOOKUP = reply('chat', false, 'reads a number')
  const ASK = 'Did you run the checks? The pages should all look good too.'

  test('real work raises the turn to its effort from the next request, says so, and its follow-ups keep it', async ($, on) => {
    const seen = engine(on, [CHAT, EDITS, reply('implement', true, 'one more page')])
    const id = await turn($, ASK)
    await skill($, 'tools:design-review', 'every page, with fixes')
    await step($, id, 1)
    expect(seen.sent).toEqual(['low', 'medium'])
    expect(seen.added).toEqual(['Effort Pilot: reasoning effort is now medium, for the work this skill does.'])
    expect(seen.toasts.at(-1)).toBe('effort: low → med implement')
    expect(seen.status.at(-1)).toBe('effort: med implement')
    // The classifier read the skill with the message that began the turn.
    expect(seen.prompts[1]).toContain(ASK)
    expect(seen.prompts[1]).toContain('The skill the agent loads: tools:design-review')
    expect(seen.prompts[1]).toContain('every page, with fixes')
    await $.turn.complete({ turnId: id, answer: 'done', durationMs: 5, isAborted: false, reason: 'answer' } as never)
    await turn($, 'The settings page too.')
    expect(seen.prompts[2]).toContain('The work under way (implement) began with the message')
    expect(seen.sent.at(-1)).toBe('medium')
  })

  for (const [what, read] of [['hard work', HARD], ['an analysis', RESEARCH], ['a plan', REVIEW]] as const) {
    test(`${what} takes its own effort`, async ($, on) => {
      const seen = engine(on, [CHAT, read])
      const id = await turn($, ASK)
      await skill($, 'some-skill')
      await step($, id, 1)
      expect(seen.sent).toEqual(['low', 'high'])
    })
  }

  test('a plan goes on the plan model where the setting says so', { options: ON }, async ($, on) => {
    const seen = engine(on, [CHAT, REVIEW])
    const id = await turn($, ASK)
    await skill($, 'create-plan')
    await step($, id, 1)
    expect(seen.models).toEqual([SESSION, FABLE])
    expect(seen.added).toEqual([PLANNING])
  })

  for (const [what, read] of [['a lookup', LOOKUP], ['a read that fails', FAIL]] as const) {
    test(`${what} changes nothing, and a later skill is read again`, async ($, on) => {
      const seen = engine(on, [CHAT, read, EDITS])
      const id = await turn($, ASK)
      await skill($, 'db-read', 'signups yesterday')
      await step($, id, 1)
      expect(seen.added).toEqual([])
      await skill($, 'design-review')
      await step($, id, 2)
      expect(seen.sent).toEqual(['low', 'low', 'medium'])
      // Raised, the turn is work: the next skill is not read.
      await skill($, 'test-driven-development')
      expect(seen.prompts).toHaveLength(3)
    })
  }

  test('an effort the person named stands, and the skill is not read', async ($, on) => {
    const low = '{"phase":"chat","hard":false,"continues":false,"asked":"low","build":"none","faulted":false,"why":"a question, on low"}'
    // A level named is read twice.
    const seen = engine(on, [low, low, EDITS])
    const id = await turn($, `${ASK} Keep it on low.`)
    await skill($, 'design-review')
    await step($, id, 1)
    expect(seen.prompts).toHaveLength(2)
    expect(seen.sent).toEqual(['low', 'low'])
  })

  test('a question during a build keeps the build\'s effort, and the skill is not read', async ($, on) => {
    const seen = engine(on, [BUILD, CHAT, HARD])
    await $.turn.complete({ turnId: await turn($, 'Add an export button to the reports page.'), answer: 'done', durationMs: 5, isAborted: false, reason: 'answer' } as never)
    const id = await turn($, ASK)
    await skill($, 'design-review')
    await step($, id, 1)
    expect(seen.prompts).toHaveLength(2)
    expect(seen.sent).toEqual(['medium', 'medium', 'medium'])
  })

  test('a subagent\'s skill is not read', async ($, on) => {
    const seen = engine(on, [CHAT, EDITS])
    const id = await turn($, ASK)
    await skill($, 'design-review', '', 'a1')
    await step($, id, 1)
    expect(seen.prompts).toHaveLength(1)
    expect(seen.sent).toEqual(['low', 'low'])
  })
})

describe('forTalkSkill', () => {
  const route = (phase: Route['phase'], effort: Route['effort'], more: Partial<Route> = {}): Route => ({ phase, hard: false, effort, continues: false, why: 'a read', ...more })
  const talk = route('chat', 'low')
  test('real work becomes the work under way, with the person\'s message', () => {
    const r = forTalkSkill(talk, route('fix', 'medium'), 'Is it all fine?')!
    expect(r.route).toEqual({ phase: 'fix', hard: false, effort: 'medium', continues: false, why: 'the skill it loads: a read' })
    expect(r.task).toEqual({ phase: 'fix', hard: false, effort: 'medium', text: 'Is it all fine?' })
  })
  test('a level or a model the read seems to name is no ask: the effort is the phase\'s', () => {
    const r = forTalkSkill(talk, route('implement', 'max', { asked: 'max', model: 'fable' }), 'Is it all fine?')!
    expect(r.route).toEqual({ phase: 'implement', hard: false, effort: 'medium', continues: false, why: 'the skill it loads: a read' })
  })
  test('never lowers: work that needs no more than the turn has changes nothing', () => {
    const config = { ...DEFAULTS, talk: 'high' as const }
    expect(forTalkSkill(route('chat', 'high'), route('implement', 'medium'), 'x', config)).toBeNull()
    expect(forTalkSkill(talk, route('chat', 'low'), 'x')).toBeNull()
    expect(forTalkSkill(talk, null, 'x')).toBeNull()
  })
  test('only a turn read as talk, at its own effort', () => {
    expect(isTalk(talk)).toBe(true)
    expect(isTalk(route('trivial', 'low'))).toBe(true)
    expect(isTalk(route('chat', 'medium', { kept: true }))).toBe(false)
    expect(isTalk(route('chat', 'low', { asked: 'low' }))).toBe(false)
    expect(isTalk(route('analyze', 'high'))).toBe(false)
    expect(isTalk(null)).toBe(false)
  })
})
