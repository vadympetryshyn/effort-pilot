import { describe, expect } from 'claude-code/testing'
import { test } from './testkit'

import type { Route, Spend, Task, TurnRecord } from '../types'
import { afterPlan, agreed, atLeast, BARE_LINE, BRIEF_END_LINE, briefPrompt, PLAN_BUILD_LINE, cacheRewritten, carry, configFrom, DEFAULTS, effortFor, FEW_LINE, flagOn, forAgent, forNotice, LOOK_LINE, managed, messageText, midTurn, NO_ULTRATHINK_LINE, noticeOf, parse, parseRecords, perMessage, prompt, report, reportData, sameModel, seedPrompt, SESSION_LINE, short, SYSTEM, wholeRequest, withImage } from './route'
import type { Step } from './route'

const route = (phase: Route['phase'], effort: Route['effort'], extra: Partial<Route> = {}): Route => ({ phase, hard: false, effort, why: 'w', ...extra })
const task = (phase: Task['phase'], effort: Task['effort']): Task => ({ phase, hard: false, effort, text: 'the work' })

describe('effortFor', () => {
  test('plan high, analyze high, build medium or high when hard, talk low', () => {
    expect(effortFor('plan', false)).toBe('high')
    expect(effortFor('analyze', false)).toBe('high')
    expect(effortFor('implement', false)).toBe('medium')
    expect(effortFor('fix', true)).toBe('high')
    expect(effortFor('chat', false)).toBe('low')
    expect(effortFor('trivial', false, true)).toBe('high')
  })
})

describe('the build of an approved plan', () => {
  const build: Task = { phase: 'implement', hard: false, effort: 'medium', text: 'Plan: add the export.', fromPlan: true }
  test('an order that cannot be taken back (read as hard) goes at the hard-build effort for its turn; the build stays', () => {
    const r = carry(build, route('implement', 'high', { hard: true, continues: true }), 'Commit it all and deploy to production.')
    expect(r.route.effort).toBe('high')
    expect(r.task).toEqual(build)
  })
  test('a step added to it keeps the build effort', () => {
    const r = carry(build, route('implement', 'medium', { continues: true }), 'Also add a header row.')
    expect(r.route.effort).toBe('medium')
    expect(r.task).toEqual(build)
  })
  test('a hard-build effort set to the build effort or lower changes nothing', () => {
    const r = carry(build, route('implement', 'medium', { hard: true, continues: true }), 'Push it.', { ...DEFAULTS, hardBuild: 'medium' })
    expect(r.route.kept).toBe(true)
    expect(r.route.effort).toBe('medium')
  })
  test('only its prompts carry the plan-build line, and a notification\'s never', () => {
    expect(prompt('Push it.', build, null, '')).toContain(PLAN_BUILD_LINE)
    expect(prompt('Push it.', { ...build, fromPlan: undefined }, null, '')).not.toContain(PLAN_BUILD_LINE)
    expect(prompt('Push it.', null, null, '')).not.toContain(PLAN_BUILD_LINE)
    expect(prompt('Background task finished.', build, null, '', true)).not.toContain(PLAN_BUILD_LINE)
  })
  test('an analysis turn during the build drops the line, so a hard fix after it is read as hard again', () => {
    const analysis = carry(build, route('analyze', 'high', { continues: true }), 'Think carefully whether the retry loop can double-charge.').task
    expect(analysis.phase).toBe('analyze')
    expect(prompt('OK, do it: move the validation into its own module and handle partial failures.', analysis, null, '')).not.toContain(PLAN_BUILD_LINE)
    const fix = carry(analysis, route('implement', 'high', { hard: true, continues: true }), 'OK, do it.')
    expect(fix.route.effort).toBe('high')
  })
})

describe('carry', () => {
  test('a follow-up keeps the work\'s effort', () => {
    const r = carry(task('plan', 'xhigh'), route('trivial', 'low', { continues: true }), 'continue')
    expect(r.route.effort).toBe('xhigh')
    expect(r.route.kept).toBe(true)
    expect(carry(task('analyze', 'high'), route('analyze', 'high', { continues: true }), 'but would the same happen with two workers?').route.effort).toBe('high')
  })
  test('a question about a build keeps the build\'s effort; the build stays the work', () => {
    const r = carry(task('implement', 'high'), route('chat', 'low', { continues: true }), 'is coral the orange one?')
    expect(r.route.effort).toBe('high')
    expect(r.route.kept).toBe(true)
    expect(r.task.phase).toBe('implement')
  })
  test('an aside during a build (a remark, a side question) keeps the build\'s effort; the build stays the work', () => {
    for (const continues of [true, false]) {
      const r = carry(task('implement', 'medium'), route('chat', 'low', { continues }), 'by the way, we never said: the project uses our usual stack')
      expect(r.route).toEqual(expect.objectContaining({ phase: 'chat', effort: 'medium', kept: true }))
      expect(r.task).toEqual(expect.objectContaining({ phase: 'implement', effort: 'medium', text: 'the work' }))
    }
    expect(carry(task('fix', 'high'), route('chat', 'low', { continues: false }), 'what is a mutex, by the way?').route.effort).toBe('high')
  })
  test('the build of a plan keeps its effort on a continuing step; only an order that cannot be taken back rises, for its turn; a build without a plan rises to a hard step', () => {
    const built = afterPlan('Move the account services into their own project.')
    // Inside a plan's build, hard marks only an order that cannot be taken back (PLAN_BUILD_LINE).
    const step = route('implement', 'medium', { continues: true })
    const r = carry(built.task, step, 'by the way, the project uses our standard stack')
    expect(r.route).toEqual(expect.objectContaining({ phase: 'implement', effort: 'medium', hard: false, kept: true }))
    expect(r.task).toEqual(expect.objectContaining({ effort: 'medium', fromPlan: true }))
    const order = route('implement', 'high', { hard: true, continues: true })
    expect(carry(r.task, order, 'push it and deploy').route.effort).toBe('high')
    expect(carry(r.task, order, 'push it and deploy').task).toEqual(r.task)
    const fromChat = carry(task('plan', 'high'), route('implement', 'medium', { continues: true }), 'looks good, build it')
    expect(carry(fromChat.task, step, 'and put it behind a flag').route.effort).toBe('medium')
    expect(carry(fromChat.task, order, 'merge it into main').route.effort).toBe('high')
    const hard = route('implement', 'high', { hard: true, continues: true })
    expect(carry(task('implement', 'medium'), hard, 'and put it behind a flag').route.effort).toBe('high')
    expect(carry(built.task, route('implement', 'high', { hard: true, continues: false }), 'Deploy the billing service.').task.fromPlan).toBe(undefined)
  })
  test('during a build, a new tiny task of its own still takes its own effort, and the build stays the work', () => {
    const r = carry(task('implement', 'medium'), route('trivial', 'low', { continues: false }), 'rename the README title to Changelog')
    expect(r.route.effort).toBe('low')
    expect(r.route.kept).toBe(undefined)
    expect(r.task.phase).toBe('implement')
  })
  test('during a build, a new task of another phase takes its own effort and becomes the work', () => {
    const r = carry(task('implement', 'medium'), route('analyze', 'high', { continues: false }), 'why is the nightly job slow?')
    expect(r.route.effort).toBe('high')
    expect(r.task.phase).toBe('analyze')
  })
  test('an approved plan, then a remark read as chat, keeps the build effort; a new tiny task after it may go low', () => {
    const built = afterPlan('Move the account services into their own project.')
    expect(built.route.effort).toBe('medium')
    const remark = carry(built.task, route('chat', 'low', { continues: true }), 'by the way, we did not discuss it: the project uses our standard stack')
    expect(remark.route.effort).toBe('medium')
    const aside = carry(remark.task, route('chat', 'low', { continues: false }), 'and which port does the old service run on?')
    expect(aside.route.effort).toBe('medium')
    const tiny = carry(aside.task, route('trivial', 'low', { continues: false }), 'fix the typo in the README title')
    expect(tiny.route.effort).toBe('low')
    expect(tiny.task.phase).toBe('implement')
  })
  test('a word to go on during a build keeps the build\'s effort', () => {
    for (const text of ['done', 'ok', 'continue']) {
      const r = carry(task('implement', 'medium'), route('trivial', 'low', { continues: true }), text)
      expect(r.route.effort).toBe('medium')
      expect(r.route.phase).toBe('implement')
      expect(r.route.kept).toBe(true)
      expect(r.task.phase).toBe('implement')
    }
    expect(carry(task('fix', 'high'), route('trivial', 'low', { continues: true }), 'go on').route.effort).toBe('high')
  })
  test('a question about a build keeps the default build effort', () => {
    const r = carry(task('implement', 'medium'), route('chat', 'low', { continues: true }), 'which file holds the button?')
    expect(r.route.effort).toBe('medium')
    expect(r.task.phase).toBe('implement')
    expect(r.task.effort).toBe('medium')
  })
  test('a question about an analysis takes its own effort; the analysis stays the work', () => {
    const r = carry(task('analyze', 'high'), route('chat', 'low', { continues: true }), 'so in plain words, what was the cause?')
    expect(r.route.effort).toBe('low')
    expect(r.route.kept).toBe(undefined)
    expect(r.task.phase).toBe('analyze')
  })
  test('a question about a plan takes its own effort; the plan stays the work', () => {
    const r = carry(task('plan', 'xhigh'), route('chat', 'low', { continues: true }), 'why so?')
    expect(r.route.effort).toBe('low')
    expect(r.task.phase).toBe('plan')
    expect(r.task.effort).toBe('xhigh')
  })
  test('a question that says the analysis fell short keeps its effort', () => {
    const r = carry(task('analyze', 'high'), route('chat', 'low', { continues: true, faulted: true }), 'that is not the cause, is it?')
    expect(r.route.effort).toBe('high')
    expect(r.route.kept).toBe(true)
  })
  test('pushback on a build read as chat keeps the build\'s effort', () => {
    const r = carry(task('implement', 'medium'), route('chat', 'low', { continues: true, faulted: true }), 'I did not ask you to change the header')
    expect(r.route.effort).toBe('medium')
    expect(r.route.phase).toBe('implement')
    expect(r.route.kept).toBe(true)
    expect(r.task.phase).toBe('implement')
    expect(r.task.effort).toBe('medium')
  })
  test('pushback on a fix read as chat keeps the fix\'s effort', () => {
    const r = carry(task('fix', 'high'), route('chat', 'low', { continues: true, faulted: true }), 'what did you do? two of the tests now fail')
    expect(r.route.effort).toBe('high')
    expect(r.route.kept).toBe(true)
    expect(r.task.phase).toBe('fix')
  })
  test('a question about a build that does not say it fell short keeps the build\'s effort too', () => {
    const r = carry(task('implement', 'medium'), route('chat', 'low', { continues: true, faulted: false }), 'why did you put it in a new file?')
    expect(r.route.effort).toBe('medium')
    expect(r.route.kept).toBe(true)
    expect(r.task.phase).toBe('implement')
  })
  test('restating the last answer (translate, shorten) takes its own light effort', () => {
    const pick = parse('{"phase":"chat","hard":false,"continues":true,"restate":true,"why":"translate"}')!
    expect(pick.continues).toBe(false)
    expect(carry(task('analyze', 'high'), pick, 'translate it').route.effort).toBe('low')
  })
  test('restating it keeps an effort the person asked for that work, and the work stays under way', () => {
    const work = { ...task('trivial', 'high'), asked: 'high' as const }
    for (const phase of ['trivial', 'fix']) {
      const pick = parse(`{"phase":"${phase}","hard":false,"continues":true,"restate":true,"why":"shorten"}`)!
      const r = carry(work, pick, 'shorten it to one sentence')
      expect(r.route.effort).toBe('high')
      expect(r.task).toEqual(work)
    }
    const other = parse('{"phase":"trivial","hard":false,"continues":false,"restate":false,"why":"a typo"}')!
    expect(carry(work, other, 'fix the typo in the title').route.effort).toBe('low')
  })
  test('moving from planning to building takes the build\'s effort', () => {
    expect(carry(task('plan', 'xhigh'), route('implement', 'medium', { continues: true }), 'go').route.effort).toBe('medium')
    expect(carry(task('plan', 'xhigh'), route('implement', 'high', { hard: true, continues: true }), 'go').route.effort).toBe('medium')
    expect(carry(task('analyze', 'high'), route('fix', 'high', { hard: true, continues: true }), 'fix it').route.effort).toBe('high')
  })
  test('pushback on a plan read as a hard fix keeps the plan and its effort', () => {
    const r = carry(task('plan', 'high'), route('fix', 'high', { hard: true, continues: true, faulted: true }), 'you misread it: I want it built into the existing jobs, not a one-off')
    expect(r.route.effort).toBe('high')
    expect(r.route.phase).toBe('plan')
    expect(r.route.kept).toBe(true)
    expect(r.task.phase).toBe('plan')
    expect(r.task.text).toBe('the work')
    expect(carry(r.task, route('trivial', 'low', { continues: true }), 'go on').route.effort).toBe('high')
  })
  test('a build after a plan that does not say the plan fell short still takes the build effort', () => {
    const r = carry(task('plan', 'high'), route('implement', 'medium', { continues: true }), 'looks good, build it')
    expect(r.route.effort).toBe('medium')
    expect(r.task.phase).toBe('implement')
  })
  test('a faulted fix under an analysis goes at the build effort and starts the fix', () => {
    const r = carry(task('analyze', 'high'), route('fix', 'medium', { continues: true, faulted: true }), 'fix this in the readme and write: the new wording')
    expect(r.route.effort).toBe('medium')
    expect(r.route.phase).toBe('fix')
    expect(r.task.phase).toBe('fix')
    expect(r.task.effort).toBe('medium')
  })
  test('pushback on a plan that names an effort goes at that effort', () => {
    const r = carry(task('plan', 'high'), route('fix', 'low', { continues: true, faulted: true, asked: 'low' }), 'wrong approach, redo it on low')
    expect(r.route.effort).toBe('low')
  })
  test('pushback on a plan whose pick is above the plan\'s effort goes at the pick\'s effort', () => {
    const c = configFrom({ hardBuildEffort: 'xhigh' })
    const r = carry(task('plan', 'high'), route('fix', 'xhigh', { hard: true, continues: true, faulted: true }), 'this plan misses the hard part entirely', c)
    expect(r.route.effort).toBe('xhigh')
    expect(r.task.phase).toBe('plan')
    expect(r.task.effort).toBe('xhigh')
  })
  test('a side question gets its own effort and keeps the work under way', () => {
    const r = carry(task('analyze', 'high'), route('chat', 'low', { continues: false }), 'what is a mutex?')
    expect(r.route.effort).toBe('low')
    expect(r.task.phase).toBe('analyze')
  })
})

describe('a message that says the work fell short, read as talk', () => {
  const faulted = (phase: 'chat' | 'trivial' = 'chat', extra: Partial<Route> = {}) => route(phase, 'low', { faulted: true, ...extra })
  test('with no work under way, it is a fix at the hard-build effort', () => {
    const r = carry(null, faulted(), 'what is this? it posts the same text five times')
    expect(r.route).toEqual(expect.objectContaining({ phase: 'fix', hard: true, effort: 'high' }))
    expect(r.route.why).toContain('it fell short')
    expect(r.task).toEqual(expect.objectContaining({ phase: 'fix', hard: true, effort: 'high' }))
    expect(carry(null, faulted('trivial'), 'still broken').route.effort).toBe('high')
  })
  test('after a side question or a closing word, the same', () => {
    for (const continues of [false, true]) {
      const r = carry(task('chat', 'low'), faulted('chat', { continues }), 'why did it buy from the wrong country again?')
      expect(r.route).toEqual(expect.objectContaining({ phase: 'fix', hard: true, effort: 'high' }))
      expect(r.task.phase).toBe('fix')
    }
    expect(carry(task('trivial', 'low'), faulted(), 'did you even test it?').route.effort).toBe('high')
  })
  test('the hard-build effort is the one the settings name', () => {
    expect(carry(null, faulted(), 'did you even test it?', configFrom({ hardBuildEffort: 'xhigh' })).route.effort).toBe('xhigh')
  })
  test('under a build, it keeps the build\'s effort', () => {
    const r = carry(task('implement', 'medium'), faulted('chat', { continues: true }), 'I did not ask you to change the header')
    expect(r.route).toEqual(expect.objectContaining({ phase: 'implement', effort: 'medium', kept: true }))
    expect(r.task.phase).toBe('implement')
  })
  test('under an analysis or a plan, it keeps that work\'s effort', () => {
    for (const phase of ['analyze', 'plan'] as const) {
      const r = carry(task(phase, 'high'), faulted('chat', { continues: true }), 'that is not it, is it?')
      expect(r.route).toEqual(expect.objectContaining({ phase, effort: 'high', kept: true }))
      expect(r.task.phase).toBe(phase)
    }
  })
  test('a question that does not say so stays at the talk effort', () => {
    const r = carry(null, route('chat', 'low'), 'what does this function do?')
    expect(r.route).toEqual(expect.objectContaining({ phase: 'chat', effort: 'low' }))
    expect(r.task.phase).toBe('chat')
  })
  test('an effort the person names stands', () => {
    expect(carry(null, faulted('chat', { asked: 'max', effort: 'max' }), 'this is wrong, look again at max').route).toEqual(expect.objectContaining({ phase: 'chat', effort: 'max' }))
  })
})

describe('an effort the person asks for', () => {
  test('it stands over the rule', () => {
    const pick = parse('{"phase":"implement","hard":false,"continues":false,"asked":"high","build":"none","why":"add a button"}')!
    expect(pick.effort).toBe('high')
    expect(pick.asked).toBe('high')
    expect(pick.build).toBe(undefined)
  })
  test('none, or a word that is not a level, asks for nothing', () => {
    const pick = parse('{"phase":"chat","hard":false,"continues":false,"asked":"hard","why":"q"}')!
    expect(pick.effort).toBe('low')
    expect(pick.asked).toBe(undefined)
  })
  test('the follow-ups of that work keep it', () => {
    const asked = carry(null, route('implement', 'xhigh', { asked: 'xhigh' }), 'do it on xhigh')
    expect(asked.task.asked).toBe('xhigh')
    expect(carry(asked.task, route('chat', 'low', { continues: true }), 'why so?').route.effort).toBe('xhigh')
  })
  test('a new task ends it', () => {
    const asked = carry(null, route('implement', 'xhigh', { asked: 'xhigh' }), 'do it on xhigh').task
    expect(carry(asked, route('implement', 'medium', { continues: false }), 'Add a print button to the reports page.').route.effort).toBe('medium')
    expect(carry(asked, route('trivial', 'low', { continues: false }), 'fix the typo in the README title').route.effort).toBe('low')
  })
  test('the effort asked for the build carries out the plan', () => {
    const planning: Task = { ...task('plan', 'xhigh'), build: 'high' }
    expect(afterPlan('p', planning).route.effort).toBe('high')
    expect(carry(planning, route('implement', 'medium', { continues: true }), 'go').route.effort).toBe('high')
  })
  test('taking it back hands the effort to the rule again', () => {
    const asked = carry(null, route('implement', 'xhigh', { asked: 'xhigh' }), 'do it on xhigh').task
    const back = parse('{"phase":"implement","hard":false,"continues":true,"asked":"auto","why":"back to auto"}')!
    expect(back.release).toBe(true)
    expect(carry(asked, back, 'back to auto').route.effort).toBe('medium')
    expect(midTurn(asked, route('implement', 'xhigh'), back, 'back to auto')?.route?.effort).toBe('medium')
  })
  test('typed while the agent works, it takes effect at once, up or down', () => {
    const r = midTurn(task('implement', 'high'), route('implement', 'high'), route('implement', 'medium', { continues: true, asked: 'medium' }), 'medium is enough')
    expect(r?.route?.effort).toBe('medium')
    expect(r?.task.asked).toBe('medium')
  })
})

describe('a message typed while the agent works', () => {
  test('a question or correction about the work changes nothing', () => {
    expect(midTurn(task('implement', 'medium'), route('implement', 'medium'), route('analyze', 'high', { continues: true }), 'why this way?')).toBe(null)
  })
  test('a side remark or thanks changes nothing', () => {
    expect(midTurn(task('implement', 'medium'), route('implement', 'medium'), route('chat', 'low', { continues: false }), 'thanks')).toBe(null)
  })
  test('a new, harder task raises the turn and becomes the work', () => {
    const r = midTurn(task('chat', 'low'), route('chat', 'low'), route('analyze', 'high', { continues: false }), 'now find why login fails')
    expect(r?.route?.effort).toBe('high')
    expect(r?.task.phase).toBe('analyze')
  })
  test('a new, lighter task is done beside the heavier work, which stays the work under way', () => {
    const light = route('implement', 'medium', { continues: false })
    expect(midTurn(task('analyze', 'high'), route('analyze', 'high'), light, 'and raise the limits')).toBe(null)
    expect(midTurn({ ...task('implement', 'high'), hard: true }, route('implement', 'high'), light, 'and write a post about it')).toBe(null)
  })
  test('during a plan a new, lighter task becomes the work but never lowers the turn', () => {
    const r = midTurn(task('plan', 'xhigh'), route('plan', 'xhigh'), route('implement', 'medium', { continues: false }), 'also add a button')
    expect(r?.route).toBe(null)
    expect(r?.task.phase).toBe('implement')
  })
  test('a new task as heavy as the work takes its place, and the turn stays as it is', () => {
    const r = midTurn(task('implement', 'medium'), route('implement', 'medium'), route('fix', 'medium', { continues: false }), 'also fix the footer')
    expect(r?.route).toBe(null)
    expect(r?.task.phase).toBe('fix')
  })
  test('a lighter task that names its own level takes its place', () => {
    const r = midTurn(task('analyze', 'high'), route('analyze', 'high'), route('implement', 'low', { continues: false, asked: 'low' }), 'also add a button, on low')
    expect(r?.route).toBe(null)
    expect(r?.task).toEqual(expect.objectContaining({ phase: 'implement', effort: 'low' }))
  })
  test('during a side question a new task raises the turn, though it is lighter than the work before it', () => {
    const r = midTurn(task('analyze', 'high'), route('chat', 'low'), route('implement', 'medium', { continues: false }), 'now add a button')
    expect(r?.route?.effort).toBe('medium')
    expect(r?.task.phase).toBe('implement')
  })
})

describe('subagents, notifications, an approved plan', () => {
  test('a subagent thinks at least at medium', () => {
    expect(forAgent(route('trivial', 'low')).effort).toBe('medium')
    expect(forAgent(route('analyze', 'high')).effort).toBe('high')
  })
  const quiet = { finished: true, failed: false, command: false }
  test('a notification with no work known goes at its own pick; with no pick, at the work under way', () => {
    expect(forNotice(route('chat', 'low'), null)?.effort).toBe('low')
    expect(forNotice(null, null)).toBe(null)
    expect(forNotice(null, task('implement', 'high'))?.effort).toBe('high')
  })
  test('an agent\'s result to relay or hand on takes its own pick, at least medium and never above the work', () => {
    const relay = forNotice(route('chat', 'low'), task('implement', 'high'), quiet)
    expect(relay?.effort).toBe('medium')
    expect(relay?.kept).toBe(undefined)
    expect(forNotice(route('implement', 'medium'), task('fix', 'high'), quiet)?.effort).toBe('medium')
    expect(forNotice(route('chat', 'low'), task('chat', 'low'), quiet)?.effort).toBe('low')
  })
  test('a notification the agent must think through keeps the work\'s effort', () => {
    expect(forNotice(route('analyze', 'high'), task('plan', 'xhigh'), quiet)?.effort).toBe('xhigh')
    expect(forNotice(route('plan', 'xhigh'), task('implement', 'medium'), quiet)?.effort).toBe('medium')
    const hard = forNotice(route('fix', 'high', { hard: true }), task('implement', 'high'), quiet)
    expect(hard?.effort).toBe('high')
    expect(hard?.kept).toBe(true)
  })
  test('a finished task\'s result during a plan or an analysis goes at least at high; an event with no status does not', () => {
    expect(forNotice(route('chat', 'low'), task('analyze', 'high'), quiet)?.effort).toBe('high')
    expect(forNotice(route('chat', 'low'), task('plan', 'xhigh'), quiet)?.effort).toBe('high')
    expect(forNotice(route('chat', 'low'), task('analyze', 'high'), { ...quiet, finished: false })?.effort).toBe('medium')
  })
  test('a hard build step in a plain build goes at its own effort, above the work\'s', () => {
    const raised = forNotice(route('fix', 'high', { hard: true }), task('implement', 'medium'), quiet)
    expect(raised?.effort).toBe('high')
    expect(raised?.phase).toBe('fix')
    expect(forNotice(route('fix', 'high', { hard: true }), task('implement', 'medium'), { finished: true, failed: true, command: false })?.effort).toBe('high')
    expect(forNotice(route('analyze', 'high'), task('implement', 'medium'), quiet)?.effort).toBe('medium')
  })
  test('an agent\'s result in a hard build keeps the work\'s effort', () => {
    const hardWork: Task = { ...task('implement', 'high'), hard: true }
    expect(forNotice(route('chat', 'low'), hardWork, quiet)?.effort).toBe('high')
    expect(forNotice(route('chat', 'low'), hardWork, quiet)?.kept).toBe(true)
  })
  test('a failed task or a finished background command keeps the work\'s effort, whatever the pick', () => {
    expect(forNotice(route('chat', 'low'), task('analyze', 'high'), { finished: true, failed: true, command: false })?.effort).toBe('high')
    expect(forNotice(route('chat', 'low'), task('implement', 'high'), { finished: true, failed: false, command: true })?.effort).toBe('high')
  })
  test('a notification\'s envelope tells a failed task and a background command', () => {
    const shell = (status: string) => `<task-notification> <task-id>b1</task-id> <status>${status}</status> <summary>Background command "Run the tests" ${status}</summary> </task-notification>`
    expect(noticeOf(shell('completed'))).toEqual({ finished: true, failed: false, command: true })
    expect(noticeOf(shell('failed'))).toEqual({ finished: true, failed: true, command: true })
    const agent = '<task-notification> <task-id>a1</task-id> <status>completed</status> <summary>Agent "Add the export button" finished</summary> <result>Done: the build fails on CI.</result> </task-notification>'
    expect(noticeOf(agent)).toEqual({ finished: true, failed: false, command: false })
    expect(noticeOf('Another Claude session sent a message: the deploy is done.')).toEqual({ finished: false, failed: false, command: false })
    const quoting = '<task-notification> <status>completed</status> <summary>Agent "Read the logs" finished</summary> <result>It printed <status>failed</status> <summary>Background command "x" failed</summary></result> </task-notification>'
    expect(noticeOf(quoting)).toEqual({ finished: true, failed: false, command: false })
  })
  test('an approved plan is implementation at medium, always', () => {
    expect(afterPlan('p').route.effort).toBe('medium')
    expect(afterPlan('p').route.phase).toBe('implement')
  })
})

describe('report', () => {
  const cls: Spend = { calls: 1, input: 800, out: 40, cacheRead: 0, cacheWrite: 0, ms: 1000 }
  const base = {
    s: 'a', hard: false, chosen: 'medium', base: 'high', model: 'claude-opus-5-5', steps: 3, input: 10,
    cacheRead: 100_000, cacheWrite: 1000, ms: 1000, reason: 'answer', phase: 'implement', cls,
  } as const
  const records: TurnRecord[] = []
  let t = 0
  for (const who of [undefined, 'notification', 'agent'] as const) {
    for (const arm of ['auto', 'control'] as const) {
      for (let i = 0; i < 5; i++) {
        records.push({ ...base, t: t++, who, arm, sent: arm === 'auto' ? 'medium' : 'high', out: arm === 'auto' ? 800 : 1200, gen: arm === 'auto' ? 500 + i : 1000 + i })
      }
    }
  }
  test('groups by whose turn, old records as your prompts', () => {
    const out = report(records)
    expect(out).toContain('your prompts · implement')
    expect(out).toContain('notifications · implement')
    expect(out).toContain('subagents · implement')
  })
  test('the net takes the classifier\'s cost off the saving', () => {
    const out = report(records)
    expect(out).toContain('30 calls on 30 turns')
    expect(out).toContain('Effort Pilot pays for itself')
    expect(out).toContain('faster')
    const costly = records.map(r => ({ ...r, cls: { ...cls, input: 80_000_000 } }))
    expect(report(costly)).toContain('costs more than it saves')
  })
  test('each phase is judged on cost, model time and falling short, against high', () => {
    const out = report(records)
    expect(out).toContain('vs high')
    expect(out).toContain('cost a turn')
    expect(out).toContain('model time')
    expect(out).toContain('fell short')
  })
  test('a turn the person says fell short counts against its arm', () => {
    const later = records.filter(r => r.who === undefined).map((r, i) => ({ ...r, t: 1000 + i, s: 'b', faulted: i % 2 === 1 ? true as const : undefined }))
    expect(report(later)).toMatch(/fell short \d+%/)
  })
  test('turns at another own effort are left out', () => {
    expect(report(records.map(r => ({ ...r, base: 'medium' as const })))).toContain('none comparable')
  })
  test('a clear saving shows its range', () => {
    expect(report(records)).toContain('better with Effort Pilot: clear')
  })
  test('turns where the efforts agree are counted, not compared', () => {
    const same = records.map(r => ({ ...r, sent: 'high' as const, chosen: 'high' as const }))
    expect(report(same)).toContain('none comparable')
    expect(report(same)).toContain('net: not known yet')
  })
  test('turns marked as a test are left out', () => {
    const out = report([...records, ...records.map(r => ({ ...r, test: true as const }))])
    expect(out).toContain('30 turns over')
    expect(out).toContain('30 test or failed turns left out')
  })
  test('the range is wide when turns vary', () => {
    const noisy = records.map((r, i) => ({ ...r, out: (i % 3) * 5000 + 100 }))
    expect(report(noisy)).toContain('not clear yet')
  })
  test('the net is not clear while a compared phase\'s cost range spans zero, even with a saving on the point', () => {
    const outs = { auto: [100, 6000, 200, 5000, 300], control: [5000, 200, 6000, 400, 4800] }
    const noisy = records.map(r => ({ ...r, out: outs[r.arm][r.t % 5]! }))
    const d = reportData(noisy)
    expect(d.phases.every(p => p.measures?.cost.verdict === 'unclear')).toBe(true)
    expect(d.net!.saved - d.net!.perTurn).toBeGreaterThan(0)
    expect(d.net!.verdict).toBe('unclear')
    const net = report(noisy).split('\n\n').at(-1)!
    expect(net).toContain('→ not clear yet: the cost range spans zero in 3 of 3 compared phases')
    expect(net).not.toContain('pays for itself')
  })
  test('no net until a phase has 5+ turns on each arm', () => {
    expect(report(records.slice(0, 3))).toContain('net: not known yet')
  })
})

describe('settings', () => {
  // The manifest's defaults, as /config stores them.
  const manifest = { planEffort: 'high', analyzeEffort: 'high', buildEffort: 'medium', hardBuildEffort: 'high', talkEffort: 'low', managedModels: 'opus,fable', headless: false, measure: false, controlShare: 30 }
  test('the defaults are the table: plan high, analyze high, build medium, hard build high, talk low', () => {
    expect(configFrom(manifest)).toEqual(DEFAULTS)
    expect(configFrom({})).toEqual(DEFAULTS)
    const c = configFrom(manifest)
    expect(effortFor('plan', false, false, c)).toBe('high')
    expect(effortFor('analyze', false, false, c)).toBe('high')
    expect(effortFor('implement', false, false, c)).toBe('medium')
    expect(effortFor('fix', true, false, c)).toBe('high')
    expect(effortFor('chat', false, false, c)).toBe('low')
    expect(effortFor('trivial', false, false, c)).toBe('low')
    expect(effortFor('chat', false, true, c)).toBe('high')
  })
  test('a value outside the levels falls back to its default', () => {
    expect(configFrom({ planEffort: 'huge', buildEffort: 3 }).plan).toBe('high')
    expect(configFrom({ planEffort: 'huge', buildEffort: 3 }).build).toBe('medium')
  })
  test('a custom table moves every rule that reads it', () => {
    const c = configFrom({ ...manifest, planEffort: 'max', buildEffort: 'high', hardBuildEffort: 'xhigh', talkEffort: 'medium', analyzeEffort: 'xhigh' })
    expect(effortFor('plan', false, false, c)).toBe('max')
    expect(effortFor('implement', false, false, c)).toBe('high')
    expect(effortFor('fix', true, false, c)).toBe('xhigh')
    expect(effortFor('chat', false, false, c)).toBe('medium')
    expect(effortFor('analyze', false, false, c)).toBe('xhigh')
    expect(effortFor('chat', false, true, c)).toBe('max')
    expect(parse('{"phase":"implement","hard":false,"continues":false,"why":"add a button"}', c)?.effort).toBe('high')
    expect(afterPlan('p', null, c).route.effort).toBe('high')
    expect(afterPlan('p', null, c).route.why).toContain('planned at max')
    expect(carry(task('plan', 'max'), route('implement', 'high', { continues: true }), 'go', c).route.effort).toBe('high')
    expect(forAgent(route('trivial', 'medium'), c).effort).toBe('high')
  })
  test('the effort asked for in words still stands over a custom table', () => {
    const c = configFrom({ buildEffort: 'high' })
    expect(afterPlan('p', { ...task('plan', 'xhigh'), build: 'low' }, c).route.effort).toBe('low')
    expect(parse('{"phase":"implement","hard":false,"asked":"low","why":"q"}', c)?.effort).toBe('low')
  })
  test('managed models: words matched case-insensitively in the model name', () => {
    expect(managed('claude-opus-5-5')).toBe(true)
    expect(managed('Claude-Fable')).toBe(true)
    expect(managed('claude-sonnet-4-5')).toBe(false)
    expect(managed(null)).toBe(false)
    const c = configFrom({ managedModels: ' Sonnet , HAIKU ,' })
    expect(c.models).toEqual(['sonnet', 'haiku'])
    expect(managed('claude-sonnet-4-5', c)).toBe(true)
    expect(managed('claude-opus-5-5', c)).toBe(false)
    expect(managed('claude-opus-5-5', configFrom({ managedModels: '' }))).toBe(false)
  })
})

describe('turn records', () => {
  const good = JSON.stringify({ t: 1, s: 'a', arm: 'auto', phase: 'implement', hard: false, chosen: 'medium', base: 'high', sent: 'medium', model: 'claude-opus-5-5', steps: 2, out: 10, input: 1, cacheRead: 0, cacheWrite: 0, ms: 5, reason: 'answer' })
  test('a corrupt line is skipped, the rest read', () => {
    const text = `${good}\n{"t":2,"s":"a","arm":"au\nnot json\n[1,2]\n\n${good}\n`
    expect(parseRecords(text).length).toBe(2)
  })
  test('a line without what a turn is compared by is skipped; missing counts read as 0', () => {
    expect(parseRecords('{"t":1,"s":"a","arm":"auto"}').length).toBe(0)
    const [r] = parseRecords('{"t":1,"s":"a","arm":"control","phase":"chat","hard":false,"chosen":"low","base":"high","sent":"high","reason":"answer"}')
    expect(r?.out).toBe(0)
    expect(r?.model).toBe('')
    expect(report(parseRecords(good))).toContain('1 turns over')
  })
})

describe('perMessage', () => {
  test('the newer models on a first-party login take effort per message', () => {
    for (const m of ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-opus-5-5[1m]', 'claude-fable-5-1', 'claude-fable-5-1-20260301', 'claude-fable-5-1[1m]', 'claude-sonnet-5-5', 'claude-haiku-5-5']) {
      expect(perMessage(m, true)).toBe(true)
    }
  })
  test('Claude 4.x and older take it per request', () => {
    for (const m of ['claude-opus-4-6', 'claude-opus-4-1-20250805', 'claude-opus-4-6[1m]', 'claude-sonnet-4-5-20250929', 'claude-haiku-4-5', 'claude-3-5-sonnet-20241022', 'claude-3-opus-20240229']) {
      expect(wholeRequest(m, true)).toBe('model')
    }
  })
  test('Opus 5 and Sonnet 5 take it per request, 5.5 per message', () => {
    for (const m of ['claude-opus-5', 'claude-opus-5-20260101', 'claude-opus-5[1m]', 'claude-opus-5-20260101[1m]', 'claude-sonnet-5', 'claude-sonnet-5-20260101', 'claude-haiku-5', 'us.anthropic.claude-opus-5-v1:0']) {
      expect(wholeRequest(m, true)).toBe('model')
    }
    for (const m of ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-opus-5-5-20260601', 'claude-opus-5-5[1m]', 'claude-sonnet-5-5', 'claude-sonnet-5-5-20260601', 'claude-haiku-5-5']) {
      expect(wholeRequest(m, true)).toBe(null)
    }
  })
  test('Fable 5 takes it per request, Fable 5.1 per message', () => {
    expect(wholeRequest('claude-fable-5', true)).toBe('model')
    expect(wholeRequest('claude-fable-5-20260101', true)).toBe('model')
    expect(wholeRequest('claude-fable-5[1m]', true)).toBe('model')
    expect(wholeRequest('claude-fable-5-1', true)).toBe(null)
    expect(wholeRequest('claude-fable-5-1-20260301', true)).toBe(null)
    expect(wholeRequest('claude-fable-5-2', true)).toBe(null)
  })
  test('a provider id names the model the same way', () => {
    expect(wholeRequest('us.anthropic.claude-opus-4-1-20250805-v1:0', false)).toBe('model')
    expect(wholeRequest('claude-opus-4-1@20250805', false)).toBe('model')
  })
  test('without a first-party credential any model takes it per request', () => {
    expect(wholeRequest('claude-opus-5-5', false)).toBe('provider')
    expect(wholeRequest('claude-opus-5-5', false, 'high', '2.1.346')).toBe('provider')
    expect(wholeRequest('claude-opus-5-5', false, 'high', 'unknown')).toBe('provider')
    expect(perMessage('claude-opus-5-5', true)).toBe(true)
  })
  test('from Claude Code 2.1.347 the newer models take it per message without a first-party login too', () => {
    expect(wholeRequest('claude-opus-5-5', false, 'high', '2.1.347')).toBe(null)
    expect(wholeRequest('claude-fable-5-2', false, 'high', '2.1.350-dev.20270101.t101500.sha1a2b3c4')).toBe(null)
    expect(wholeRequest('claude-opus-5-5', false, 'high', '2.2.0')).toBe(null)
    // An older model or a numeric effort is still one setting of the whole request.
    expect(wholeRequest('claude-opus-4-6', false, 'high', '2.1.347')).toBe('model')
    expect(wholeRequest('claude-fable-5', false, 'high', '2.1.347')).toBe('model')
    expect(wholeRequest('claude-opus-5-5', false, 32000, '2.1.347')).toBe('number')
  })
  test('a version is at least another by its three numbers', () => {
    expect(atLeast('2.1.347', '2.1.347')).toBe(true)
    expect(atLeast('2.1.348', '2.1.347')).toBe(true)
    expect(atLeast('2.1.1000', '2.1.347')).toBe(true)
    expect(atLeast('3.0.0', '2.1.347')).toBe(true)
    expect(atLeast('2.1.346', '2.1.347')).toBe(false)
    expect(atLeast('2.0.999', '2.1.347')).toBe(false)
    expect(atLeast(undefined, '2.1.347')).toBe(false)
    expect(atLeast('', '2.1.347')).toBe(false)
  })
  test('a numeric effort goes per request, a level per message', () => {
    expect(wholeRequest('claude-opus-5-5', true, 32000)).toBe('number')
    expect(wholeRequest('claude-opus-5-5', true, 'high')).toBe(null)
  })
  test('an alias or a model not known here counts as per message', () => {
    expect(perMessage('opus', true)).toBe(true)
    expect(perMessage('claude-opus-6', true)).toBe(true)
    expect(perMessage('claude-opus-5-7', true)).toBe(true)
    expect(perMessage('claude-mythos-5', true)).toBe(true)
    expect(perMessage('', true)).toBe(true)
  })
})

describe('sameModel', () => {
  test('case and a trailing tag do not make another model', () => {
    expect(sameModel('claude-opus-5-5[1m]', 'claude-opus-5-5')).toBe(true)
    expect(sameModel('Claude-Opus-5-5', 'claude-opus-5-5')).toBe(true)
  })
  test('another model, or one not known, is not the same', () => {
    expect(sameModel('claude-sonnet-5-5', 'claude-opus-5-5')).toBe(false)
    expect(sameModel('claude-opus-5-5', undefined)).toBe(false)
    expect(sameModel('', '')).toBe(false)
  })
})

describe('SYSTEM', () => {
  test('reads Claude Code\'s own keyword as asking for xhigh, never max', () => {
    expect(SYSTEM).toContain('The word "ultrathink" (Claude Code\'s own keyword) is asked xhigh, never max')
  })
  test('reads a reminder of an action the agent was told to take and did not as the work falling short', () => {
    expect(SYSTEM).toContain('(an action it was told to take and did not: "you did not open X either")')
    expect(SYSTEM).toContain('even one the person forgot to give before (a reminder of one given before is faulted);')
  })
})

describe('cacheRewritten', () => {
  const prev: Step = { model: 'claude-opus-5-5', effort: 'high', messageCount: 10, prompt: 50_000, cacheRead: 48_000, at: 1_000 }
  const cur = (extra: Partial<Step & { input: boolean }> = {}) => ({ ...prev, effort: 'low', messageCount: 12, prompt: 51_000, at: 31_000, input: true, ...extra })
  test('a switch that reads little from the cache marks the model', () => {
    expect(cacheRewritten(prev, cur({ cacheRead: 3_000 }))).toBe(true)
  })
  test('a switch that reads the cache marks nothing', () => {
    expect(cacheRewritten(prev, cur({ cacheRead: 49_000 }))).toBe(false)
  })
  test('a switch that reads back only the prefix of a short conversation marks the model', () => {
    expect(cacheRewritten({ ...prev, prompt: 27_500, cacheRead: 27_000 }, cur({ prompt: 28_000, cacheRead: 14_598 }))).toBe(true)
  })
  test('a switch that keeps the cache of a short conversation marks nothing', () => {
    expect(cacheRewritten({ ...prev, prompt: 16_000, cacheRead: 15_500 }, cur({ prompt: 16_500, cacheRead: 15_900 }))).toBe(false)
  })
  test('a switch that loses less than the cache\'s smallest block on a small prompt marks nothing', () => {
    expect(cacheRewritten({ ...prev, prompt: 12_000, cacheRead: 11_500 }, cur({ prompt: 12_500, cacheRead: 9_000 }))).toBe(false)
  })
  test('a miss with no switch marks nothing', () => {
    expect(cacheRewritten(prev, cur({ effort: 'high', cacheRead: 0 }))).toBe(false)
  })
  test('a miss after a compaction, a long gap or on a small prompt marks nothing', () => {
    expect(cacheRewritten(prev, cur({ cacheRead: 0, messageCount: 3 }))).toBe(false)
    expect(cacheRewritten(prev, cur({ cacheRead: 0, at: prev.at + 5 * 60_000 }))).toBe(false)
    expect(cacheRewritten({ ...prev, prompt: 3_000, cacheRead: 2_000 }, cur({ cacheRead: 0 }))).toBe(false)
  })
  // As measured on a fresh headless session: turn 1 at low, turn 2 at medium, with the same loss when no effort switched.
  const opening: Step = { model: 'claude-opus-5-5', effort: 'low', messageCount: 1, prompt: 20_926, cacheRead: 13_235, at: 1_000, first: true }
  test('the loss from a conversation\'s first request to its second is no rewrite: Claude Code sends part of the first turn again', () => {
    expect(cacheRewritten(opening, cur({ effort: 'medium', messageCount: 3, prompt: 26_013, cacheRead: 13_759 }))).toBe(false)
    expect(cacheRewritten({ ...opening, first: false }, cur({ effort: 'medium', messageCount: 3, prompt: 26_013, cacheRead: 13_759 }))).toBe(true)
  })
  test('a rewrite later in the conversation is still caught', () => {
    const second: Step = { ...opening, effort: 'medium', messageCount: 3, prompt: 26_013, cacheRead: 13_759, at: 20_000, first: false }
    expect(cacheRewritten(second, cur({ effort: 'xhigh', messageCount: 5, prompt: 27_000, cacheRead: 11_000, at: 40_000 }))).toBe(true)
  })
  test('a miss where the cache was not read before, on another model, or on a step without new input marks nothing', () => {
    expect(cacheRewritten({ ...prev, cacheRead: 0 }, cur({ cacheRead: 0 }))).toBe(false)
    expect(cacheRewritten(prev, cur({ cacheRead: 0, model: 'claude-fable-5-1' }))).toBe(false)
    expect(cacheRewritten(prev, cur({ cacheRead: 0, input: false }))).toBe(false)
    expect(cacheRewritten(null, cur({ cacheRead: 0 }))).toBe(false)
  })
})

describe('fell short', () => {
  const at = (t: number, who: TurnRecord['who'], extra: Partial<TurnRecord> = {}) => ({
    t, s: 'a', arm: 'auto', phase: 'implement', hard: false, chosen: 'medium', base: 'high', sent: 'medium', model: 'claude-opus-5-5',
    steps: 1, out: 10, input: 10, cacheRead: 0, cacheWrite: 0, ms: 10, reason: 'answer', gen: 5, ...(who ? { who } : {}), ...extra,
  }) as TurnRecord
  test('a turn the person answers by saying it fell short fell short', () => {
    const [a, b] = [at(1, 'person'), at(2, 'person', { faulted: true })]
    expect(short([a, b]).get(a)).toBe(true)
  })
  test('a notification\'s turn the person answers by saying it fell short fell short', () => {
    const [a, b] = [at(1, 'notification'), at(2, undefined, { faulted: true })]
    expect(short([a, b]).get(a)).toBe(true)
  })
  test('a main-loop turn followed by a notification\'s is not judged by a later complaint', () => {
    const [a, n, b] = [at(1, 'person'), at(2, 'notification'), at(3, 'person', { faulted: true })]
    const fell = short([a, n, b])
    expect(fell.get(a)).toBe(false)
    expect(fell.get(n)).toBe(true)
  })
  test('a subagent\'s run in between does not keep the person\'s answer from the turn', () => {
    const [a, g, b] = [at(1, 'person'), at(2, 'agent'), at(3, 'person', { faulted: true })]
    const fell = short([a, g, b])
    expect(fell.get(a)).toBe(true)
    expect(fell.get(g)).toBe(true)
  })
  test('a subagent\'s run is judged by the person\'s next prompt, past notifications', () => {
    const [g, n, b] = [at(1, 'agent'), at(2, 'notification'), at(3, 'person', { faulted: true })]
    expect(short([g, n, b]).get(g)).toBe(true)
  })
  test('an aborted turn fell short', () => {
    const [c, d] = [at(1, 'person', { reason: 'aborted' }), at(2, 'notification')]
    expect(short([c, d]).get(c)).toBe(true)
  })
})

describe('a long message', () => {
  const paste = (n: number) => 'worker log line\n'.repeat(Math.ceil(n / 16)).slice(0, n)
  test('an ask typed under a long paste reaches the classifier, and so does one above it', () => {
    const under = prompt(`${paste(7500)}\nCheck each of these findings, at max effort.`, null, null, '')
    expect(under).toContain('Check each of these findings, at max effort.')
    expect(under).toContain('the middle of a long message is left out')
    expect(prompt(`Why does this fail?\n${paste(7500)}`, null, null, '')).toContain('Why does this fail?')
  })
  test('it is read by its start and its end, no longer than before but for the mark between them', () => {
    const text = `${'a'.repeat(3000)}${'b'.repeat(3000)}${'c'.repeat(3000)}`
    const read = messageText(text)
    expect(read.startsWith('a'.repeat(2000))).toBe(true)
    expect(read.endsWith('c'.repeat(2000))).toBe(true)
    expect(read).not.toContain('b')
    expect(read.length).toBeLessThan(4100)
  })
  test('a message of 4000 characters or less is read whole, as before', () => {
    const text = paste(4000)
    expect(messageText(text)).toBe(text)
    expect(prompt(text, null, null, '')).not.toContain('is left out')
  })
  test('a character at the cut is never split', () => {
    const read = messageText(`a${'😀'.repeat(3000)}b`)
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(read)).toBe(false)
  })
  test('a notification is read from its start, as before', () => {
    const read = prompt(`${paste(7500)}THE END`, null, null, '', true)
    expect(read).not.toContain('THE END')
    expect(read).not.toContain('is left out')
  })
})

describe('a question about a link or an image', () => {
  test('the classifier is told that opening it to find something out is analysis', () => {
    expect(prompt('https://app.example.com/runs/42 so, how did it come out?', null, null, '')).toContain(LOOK_LINE)
    expect(prompt('[Image #1] why did this email go out twice?', task('implement', 'medium'), null, 'Done.')).toContain(LOOK_LINE)
    expect(prompt('[Image #2] and what happened here?', task('implement', 'medium'), route('implement', 'medium'), '', false, true)).toContain(LOOK_LINE)
  })
  test('a message with neither, and a notification with a link, are read as before', () => {
    expect(prompt('how did it come out?', null, null, '')).not.toContain(LOOK_LINE)
    expect(prompt('how did it come out?', null, null, 'See https://app.example.com/runs/42')).not.toContain(LOOK_LINE)
    expect(prompt('Deploy finished: https://app.example.com/runs/42', null, null, '', true)).not.toContain(LOOK_LINE)
    expect(briefPrompt('Explore', 'read a page', 'Open https://app.example.com/runs/42 and list its steps.', null)).not.toContain(LOOK_LINE)
  })
  test('the system prompt carries no such line', () => {
    expect(SYSTEM).not.toContain('points at a link or an image')
  })
})

describe('a message that is only a link or an image', () => {
  test('the classifier is told it shows something to look into, in place of the line for a question about one', () => {
    for (const text of ['[Image #1]', '[Image #2] [Image #3]', 'https://app.example.com/errors/8812', '[Image #1]\nhttps://app.example.com/errors/8812', '[Image #4] ?']) {
      expect(prompt(text, null, null, '')).toContain(BARE_LINE)
      expect(prompt(text, null, null, '')).not.toContain(LOOK_LINE)
    }
  })
  test('one word with it is a message with words; a notification is read as before', () => {
    expect(prompt('[Image #1] why?', null, null, '')).not.toContain(BARE_LINE)
    expect(prompt('[Image #1] why?', null, null, '')).toContain(LOOK_LINE)
    expect(prompt('[Image #1] 為什麼', null, null, '')).not.toContain(BARE_LINE)
    expect(prompt('continue', null, null, '')).not.toContain(BARE_LINE)
    expect(prompt('https://app.example.com/errors/8812', null, null, '', true)).not.toContain(BARE_LINE)
  })
})

describe('a link or an image with only a few words', () => {
  test('the classifier is told that what it shows carries the point, beside the line for a question about one', () => {
    for (const text of ['[Image #1] what is this', 'https://status.example.com/incidents/91 what is this?', '[Image #3] not there', '[Image #1] [Image #2]\nstill nothing', '[Image #1] 這是什麼']) {
      expect(prompt(text, task('implement', 'medium'), route('implement', 'medium'), 'Done, the badge is in the header.')).toContain(`${LOOK_LINE} ${FEW_LINE}`)
    }
    expect(prompt('[Image #2] not there', task('implement', 'medium'), route('implement', 'medium'), '', false, true)).toContain(FEW_LINE)
  })
  test('the link and the image marks do not count: forty characters of words are a few, one more is not', () => {
    const link = `https://app.example.com/${'a'.repeat(80)}`
    expect(prompt(`[Image #1] ${link} ${'w'.repeat(40)}`, null, null, '')).toContain(FEW_LINE)
    expect(prompt(`[Image #1] ${link} ${'w'.repeat(41)}`, null, null, '')).not.toContain(FEW_LINE)
    expect(prompt(`[Image #1] ${link} ${'w'.repeat(41)}`, null, null, '')).toContain(LOOK_LINE)
  })
  test('with no words, no link, or in a notification or a brief, all is read as before', () => {
    expect(prompt('[Image #1]', null, null, '')).not.toContain(FEW_LINE)
    expect(prompt('what is this', null, null, '')).not.toContain(FEW_LINE)
    expect(prompt('https://app.example.com/runs/42 done', null, null, '', true)).not.toContain(FEW_LINE)
    expect(briefPrompt('Explore', 'read a page', 'https://app.example.com/runs/42 what is this', null)).not.toContain(FEW_LINE)
    expect(SYSTEM).not.toContain(FEW_LINE)
  })
})

describe('an image an app hands beside the text', () => {
  const image = [{ type: 'image' }]
  test('is marked in the text as the terminal marks it, so the classifier knows of it', () => {
    expect(withImage('', image)).toBe('[Image #1]')
    expect(withImage('why is it red?', image)).toBe('[Image #1] why is it red?')
  })
  test('text the terminal marked, another kind of file and no attachment leave the text alone', () => {
    expect(withImage('[Image #3] why is it red?', image)).toBe('[Image #3] why is it red?')
    expect(withImage('read this', [{ type: 'document' }])).toBe('read this')
    expect(withImage('read this')).toBe('read this')
  })
})

describe('a call for care mid-turn that names no level', () => {
  const line = 'A call to be thorough or careful with that work that names no level ("think it all through", "consider everything") is not asked: none.'
  test('the classifier is told it is not asked only when the message comes mid-turn', () => {
    const work: Task = task('implement', 'high')
    expect(prompt('check every caller as you go', work, route('implement', 'high'), '', false, true)).toContain(line)
    expect(prompt('check every caller as you go', work, route('implement', 'high'), '')).not.toContain(line)
  })
  test('the system prompt carries no such line', () => {
    expect(SYSTEM).not.toContain('thorough or careful')
  })
})

describe('Claude Code\'s ultrathink keyword turned off', () => {
  test('the classifier is told so only when CLAUDE_CODE_DISABLE_ULTRATHINK is set', () => {
    expect(prompt('ultrathink: why does it fail?', null, null, '', false, false, true)).toContain(NO_ULTRATHINK_LINE)
    expect(prompt('ultrathink: why does it fail?', null, null, '')).not.toContain(NO_ULTRATHINK_LINE)
    expect(briefPrompt('general-purpose', 'investigate', 'ultrathink about the failure', null, true)).toContain(NO_ULTRATHINK_LINE)
    expect(briefPrompt('general-purpose', 'investigate', 'ultrathink about the failure', null)).not.toContain(NO_ULTRATHINK_LINE)
  })
  test('the variable is set by any value but empty, 0 or false', () => {
    expect([undefined, '', ' ', '0', 'false', 'FALSE'].map(flagOn)).toEqual([false, false, false, false, false, false])
    expect(['1', 'true', 'yes'].map(flagOn)).toEqual([true, true, true])
  })
})

describe('two reads of a level asked', () => {
  const read = (reply: Record<string, unknown>) => parse(JSON.stringify({ phase: 'implement', hard: false, continues: false, asked: 'none', build: 'none', faulted: false, why: 'add the button', ...reply }))!

  test('the same level read twice is kept', () => {
    const first = read({ asked: 'high' })
    expect(agreed(first, read({ asked: 'high' }))).toEqual(first)
  })

  test('a level only one read names is dropped, and the effort comes from the phase', () => {
    const merged = agreed(read({ asked: 'max' }), read({}))
    expect(merged.asked).toBe(undefined)
    expect(merged.effort).toBe('medium')
    expect(merged.why).toBe('add the button')
  })

  test('a level the first read misses is not taken from the second', () => {
    const first = read({ phase: 'analyze' })
    expect(agreed(first, read({ phase: 'analyze', asked: 'max' }))).toEqual(first)
  })

  test('two levels give the lower one, and the why names it', () => {
    const merged = agreed(read({ asked: 'max', why: 'reason it through' }), read({ asked: 'xhigh' }))
    expect(merged).toEqual(expect.objectContaining({ asked: 'xhigh', effort: 'xhigh', why: 'you asked for xhigh: reason it through' }))
  })

  test('the build level is lowered the same way', () => {
    expect(agreed(read({ phase: 'plan', build: 'max' }), read({ phase: 'plan', build: 'high' })).build).toBe('high')
    const dropped = agreed(read({ phase: 'plan', build: 'low' }), read({ phase: 'plan' }))
    expect(dropped.build).toBe(undefined)
    expect(dropped.effort).toBe('high')
  })

  test('a level taken back only when both reads take it back', () => {
    expect(agreed(read({ asked: 'auto' }), read({ asked: 'auto' })).release).toBe(true)
    expect(agreed(read({ asked: 'auto' }), read({})).release).toBe(undefined)
  })

  test('with no second read the first stands', () => {
    const first = read({ asked: 'max', build: 'high' })
    expect(agreed(first, null)).toBe(first)
  })
})

describe('the classifier text for a subagent\'s brief', () => {
  test('it tells the classifier that routine steps never make the work hard', () => {
    const text = briefPrompt('general-purpose', 'fix the button', 'Fix the button label, run the tests and commit.', null)
    expect(text).toContain('hard is the work itself, never its routine steps')
    expect(text).toContain('An Explore subagent searches and reports: chat unless the brief asks it for a verdict.')
    expect(text).toContain('a comparison of what exists')
  })

  test('a brief that starts a headless session says its sends to people stay hard, and only there', () => {
    const brief = 'Run the daily outreach pass: answer replies, then send a few emails within the caps.'
    const session = briefPrompt('lab:outreach', '', brief, null, false, true)
    expect(session).toContain(SESSION_LINE)
    expect(SESSION_LINE).toContain('even as its routine daily pass within its caps')
    expect(session.indexOf(SESSION_LINE)).toBeLessThan(session.indexOf(brief))
    expect(briefPrompt('lab:outreach', '', brief, null)).not.toContain(SESSION_LINE)
    expect(briefPrompt('Explore', 'map the code', brief, null)).not.toContain(SESSION_LINE)
  })
  test('a subagent\'s brief ends with a word to classify it, not do it: mapping and collecting facts is chat', () => {
    const brief = 'Map how uploads reach storage: every route, helper and table, with file references. Edit nothing.'
    for (const text of [
      briefPrompt('Explore', 'map uploads', brief, null),
      briefPrompt('general-purpose', 'map uploads', brief, { phase: 'chat', hard: false, text: 'Map the uploads.' } as never),
    ]) expect(text.endsWith(BRIEF_END_LINE)).toBe(true)
    expect(BRIEF_END_LINE).toContain('long or thorough read-only research is not analyze')
    expect(BRIEF_END_LINE).toContain('never chat when the subagent is to post, send or change something')
  })
  test('a subagent\'s brief that spells out a rename or a translation is a plain build, in that line alone', () => {
    const brief = 'Rename "workspace" to "project" everywhere a reader sees it in docs/**. The words are in terms.md.'
    const rule = 'to rename a word or a name, or to translate texts, by words or rules it gives is implement with hard false'
    expect(briefPrompt('general-purpose', 'rename in docs', brief, null)).toContain(rule)
    // A headless session's brief is read as before.
    expect(briefPrompt('lab:docs', '', brief, null, false, true)).not.toContain(rule)
    // What reaches the subagent for each read: a plain build at the build effort, a hard one at the hard-build effort.
    expect(forAgent(route('implement', 'medium')).effort).toBe(DEFAULTS.build)
    expect(forAgent(route('implement', 'high', { hard: true })).effort).toBe(DEFAULTS.hardBuild)
  })
  test('the brief of a headless session does not carry that line', () => {
    expect(briefPrompt('lab:outreach', '', 'Run the daily outreach pass.', null, false, true)).not.toContain(BRIEF_END_LINE)
  })
  test('it reads a brief up to 12000 characters', () => {
    const pad = (n: number) => 'x'.repeat(n)
    const brief = pad(6000) + 'MARKER_NEAR' + pad(7000) + 'MARKER_FAR' + pad(100)
    const text = briefPrompt('general-purpose', 'long brief', brief, null)
    expect(text).toContain('MARKER_NEAR')
    expect(text).not.toContain('MARKER_FAR')
  })
})

describe('a level set for another AI tool', () => {
  const line = /^A level set for another AI tool, model or agent to work at .* is that tool's setting: neither asked nor build\./
  test('the classifier reads it as that tool\'s setting, first in the message prompt', () => {
    expect(prompt('Make the docs job use Codex with GPT at high effort.', null, null, '')).toMatch(line)
  })
  test('subagent briefs, the seed and the system prompt do not carry it', () => {
    expect(briefPrompt('general-purpose', 'docs job', 'Make the docs job use Codex with GPT at high effort.', null)).not.toContain('is that tool\'s setting')
    expect(seedPrompt('Make the docs job use Codex with GPT at high effort.')).not.toContain('is that tool\'s setting')
    expect(SYSTEM).not.toContain('Codex')
  })
})

describe('a classifier reply that corrects itself', () => {
  const obj = (phase: string, why: string) => JSON.stringify({ phase, hard: false, continues: false, restate: false, asked: 'none', build: 'none', faulted: false, why })

  test('the last object is the one taken', () => {
    const reply = `${obj('fix', 'check a finished change')}\n\nWait, correcting: checking a change is a verdict.\n\n${obj('analyze', 'verdict on a change')}`
    expect(parse(reply)?.phase).toBe('analyze')
    expect(parse(reply)?.effort).toBe('high')
  })

  test('a second object cut off by the length limit leaves the first', () => {
    const reply = `${obj('implement', 'add the button')}\n\nWait: ${obj('analyze', 'x').slice(0, 40)}`
    expect(parse(reply)?.phase).toBe('implement')
  })

  test('braces inside a string do not split the object', () => {
    expect(parse(obj('chat', 'what does {name} mean in the template?'))?.phase).toBe('chat')
  })

  test('a later object with no known phase does not replace the answer', () => {
    expect(parse(`${obj('plan', 'design the schema')}\nExample: {"a": 1}`)?.phase).toBe('plan')
  })

  test('a dangling quote before the closing brace is still read', () => {
    expect(parse('{"phase":"trivial","hard":false,"why":"thanks","}')?.phase).toBe('trivial')
  })
})
