import type { On } from 'claude-code'
import { describe, expect } from 'claude-code/testing'
import { test } from './testkit'
import type { Engine } from 'claude-code/testing'

import type { Task } from '../types'

// An in-process /resume: the process goes on in another conversation, under another session id. The plugin's state is
// that conversation's, the module's variables are not: what was the conversation's own must not go over with it.

const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const SESSION = 'claude-opus-5-5'
type Fields = { phase: string; asked?: string; model?: string; buildModel?: string; testModel?: string; test?: string; continues?: boolean }
const reply = (f: Fields) => JSON.stringify({
  phase: f.phase, hard: false, continues: f.continues ?? false, asked: f.asked ?? 'none', build: 'none', model: f.model ?? 'none',
  buildModel: f.buildModel ?? 'none', testModel: f.testModel ?? 'none', test: f.test ?? 'none', faulted: false, why: 'test',
})
const STAGE = 'Write the parser, then test it on Haiku at low.'
const PLAN = 'Plan the export, then build it on Sonnet.'
const REPLIES: Record<string, string> = {
  'Add an export button': reply({ phase: 'implement' }),
  'Fix the typo in the README title': reply({ phase: 'trivial' }),
  'And a unit test for it': reply({ phase: 'implement', continues: true }),
  [STAGE]: reply({ phase: 'implement', testModel: 'haiku', test: 'low' }),
  'Go on with Fable': reply({ phase: 'implement', model: 'fable' }),
  'Go on with Sonnet at max': reply({ phase: 'implement', model: 'sonnet', asked: 'max' }),
  'Plan it at max': reply({ phase: 'plan', asked: 'max' }),
  [PLAN]: reply({ phase: 'plan', buildModel: 'sonnet' }),
}

/**
 * One process, its plugin state kept per conversation as Claude Code keeps it. resume and branch go through the engine's
 * own order: session.end (reason 'resume'), then classic.SessionStart naming the next conversation, both under the id
 * and state of the one left; then the next id, its state empty but for the work kept with it.
 */
async function host($: Engine, on: On, opts: { kept?: Record<string, Task>; model?: string } = {}) {
  const seen = { id: 'a', status: null as string | undefined | null, sent: [] as unknown[], context: [] as string[], prompts: [] as string[] }
  let state = new Map<string, { value: unknown; version: number }>()
  on('state.get', (_$, e) => ({ value: state.get(`${e.plugin}/${e.key}`) ?? { value: undefined, version: 0 } }) as never)
  on('state.set', (_$, e) => {
    const version = (state.get(`${e.plugin}/${e.key}`)?.version ?? 0) + 1
    state.set(`${e.plugin}/${e.key}`, { value: (e as { value: unknown }).value, version })
    return { value: { isSet: true, version } } as never
  })
  on('command.register', () => ({ value: { command: 'effort-pilot' } }))
  on('session.model', () => ({ value: opts.model ?? SESSION }))
  on('session.id', () => ({ value: seen.id }))
  on('session.messages', () => ({ value: [] }))
  on('session.start', () => ({ cwd: '/' }))
  on('session.end', (_$, e) => ({ sessionId: e.sessionId }))
  on('session.append', (_$, e, next) => next(e))
  on('clock.now', () => ({ value: 0 }))
  on('model.complete', (_$, e) => {
    seen.prompts.push(e.prompt)
    const message = e.prompt.slice(e.prompt.lastIndexOf('new message:'))
    const key = Object.keys(REPLIES).find(k => message.includes(k))
    if (message.includes('No answer')) return { value: { isAnswered: false, reason: 'aborted', usage } } as never
    return { value: { isAnswered: true, text: key === undefined ? REPLIES['Add an export button']! : REPLIES[key]!, usage } }
  })
  on('prompt.submit', (_$, e) => {
    seen.context.push(...(e.context ?? []))
    return { text: e.text }
  })
  on('env.get', () => ({ value: undefined }))
  on('turn.complete', () => ({ text: 'done' }))
  on('ui.status', (_$, e) => {
    seen.status = e.text
    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('command.run', () => ({ text: '' }))
  on('classic.SessionStart', () => ({}) as never)
  on('classic.UserPromptSubmit', () => ({}) as never)
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_$, e) {
    seen.sent.push(e.effort)
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], usage } as never
  })
  const bind = (id: string, task?: Task) => {
    seen.id = id
    state = new Map(task ? [['effort-pilot/task', { value: { shape: 'task-1', value: task }, version: 1 }]] : [])
  }
  const swap = async (id: string, source: 'resume' | 'fork', task?: Task) => {
    await $.session.end({ reason: 'resume', sessionId: seen.id, resume: { id: seen.id } } as never)
    await $.classic.SessionStart({ source, session_id: id } as never)
    bind(id, task)
  }
  let n = 0
  const run = (command: string, args: string) =>
    $.command.run({ command, args, origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 80 } })
  return {
    seen,
    resume: (id: string) => swap(id, 'resume', opts.kept?.[id]),
    branch: (id: string) => swap(id, 'fork', (state.get('effort-pilot/task')?.value as { value: Task } | undefined)?.value),
    clear: async (id: string) => {
      await $.session.end({ reason: 'clear', sessionId: seen.id, resume: { id: seen.id } } as never)
      bind(id)
      await $.classic.SessionStart({ source: 'clear', session_id: id } as never)
    },
    start: async (source: 'startup' | 'resume') => {
      await $.session.start({ cwd: '/', surface: null, isInteractive: true })
      await $.classic.SessionStart({ source, session_id: seen.id } as never)
    },
    effort: (level: string) => run('effort', level),
    pilot: (verb: string) => run('effort-pilot', verb),
    turn: async (text: string, permission: 'default' | 'plan' = 'default') => {
      const turnId = `t${++n}`
      seen.context = []
      await $.prompt.submit({ text, origin: { kind: 'composer' } } as never)
      await $.classic.UserPromptSubmit({ prompt: text, permission_mode: permission } as never)
      await $.turn.start({ text, turnId })
      for await (const _ of $.turn.step({ turnId, index: 0, model: opts.model ?? SESSION, effort: 'high', messageCount: n })) { /* drain */ }
      await $.turn.complete({ turnId, answer: 'done', durationMs: 5, isAborted: false, reason: 'answer' } as never)
    },
  }
}
const KEPT: Task = { phase: 'implement', hard: false, effort: 'xhigh', text: 'Write the slug helper at xhigh.', asked: 'xhigh' }

describe('an in-process /resume', () => {
  test('takes the effort of the conversation left off the status line', async ($, on) => {
    const { seen, start, turn, effort, resume } = await host($, on)
    await start('startup')
    await turn('Add an export button')
    await effort('max')
    expect(seen.status).toBe('effort: max · you asked')
    await resume('b')
    expect(seen.status).toBe(undefined)
  })

  test('does not apply an effort set by hand in the conversation left to the first message of the next', async ($, on) => {
    const { seen, start, turn, effort, resume } = await host($, on)
    await start('startup')
    await turn('Add an export button')
    await effort('max')
    await resume('b')
    await turn('Fix the typo in the README title')
    expect(seen.sent).toEqual(['medium', 'low'])
    expect(seen.status).toBe('effort: low trivial')
  })

  test('drops an effort set by hand that a /clear kept', async ($, on) => {
    const { seen, start, effort, clear, resume, turn } = await host($, on)
    await start('startup')
    await effort('max')
    await clear('a2')
    await resume('b')
    await turn('Fix the typo in the README title')
    expect(seen.sent).toEqual(['low'])
  })

  test('brings the resumed conversation\'s own work back, with no call to guess it', async ($, on) => {
    const { seen, start, effort, resume, turn } = await host($, on, { kept: { b: KEPT } })
    await start('startup')
    await turn('Add an export button')
    await effort('max')
    await resume('b')
    const calls = seen.prompts.length
    await turn('And a unit test for it')
    expect(seen.sent).toEqual(['medium', 'xhigh'])
    expect(seen.prompts).toHaveLength(calls + 1)
    expect(seen.prompts.at(-1)).toContain(KEPT.text)
  })

  test('an effort set by hand after it goes on the next message', async ($, on) => {
    const { seen, start, effort, resume, turn } = await host($, on)
    await start('startup')
    await turn('Add an export button')
    await resume('b')
    await effort('max')
    await turn('Fix the typo in the README title')
    expect(seen.sent).toEqual(['medium', 'max'])
  })

  test('tells the next conversation\'s model why no model is switched', async ($, on) => {
    const { seen, start, turn, resume } = await host($, on, { model: 'claude-sonnet-5' })
    await start('startup')
    await turn('Add an export button')
    expect(seen.context).toHaveLength(1)
    await turn('Add an export button')
    expect(seen.context).toHaveLength(0)
    await resume('b')
    await turn('Add an export button')
    expect(seen.context).toHaveLength(1)
    expect(seen.context[0]).toContain('does not steer claude-sonnet-5')
  })

  test('tells the next conversation\'s model which model its plan will be built on', async ($, on) => {
    const { seen, start, turn, resume } = await host($, on)
    await start('startup')
    await turn(PLAN)
    expect(seen.context.join()).toContain('carried out on sonnet')
    await resume('b')
    await turn(PLAN)
    expect(seen.context.join()).toContain('carried out on sonnet')
  })

  test('tells the next conversation\'s model of its test stage in full, though the one left held the same', async ($, on) => {
    const { seen, start, turn, resume } = await host($, on)
    await start('startup')
    await turn(STAGE)
    expect(seen.context.join()).toContain('it read a test stage')
    await resume('b')
    await turn(STAGE)
    expect(seen.context.join()).toContain('it read a test stage')
  })
})

describe('what is no resume of another conversation', () => {
  test('a /branch keeps the status line, the effort set by hand and what the model was told', async ($, on) => {
    const { seen, start, turn, effort, branch } = await host($, on)
    await start('startup')
    await turn(STAGE)
    await effort('max')
    await branch('copy')
    expect(seen.status).toContain('effort: max · you asked')
    await turn('And a unit test for it')
    expect(seen.sent.at(-1)).toBe('max')
    expect(seen.context.join()).toContain('Reminder from the Effort Pilot plugin')
  })

  test('a process that begins with --resume shows and drops nothing', async ($, on) => {
    const { seen, start } = await host($, on)
    await start('resume')
    expect(seen.status).toBe(null)
  })

  test('a /resume that does not come to another conversation drops nothing', async ($, on) => {
    const { seen, start, effort, resume, turn } = await host($, on)
    await start('startup')
    await turn('Add an export button')
    await effort('max')
    await resume('a')
    await turn('Fix the typo in the README title')
    expect(seen.sent.at(-1)).toBe('max')
  })
})

describe('after /clear', () => {
  test('an effort set by hand still goes on the first message', async ($, on) => {
    const { seen, start, effort, clear, turn } = await host($, on)
    await start('startup')
    await effort('max')
    await clear('b')
    await turn('Fix the typo in the README title')
    expect(seen.sent).toEqual(['max'])
  })

  test('the next conversation\'s model is told which model its plan will be built on', async ($, on) => {
    const { seen, start, turn, clear } = await host($, on)
    await start('startup')
    await turn(PLAN)
    await clear('b')
    await turn(PLAN)
    expect(seen.context.join()).toContain('carried out on sonnet')
  })

  test('the next conversation\'s model is told of its test stage in full', async ($, on) => {
    const { seen, start, turn, clear } = await host($, on)
    await start('startup')
    await turn(STAGE)
    await clear('b')
    await turn(STAGE)
    expect(seen.context.join()).toContain('it read a test stage')
  })
})

describe('the status line after /clear, before the first message', () => {
  test('shows no effort of the conversation that ended', async ($, on) => {
    const { seen, start, turn, clear } = await host($, on)
    await start('startup')
    await turn('Add an export button')
    expect(seen.status).toBe('effort: med implement')
    await clear('b')
    expect(seen.status).toBe(undefined)
    await turn('Fix the typo in the README title')
    expect(seen.status).toBe('effort: low trivial')
  })

  test('keeps an effort set by hand, which the first message goes at', async ($, on) => {
    const { seen, start, turn, effort, clear } = await host($, on)
    await start('startup')
    await turn('Add an export button')
    await effort('max')
    await clear('b')
    expect(seen.status).toBe('effort: max · you asked')
    await turn('Fix the typo in the README title')
    expect(seen.sent.at(-1)).toBe('max')
  })

  test('names no effort once the one set by hand is dropped, and the one set after it', async ($, on) => {
    const { seen, start, turn, effort, clear } = await host($, on)
    await start('startup')
    await turn('Add an export button')
    await effort('max')
    await clear('b')
    await effort('auto')
    expect(seen.status).toBe(undefined)
    await effort('xhigh')
    expect(seen.status).toBe('effort: xhigh · you asked')
  })

  test('says shadow mode, with no effort of the work that ended, until it is left', async ($, on) => {
    const { seen, start, turn, pilot, clear } = await host($, on)
    await start('startup')
    await turn('Add an export button')
    await pilot('shadow')
    await clear('b')
    expect(seen.status).toBe('effort (shadow)')
    await pilot('on')
    expect(seen.status).toBe(undefined)
  })

  test('stays empty with the pilot off', async ($, on) => {
    const { seen, start, turn, pilot, clear } = await host($, on)
    await start('startup')
    await turn('Add an export button')
    await pilot('off')
    await clear('b')
    expect(seen.status).toBe(undefined)
  })

  test('names the model the person asked for, with no effort of the work that ended', async ($, on) => {
    const { seen, start, turn, clear } = await host($, on)
    await start('startup')
    await turn('Go on with Fable')
    expect(seen.status).toBe('effort: med implement · fable')
    await clear('b')
    expect(seen.status).toBe('on fable, as you asked')
  })

  test('names the effort held on an asked model the pilot does not steer', async ($, on) => {
    const { seen, start, turn, clear } = await host($, on)
    await start('startup')
    await turn('Go on with Sonnet at max')
    await clear('b')
    expect(seen.status).toBe('effort: max · you asked · sonnet')
  })

  test('still says why the pilot stands aside', async ($, on) => {
    const { seen, start, turn, clear } = await host($, on, { model: 'claude-opus-4-6' })
    await start('startup')
    await turn('Add an export button')
    const said = seen.status
    expect(said).toContain('effort: your own')
    await clear('b')
    expect(seen.status).toBe(said)
  })

  test('keeps plan mode\'s effort: a /clear does not leave plan mode', async ($, on) => {
    const { seen, start, turn, clear } = await host($, on)
    await start('startup')
    await turn('Plan a CSV export.', 'plan')
    await clear('b')
    expect(seen.status).toBe('effort: high plan')
  })

  test('drops an effort named for the planning that ended', async ($, on) => {
    const { seen, start, turn, clear } = await host($, on)
    await start('startup')
    await turn('Plan it at max', 'plan')
    expect(seen.status).toBe('effort: max · you asked')
    await clear('b')
    expect(seen.status).toBe(undefined)
  })

  test('the classifier giving no answer to the first message is what it then says', async ($, on) => {
    const { seen, start, turn, clear } = await host($, on)
    await start('startup')
    await turn('Add an export button')
    await clear('b')
    await turn('No answer, please')
    expect(seen.status).toBe('effort: your own · the classifier gave no answer')
  })
})
