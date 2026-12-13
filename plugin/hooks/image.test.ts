import type { On } from 'claude-code'
import { describe, expect } from 'claude-code/testing'
import { test } from './testkit'
import type { Engine } from 'claude-code/testing'
import { BARE_LINE, LOOK_LINE } from './route'

// The terminal marks a pasted image in the prompt's text; an app or the SDK hands it beside the text, with no mark.

const reply = '{"phase":"analyze","hard":false,"continues":false,"asked":"none","build":"none","faulted":false,"why":"look into it"}'
const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const attachments = [{ type: 'image', mediaType: 'image/png', id: 'm1' }]

/** A session whose classifier prompts are kept, and the text each prompt goes on to the model with. */
async function session($: Engine, on: On) {
  const seen = { prompts: [] as string[], sent: [] as string[] }
  on('command.register', () => ({ value: { command: 'effort-pilot' } }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('clock.now', () => ({ value: 0 }))
  on('model.complete', (_$, e) => {
    seen.prompts.push(e.prompt)
    return { value: { isAnswered: true, text: reply, usage } }
  })
  on('prompt.submit', (_$, e) => {
    seen.sent.push(e.text)
    return { text: e.text }
  })
  on('session.start', () => ({ cwd: '/' }))
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  await $.session.start({ cwd: '/', surface: null, isInteractive: true })
  return seen
}

describe('an image handed beside the prompt\'s text', () => {
  test('alone, it is read as something to look into; the prompt itself goes on as it was', async ($, on) => {
    const seen = await session($, on)
    await $.prompt.submit({ text: '', attachments, origin: { kind: 'composer' } } as never)
    expect(seen.prompts[0]).toContain(BARE_LINE)
    expect(seen.prompts[0]).toContain('[Image #1]')
    expect(seen.sent).toEqual([''])
  })
  test('with a question, the question is read as one about an image', async ($, on) => {
    const seen = await session($, on)
    await $.prompt.submit({ text: 'why did this fail?', attachments, origin: { kind: 'composer' } } as never)
    expect(seen.prompts[0]).toContain(LOOK_LINE)
    expect(seen.sent).toEqual(['why did this fail?'])
  })
  test('sent while a turn runs, it is marked too', async ($, on) => {
    const seen = await session($, on)
    await $.prompt.submit({ text: 'Why is the export slow?', origin: { kind: 'composer' } } as never)
    await $.turn.start({ text: 'Why is the export slow?', turnId: 't1' })
    await $.prompt.submit({ text: 'and this one?', attachments, turnId: 't1', origin: { kind: 'composer' } } as never)
    expect(seen.prompts.at(-1)).toContain('[Image #1] and this one?')
  })
  test('a prompt with no image is read as typed', async ($, on) => {
    const seen = await session($, on)
    await $.prompt.submit({ text: 'why did this fail?', origin: { kind: 'composer' } } as never)
    expect(seen.prompts[0]).not.toContain('[Image #')
  })
})
