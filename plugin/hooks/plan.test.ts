import type { On } from 'claude-code'
import { expect } from 'claude-code/testing'
import { test } from './testkit'
import { PLAN_BUILD_LINE } from './route'
import type { Engine } from 'claude-code/testing'

// Claude Code takes a new effort only on a request with new input: a step whose only new input is tool results keeps
// the one in effect. A plan approved or plan mode entered mid-turn adds one line after the tool's result, which names the
// effort the next message brings. From Claude Code 2.1.348 an approval into a mode that asks for fewer permissions
// brings it at once, unless a line stands right behind the approval: the pilot's goes with the next tool's result.

const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const PLAN = '{"phase":"plan","hard":false,"continues":false,"asked":"none","build":"none","faulted":false,"why":"design the feature"}'
const PLAN_MAX = '{"phase":"plan","hard":false,"continues":false,"asked":"max","build":"none","faulted":false,"why":"design the feature"}'
const BUILD = '{"phase":"implement","hard":false,"continues":false,"asked":"none","build":"none","faulted":false,"why":"add the button"}'
const APPROVED = 'User has approved your plan. You can now start coding.'

/** Holds an approval open between its tool running and the call returning, where Claude Code runs the classic hook. */
type Gate = { entered: () => void; named: Promise<void> }
type Answer = { deny: string } | { isError: true } | { approved: true }

/**
 * A session on a managed model: what the classifier answers, what each request carried, the lines the plugin added, the
 * status lines shown and the turn records kept (in a file system in memory).
 */
function engine(on: On, reply: string | ((prompt: string) => string), answer: Answer = { approved: true }, version?: string, gate?: Gate) {
  const seen = { sent: [] as unknown[], added: [] as string[], status: [] as string[], files: new Map<string, string>() }
  const records = () => [...seen.files.values()].flatMap(t => t.split('\n').filter(Boolean)).map(l => JSON.parse(l) as Record<string, unknown>)
  on('command.register', () => ({ value: { command: 'effort-pilot' } }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  if (version) on('session.version', () => ({ value: { version, base: version, builtAt: '2026-12-15T00:00:00Z' } }))
  on('session.id', () => ({ value: 's1' }))
  on('session.messages', () => ({ value: [] }))
  on('clock.now', () => ({ value: 0 }))
  on('model.complete', (_$, e) => ({ value: { isAnswered: true, text: typeof reply === 'string' ? reply : reply(e.prompt), usage } }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('ui.status', (_$, e) => {
    seen.status.push(e.text ?? '')
    return { value: undefined }
  })
  on('env.get', (_$, e) => ({ value: e.name === 'HOME' ? '/home/someone' : undefined }))
  on('fs.exists', (_$, e) => ({ value: seen.files.has(e.path) }))
  on('fs.read', (_$, e) => ({ value: seen.files.get(e.path) ?? '' }))
  on('fs.write', (_$, e) => {
    seen.files.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.list', () => ({ value: [] }))
  on('turn.complete', () => ({ text: 'done' }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('command.run', () => ({ text: '' }))
  on('classic.UserPromptSubmit', () => ({}) as never)
  on('session.append', (_$, e, next) => {
    seen.added.push(e.message.content.map(b => (b.type === 'text' ? b.text : '')).join(''))
    return next(e)
  })
  on('classic.PostToolUse', () => ({}) as never)
  if (gate) on('tool.call', { tool: 'ExitPlanMode' }, async (_$, e, next) => {
    gate.entered()
    await gate.named
    return next(e)
  })
  on('tool.call', { tool: 'ToolSearch' }, (_$, e) => ({ result: { matches: e.query === 'none' ? [] : e.query.split(' '), query: e.query, total_deferred_tools: 9 }, text: 'found' }) as never)
  on('tool.call', (_$, e) => (e.tool !== 'ExitPlanMode' && e.tool !== 'EnterPlanMode' ? { result: 'ok', text: 'ok' } : 'deny' in answer ? answer : 'isError' in answer
    ? { isError: true, result: 'it failed', text: 'it failed' }
    : { result: { plan: 'Add the button.' }, text: APPROVED }) as never)
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_$, e) {
    seen.sent.push(e.effort)
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], usage } as never
  })
  return { ...seen, records }
}

const complete = ($: Engine) => $.turn.complete({ turnId: 't1', answer: 'done', durationMs: 5, isAborted: false, reason: 'answer' } as never)

async function step($: Engine, index: number) {
  for await (const _ of $.turn.step({ turnId: 't1', index, model: 'claude-opus-5-5', effort: 'high', messageCount: index + 1 })) { /* drain */ }
}

/** A prompt typed in plan mode, its turn's first request. */
async function planning($: Engine) {
  await $.prompt.submit({ text: 'Plan a CSV export for the reports page.', origin: { kind: 'composer' } } as never)
  await $.classic.UserPromptSubmit({ prompt: 'Plan a CSV export for the reports page.', permission_mode: 'plan' } as never)
  await $.turn.start({ text: 'Plan a CSV export for the reports page.', turnId: 't1' })
  await step($, 0)
}

/** A build prompt typed outside plan mode, its turn's first request. */
async function building($: Engine) {
  await $.prompt.submit({ text: 'Add an export button to the reports page.', origin: { kind: 'composer' } } as never)
  await $.classic.UserPromptSubmit({ prompt: 'Add an export button to the reports page.', permission_mode: 'default' } as never)
  await $.turn.start({ text: 'Add an export button to the reports page.', turnId: 't1' })
  await step($, 0)
}

const exit = ($: Engine, agentId?: string) => $.tool.call({ tool: 'ExitPlanMode', plan: 'Add the button.', tool_use_id: 'tu1', ...(agentId ? { agentId } : {}) } as never)
const enter = ($: Engine, agentId?: string) => $.tool.call({ tool: 'EnterPlanMode', tool_use_id: 'tu2', ...(agentId ? { agentId } : {}) } as never)
const stats = async ($: Engine) => (await $.command.run({ command: 'effort-pilot', args: 'stats', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })).text

test('an approved plan adds one line naming the build effort, and the next request goes at it', async ($, on) => {
  const seen = engine(on, PLAN)
  await planning($)
  await exit($)
  await step($, 1)
  expect(seen.added).toEqual(['Effort Pilot: reasoning effort goes to medium from the next message, for carrying out the approved plan.'])
  expect(seen.sent).toEqual(['high', 'medium'])
})

/** A plan approved on this Claude Code: the classic hook names the mode plan mode was left for, then the call returns. */
async function approvedInto($: Engine, on: On, version: string, mode: string) {
  let entered = () => {}
  let named = () => {}
  const running = new Promise<void>(done => (entered = done))
  const seen = engine(on, PLAN, { approved: true }, version, { entered: () => entered(), named: new Promise<void>(done => (named = done)) })
  await planning($)
  const call = exit($) as Promise<{ context?: string[] }>
  await running
  await $.classic.PostToolUse({ tool_name: 'ExitPlanMode', tool_input: {}, tool_response: {}, tool_use_id: 'tu1', permission_mode: mode } as never)
  named()
  return { seen, approval: await call }
}
const bash = ($: Engine) => $.tool.call({ tool: 'Bash', command: 'ls', tool_use_id: 'tu9' } as never) as Promise<{ context?: string[] }>
/** A tool search that finds these tools: the engine hands their definitions to the model with the next request. */
const search = ($: Engine, matches: string[]) => $.tool.call({ tool: 'ToolSearch', query: matches.join(' ') || 'none', tool_use_id: 'tu8' } as never)
const NOW = 'Effort Pilot: reasoning effort is now medium, for carrying out the approved plan.'
const NEXT = 'Effort Pilot: reasoning effort goes to medium from the next message, for carrying out the approved plan.'

for (const mode of ['auto', 'acceptEdits', 'bypassPermissions']) {
  test(`on Claude Code 2.1.348 a plan approved into ${mode} adds no line behind the approval: it goes with the next tool's result, once`, async ($, on) => {
    const { seen, approval } = await approvedInto($, on, '2.1.348', mode)
    expect(approval.context).toBe(undefined)
    await step($, 1)
    expect(seen.added).toEqual([])
    expect(seen.sent).toEqual(['high', 'medium'])
    expect((await bash($)).context).toEqual([NOW])
    expect((await bash($)).context).toBe(undefined)
  })
}

test('an approval that keeps asking for each edit still names the next message', async ($, on) => {
  const { seen } = await approvedInto($, on, '2.1.348', 'default')
  expect(seen.added).toEqual([NEXT])
  expect((await bash($)).context).toBe(undefined)
})

test('on Claude Code 2.1.347 an approval into auto mode still names the next message', async ($, on) => {
  const { seen } = await approvedInto($, on, '2.1.347', 'auto')
  expect(seen.added).toEqual([NEXT])
  expect((await bash($)).context).toBe(undefined)
})

test('after an approved plan, a remark or a side question keeps the build effort; a new tiny task may go low', async ($, on) => {
  const read = (phase: string, continues: boolean) => JSON.stringify({ phase, hard: false, continues, asked: 'none', build: 'none', faulted: false, why: `reads as ${phase}` })
  let reply = PLAN
  const seen = engine(on, () => reply)
  await planning($)
  await exit($)
  await step($, 1)
  await complete($)
  const said = async (text: string, turnId: string) => {
    await $.prompt.submit({ text, origin: { kind: 'composer' } } as never)
    await $.classic.UserPromptSubmit({ prompt: text, permission_mode: 'default' } as never)
    await $.turn.start({ text, turnId })
    for await (const _ of $.turn.step({ turnId, index: 0, model: 'claude-opus-5-5', effort: 'high', messageCount: 3 })) { /* drain */ }
    await $.turn.complete({ turnId, answer: 'done', durationMs: 5, isAborted: false, reason: 'answer' } as never)
  }
  reply = read('chat', true)
  await said('By the way, we never said: the project uses our usual stack, with everything in the database.', 't2')
  reply = read('chat', false)
  await said('And which port does the old service run on?', 't3')
  reply = read('trivial', false)
  await said('Fix the typo in the README title.', 't4')
  expect(seen.sent).toEqual(['high', 'medium', 'medium', 'medium', 'low'])
  expect(seen.status.at(-1)).toBe('effort: low trivial')
})

test('after an approved plan, a remark added to the build keeps the build effort, and so does the question after it', async ($, on) => {
  const read = (phase: string, hard: boolean) => JSON.stringify({ phase, hard, continues: true, asked: 'none', build: 'none', faulted: false, why: `reads as ${phase}` })
  let reply = PLAN
  const seen = engine(on, () => reply)
  await planning($)
  await exit($)
  await step($, 1)
  await complete($)
  const said = async (text: string, turnId: string) => {
    await $.prompt.submit({ text, origin: { kind: 'composer' } } as never)
    await $.classic.UserPromptSubmit({ prompt: text, permission_mode: 'default' } as never)
    await $.turn.start({ text, turnId })
    for await (const _ of $.turn.step({ turnId, index: 0, model: 'claude-opus-5-5', effort: 'high', messageCount: 3 })) { /* drain */ }
    await $.turn.complete({ turnId, answer: 'done', durationMs: 5, isAborted: false, reason: 'answer' } as never)
  }
  reply = read('implement', false)
  await said('By the way, we did not discuss it: the project uses our standard stack, with everything in the database.', 't2')
  reply = read('chat', false)
  await said('And which port does the old service run on?', 't3')
  expect(seen.sent).toEqual(['high', 'medium', 'medium', 'medium'])
})

test('during an approved plan\'s build, an order that cannot be taken back goes at the hard-build effort for its own turn only', async ($, on) => {
  const read = (phase: string, hard: boolean) => JSON.stringify({ phase, hard, continues: true, asked: 'none', build: 'none', faulted: false, why: `reads as ${phase}` })
  const prompts: string[] = []
  let reply = PLAN
  const seen = engine(on, p => { prompts.push(p); return reply })
  await planning($)
  await exit($)
  await step($, 1)
  await complete($)
  const said = async (text: string, turnId: string) => {
    await $.prompt.submit({ text, origin: { kind: 'composer' } } as never)
    await $.classic.UserPromptSubmit({ prompt: text, permission_mode: 'default' } as never)
    await $.turn.start({ text, turnId })
    for await (const _ of $.turn.step({ turnId, index: 0, model: 'claude-opus-5-5', effort: 'high', messageCount: 3 })) { /* drain */ }
    await $.turn.complete({ turnId, answer: 'done', durationMs: 5, isAborted: false, reason: 'answer' } as never)
  }
  reply = read('implement', true)
  await said('Commit everything and deploy it to production.', 't2')
  // The build stays the work under way, at its own effort.
  reply = read('implement', false)
  await said('Also show the export date in the file name.', 't3')
  expect(prompts.at(-1)).toContain(PLAN_BUILD_LINE)
  expect(seen.sent).toEqual(['high', 'medium', 'high', 'medium'])
})

test('plan mode started with a prompt begins the plan with it: a message typed while planning is read against the plan, not the work before it', async ($, on) => {
  const prompts: string[] = []
  let reply = BUILD
  engine(on, p => {
    prompts.push(p)
    return reply
  })
  await building($)
  await complete($)
  // Read as a follow-up of the build before it, which keeps that work's text unless plan mode takes the prompt's.
  reply = PLAN.replace('"continues":false', '"continues":true')
  await planning($)
  await $.prompt.submit({ text: 'and keep the old export working', turnId: 't1', origin: { kind: 'composer' } } as never)
  expect(prompts.at(-1)).toContain('The work under way (plan) began with the message:\n"""\nPlan a CSV export for the reports page.')
  expect(prompts.at(-1)).not.toContain('Add an export button')
})

test('the requests after a plan approved into auto mode count as gone at the build effort, not the planning one', async ($, on) => {
  await approvedInto($, on, '2.1.348', 'auto')
  await step($, 1)
  await step($, 2)
  expect(await stats($)).toContain('high: 1 requests')
  expect(await stats($)).toContain('medium: 2 requests')
})

test('after an approval that keeps asking for each edit the requests count at the planning effort, until a tool search loads a tool', async ($, on) => {
  await approvedInto($, on, '2.1.348', 'default')
  await step($, 1)
  await bash($)
  await step($, 2)
  await search($, [])
  await step($, 3)
  expect(await stats($)).toContain('high: 4 requests')
  expect(await stats($)).not.toContain('medium:')
  await search($, ['Write'])
  await step($, 4)
  expect(await stats($)).toContain('high: 4 requests')
  expect(await stats($)).toContain('medium: 1 requests')
})

test('a plan refused adds nothing', async ($, on) => {
  const seen = engine(on, PLAN, { deny: 'keep planning' })
  await planning($)
  await exit($)
  expect(seen.added).toEqual([])
})

test('a plan whose tool failed adds nothing', async ($, on) => {
  const seen = engine(on, PLAN, { isError: true })
  await planning($)
  await exit($)
  expect(seen.added).toEqual([])
})

test('a subagent\'s plan adds nothing to the main conversation', async ($, on) => {
  const seen = engine(on, PLAN)
  await planning($)
  await exit($, 'agent-1')
  expect(seen.added).toEqual([])
})

test('an approved plan whose build effort is the one in effect adds nothing', { options: { planEffort: 'medium' } }, async ($, on) => {
  const seen = engine(on, PLAN)
  await planning($)
  await exit($)
  await step($, 1)
  expect(seen.added).toEqual([])
  expect(seen.sent).toEqual(['medium', 'medium'])
})

test('an approved plan adds nothing while the pilot is off', async ($, on) => {
  const seen = engine(on, PLAN)
  await planning($)
  await $.command.run({ command: 'effort-pilot', args: 'off', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  await exit($)
  expect(seen.added).toEqual([])
})

test('plan mode entered mid-turn adds one line naming the plan effort, and the next request goes at it', async ($, on) => {
  const seen = engine(on, BUILD)
  await building($)
  await enter($)
  await step($, 1)
  expect(seen.added).toEqual(['Effort Pilot: reasoning effort goes to high from the next message, for planning.'])
  expect(seen.sent).toEqual(['medium', 'high'])
})

test('plan mode entered by a subagent adds nothing', async ($, on) => {
  const seen = engine(on, BUILD)
  await building($)
  await enter($, 'agent-1')
  expect(seen.added).toEqual([])
})

// An effort asked for in the prompt that plan mode was on for is the person's, not the pilot's plan effort: the band says
// so and the record is marked asked, so the report keeps it out of its comparisons.

test('a planning effort asked for in a prompt typed in plan mode shows as asked and is recorded as asked', { options: { measure: true, controlShare: 0 } }, async ($, on) => {
  const seen = engine(on, PLAN_MAX)
  await planning($)
  await complete($)
  expect(seen.status.at(-1)).toBe('effort: max · you asked')
  expect(seen.sent).toEqual(['max'])
  expect(seen.records()).toEqual([expect.objectContaining({ phase: 'plan', chosen: 'max', sent: 'max', asked: true })])
})

test('a prompt typed in plan mode with no effort asked records the plan effort as chosen, not asked', { options: { measure: true, controlShare: 0 } }, async ($, on) => {
  const seen = engine(on, PLAN)
  await planning($)
  await complete($)
  expect(seen.status.at(-1)).toBe('effort: high plan')
  const [r] = seen.records()
  expect(r).toEqual(expect.objectContaining({ phase: 'plan', chosen: 'high', sent: 'high' }))
  expect(r?.asked).toBe(undefined)
})

test('a turn that plans at an asked effort and has its plan approved records the effort it planned at, as asked', { options: { measure: true, controlShare: 0 } }, async ($, on) => {
  const seen = engine(on, PLAN_MAX)
  await planning($)
  await exit($)
  await step($, 1)
  await complete($)
  expect(seen.sent).toEqual(['max', 'medium'])
  expect(seen.records()).toEqual([expect.objectContaining({ phase: 'plan', chosen: 'max', sent: 'max', asked: true })])
})

test('a turn that plans and has its plan approved records the plan effort as chosen', { options: { measure: true, controlShare: 0 } }, async ($, on) => {
  const seen = engine(on, PLAN)
  await planning($)
  await exit($)
  await step($, 1)
  await complete($)
  const [r] = seen.records()
  expect(r).toEqual(expect.objectContaining({ phase: 'plan', chosen: 'high', sent: 'high' }))
  expect(r?.asked).toBe(undefined)
})

test('a turn in plan mode is marked as one, so the report keeps it out of its comparison', { options: { measure: true, controlShare: 0 } }, async ($, on) => {
  const seen = engine(on, PLAN)
  await planning($)
  await complete($)
  expect(seen.records()).toEqual([expect.objectContaining({ phase: 'plan', planMode: true })])
})

test('a plan asked for outside plan mode is not marked as plan mode', { options: { measure: true, controlShare: 0 } }, async ($, on) => {
  const seen = engine(on, PLAN)
  await $.prompt.submit({ text: 'Plan a CSV export for the reports page.', origin: { kind: 'composer' } } as never)
  await $.classic.UserPromptSubmit({ prompt: 'Plan a CSV export for the reports page.', permission_mode: 'default' } as never)
  await $.turn.start({ text: 'Plan a CSV export for the reports page.', turnId: 't1' })
  await step($, 0)
  await complete($)
  const [r] = seen.records()
  expect(r).toEqual(expect.objectContaining({ phase: 'plan', sent: 'high' }))
  expect(r?.planMode).toBe(undefined)
})

// Plan mode left by Shift+Tab is known only from the prompt's own classic UserPromptSubmit, after prompt.submit routed
// the prompt as plan mode's: that prompt is routed again, out of plan mode, before its first request.

test('the first prompt after leaving plan mode by Shift+Tab is classified like any other', async ($, on) => {
  const seen = engine(on, BUILD)
  await planning($)
  await complete($)
  expect(seen.status.at(-1)).toBe('effort: high plan')
  await building($)
  expect(seen.sent).toEqual(['high', 'medium'])
  expect(seen.status.at(-1)).toBe('effort: med implement')
})

test('a prompt that stays in plan mode is not routed again', async ($, on) => {
  const seen = engine(on, BUILD)
  await planning($)
  await complete($)
  await planning($)
  expect(seen.sent).toEqual(['high', 'high'])
  expect(seen.status.at(-1)).toBe('effort: high plan')
})
