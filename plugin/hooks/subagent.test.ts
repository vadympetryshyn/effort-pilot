import type { On } from 'claude-code'
import { describe, expect } from 'claude-code/testing'
import { test } from './testkit'
import type { Engine } from 'claude-code/testing'

// A subagent on the session's model inherits the session's effort, so another effort there was chosen for it. One on
// another model starts at that model's saved effort or its default, which no one chose for it: its brief sets it.

const reply = '{"phase":"analyze","hard":false,"continues":false,"asked":"none","build":"none","faulted":false,"why":"look into it"}'
const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const SESSION = 'claude-opus-5-5[1m]'

/** A session whose main loop went at xhigh on SESSION; env answers from `env`. Counts classifier calls. */
async function session($: Engine, on: On, env: Record<string, string> = {}) {
  const seen = { calls: 0, sent: [] as unknown[], spawned: [] as string[], prompts: [] as string[], logs: [] as string[] }
  on('command.register', () => ({ value: { command: 'effort-pilot' } }))
  on('session.model', () => ({ value: SESSION }))
  on('session.authorize', () => ({ value: { handle: 'h', kind: 'bearer' as const } }))
  on('session.id', () => ({ value: 's1' }))
  on('env.get', (_$, e) => ({ value: env[e.name] }))
  on('clock.now', () => ({ value: 0 }))
  on('model.complete', (_$, e) => {
    seen.calls++
    seen.prompts.push(e.prompt)
    return { value: { isAnswered: true, text: reply, usage } }
  })
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', (_$, e) => {
    seen.logs.push(e.text)
    return { value: undefined }
  })
  on('session.start', () => ({ cwd: '/' }))
  on('agent.spawn', (_$, e) => {
    seen.spawned.push(e.description)
    return { model: e.model ?? SESSION, agentId: 'a1' }
  })
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_$, e) {
    if (e.agentId !== undefined) seen.sent.push(e.effort)
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], usage } as never
  })
  on('turn.complete', () => ({ text: 'done' }))
  await $.session.start({ cwd: '/', surface: null, isInteractive: true })
  await $.turn.start({ text: 'Look into it.', turnId: 'm1' })
  for await (const _ of $.turn.step({ turnId: 'm1', index: 0, model: SESSION, effort: 'xhigh', messageCount: 1 })) { /* drain */ }
  seen.calls = 0
  return seen
}

/** A built-in subagent spawned on `model` (undefined: the session's), its first request at `effort`. */
async function subagent($: Engine, model: string | undefined, runsOn: string, effort: string | number, parentModel = SESSION, subagentType = 'general-purpose') {
  const prompt = 'Find why the login test fails on CI.'
  await $.agent.spawn({ prompt, description: 'investigate', subagentType, model, parentModel, provider: { plugin: 'engine', tier: 'core' }, tool_use_id: 'tu1' } as never)
  await $.turn.start({ text: prompt, turnId: 's1', agentId: 'a1' } as never)
  for await (const _ of $.turn.step({ turnId: 's1', index: 0, model: runsOn, effort: effort as never, messageCount: 1, agentId: 'a1' } as never)) { /* drain */ }
}

describe('a built-in subagent', () => {
  test('on another model is set by its brief, whatever effort that model starts at', async ($, on) => {
    const seen = await session($, on)
    await subagent($, 'claude-fable-5-1', 'claude-fable-5-1', 'medium')
    expect(seen.calls).toBe(1)
    expect(seen.sent).toEqual(['high'])
    expect(seen.spawned).toEqual(['investigate · effort high'])
  })

  test('on the session\'s model, under another spelling, keeps an effort it did not inherit', async ($, on) => {
    const seen = await session($, on)
    await subagent($, undefined, 'claude-opus-5-5', 'medium')
    expect(seen.sent).toEqual(['medium'])
  })

  test('on the session\'s model, at the session\'s effort, is set by its brief', async ($, on) => {
    const seen = await session($, on)
    await subagent($, undefined, 'claude-opus-5-5', 'xhigh')
    expect(seen.sent).toEqual(['high'])
  })

  test('on another model keeps a numeric effort', async ($, on) => {
    const seen = await session($, on)
    await subagent($, 'claude-fable-5-1', 'claude-fable-5-1', 20000)
    expect(seen.sent).toEqual([20000])
  })

  test('with CLAUDE_CODE_SUBAGENT_EFFORT set is left at it, shown on its description, with no classifier call', async ($, on) => {
    const seen = await session($, on, { CLAUDE_CODE_SUBAGENT_EFFORT: 'low' })
    await subagent($, 'claude-fable-5-1', 'claude-fable-5-1', 'low')
    expect(seen.calls).toBe(0)
    expect(seen.sent).toEqual(['low'])
    expect(seen.spawned).toEqual(['investigate · effort low'])
  })

  test('with CLAUDE_CODE_DISABLE_ULTRATHINK set, its brief is classified knowing the keyword asks for nothing', async ($, on) => {
    const seen = await session($, on, { CLAUDE_CODE_DISABLE_ULTRATHINK: '1' })
    await subagent($, 'claude-fable-5-1', 'claude-fable-5-1', 'medium')
    expect(seen.prompts[0]).toContain('"ultrathink" keyword is turned off')
  })

  test('without it, its brief is classified as before', async ($, on) => {
    const seen = await session($, on)
    await subagent($, 'claude-fable-5-1', 'claude-fable-5-1', 'medium')
    expect(seen.prompts[0]).not.toContain('"ultrathink" keyword is turned off')
  })
})

// The spawn event does not say the model an agent's own definition picks: it is learnt from the type's runs.
describe('an agent type whose definition picks its model', () => {
  const HAIKU = 'claude-haiku-5-5'
  test('seen on a model the pilot leaves alone, is spawned next with no label and no classifier call, and still reported', async ($, on) => {
    const seen = await session($, on)
    await subagent($, undefined, HAIKU, 'medium')
    expect(seen.calls).toBe(1)
    await subagent($, undefined, HAIKU, 'medium')
    expect(seen.calls).toBe(1)
    expect(seen.spawned).toEqual(['investigate · effort high', 'investigate'])
    expect(seen.sent).toEqual(['medium', 'medium'])
    expect(seen.logs.at(-1)).toBe('general-purpose «investigate» — effort med (not managed on claude-haiku-5-5)')
  })

  test('seen on a managed model again, is steered from its next spawn', async ($, on) => {
    const seen = await session($, on)
    await subagent($, undefined, HAIKU, 'medium')
    await subagent($, undefined, 'claude-fable-5-1', 'medium')
    expect(seen.calls).toBe(1)
    await subagent($, undefined, 'claude-fable-5-1', 'medium')
    expect(seen.calls).toBe(2)
    expect(seen.spawned.at(-1)).toBe('investigate · effort high')
    expect(seen.sent).toEqual(['medium', 'medium', 'high'])
  })

  test('a call that names a model is steered by that model, and tells nothing of the type', async ($, on) => {
    const seen = await session($, on)
    await subagent($, undefined, HAIKU, 'medium')
    await subagent($, 'claude-fable-5-1', 'claude-fable-5-1', 'medium')
    expect(seen.calls).toBe(2)
    await subagent($, undefined, HAIKU, 'medium')
    expect(seen.calls).toBe(2)
  })

  test('a run named onto an unmanaged model does not mark its type', async ($, on) => {
    const seen = await session($, on)
    await subagent($, HAIKU, HAIKU, 'medium')
    await subagent($, undefined, SESSION, 'xhigh')
    expect(seen.calls).toBe(2)
    expect(seen.sent).toEqual(['medium', 'high'])
  })

  test('a run that only inherits an unmanaged parent model does not mark its type', async ($, on) => {
    const seen = await session($, on)
    await subagent($, undefined, HAIKU, 'medium', HAIKU)
    await subagent($, undefined, SESSION, 'xhigh')
    expect(seen.spawned.at(-1)).toBe('investigate · effort high')
    expect(seen.sent).toEqual(['medium', 'high'])
  })

  test('another type is not touched', async ($, on) => {
    const seen = await session($, on)
    await subagent($, undefined, HAIKU, 'medium')
    await subagent($, undefined, SESSION, 'xhigh', SESSION, 'Explore')
    expect(seen.sent).toEqual(['medium', 'high'])
  })

  test('woken by a message, it is not classified again', async ($, on) => {
    const seen = await session($, on)
    await subagent($, undefined, HAIKU, 'medium')
    const prompt = 'Check the second page too.'
    await $.agent.spawn({ prompt, description: 'investigate', subagentType: 'general-purpose', parentModel: SESSION, provider: { plugin: 'engine', tier: 'core' }, tool_use_id: 'tu2', resume: { agentId: 'a1' } } as never)
    await $.turn.start({ text: prompt, turnId: 's2', agentId: 'a1' } as never)
    for await (const _ of $.turn.step({ turnId: 's2', index: 0, model: HAIKU, effort: 'medium', messageCount: 3, agentId: 'a1' } as never)) { /* drain */ }
    expect(seen.calls).toBe(1)
    expect(seen.sent).toEqual(['medium', 'medium'])
  })
})
