# Changelog

All notable changes. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions: [SemVer](https://semver.org/).

## [1.21.12] — 2027-01-02

- A subagent told to rename a word or translate texts, with the words or rules given in its brief, now goes at the build effort (`medium`). "Rename 'workspace' to 'project' everywhere a reader sees it in `docs/**`" counted as a hard sweep across many files, so a mechanical edit ran at `high` for dozens of steps. A sweep the subagent has to judge for itself, such as removing dead code or adding a missing check to every route, still goes at `high`. Of about 200 labelled briefs, those that need `high` got it as often as before. Messages, notifications and headless agent sessions are read exactly as before.
- A `develop` skill the agent loads to carry out a plan now starts the build even when its arguments name the plan and a worktree. Such arguments could read as only getting ready, which left the whole build at `high` instead of `medium`. A skill that only makes a worktree, starts an environment or explains a tool still does not start it.
- Tested on Claude Code 2.1.358.

## [1.21.11] — 2027-01-01

- A subagent sent only to find, map or collect things now goes at the build effort (`medium`) far more often. "Map how uploads work, every route and table, with file references" or a long list of facts to look up with sources was often read as analysis, so a thorough read-only search ran at `high` for dozens of steps. The classifier is now told, after the brief, to classify it rather than carry it out, and that reading and reporting is not analysis, however long. On about 200 labelled briefs, read four times each, the ones that should go at `medium` did so in 74% of reads, up from 51%, and those that need `high` missed it no more often than before. A brief that asks for a cause, a verdict, an audit, a recommendation or a design still goes at `high`. Messages, notifications, skills and headless agent sessions are read exactly as before.
- Tested on Claude Code 2.1.358.

## [1.21.10] — 2026-12-30

- `/effort-pilot stats` and the turn records now count a plan's build at the effort it really ran at. When you approve a plan but keep approving each edit by hand (or enter plan mode mid-turn, or run Claude Code before 2.1.348), Claude Code holds the old effort until something new reaches the model. The pilot said so in its line, yet counted the held requests at the new effort, so the numbers showed `medium` for requests that went at `high`. They now count at the effort in effect, and switch when Claude Code does: at your next message, a loaded skill, or a tool the agent searched for and loaded. Only the counting changes: every request goes at the same effort as before.
- Tested on Claude Code 2.1.358.

## [1.21.9] — 2026-12-30

- A small extra typed while the agent works on something heavier no longer takes the heavier work's place. Type "and we need a post about it too" during a hard build, and the agent does both in that turn; but the post then counted as the work under way, so everything the build's subagents and background commands handed back later went at `medium`, for hours in a long build. Now a lighter task typed mid-turn is done beside a heavier build or analysis, whose effort holds for what comes back from it. A task as heavy or heavier takes over as before, and so does one that names its own level or test stage. During a plan nothing changes: a build task typed then is often the plan's own build. No new classifier call, and every message is read exactly as before.
- Tested on Claude Code 2.1.358.

## [1.21.8] — 2026-12-28

- A conversation that opens with something to find out, asked in casual words, now goes at `high`, as analysis. "We moved the search index last week, did it get any faster?", "Order 1182 failed, what happened?" or "nothing we try seems to work, are you watching it at all?" read as a quick question, so the agent dug through logs and data at `low`. Now a first message read as talk gets a second question to the classifier: is it a fact to look up, or something to dig for and judge? A lookup ("which port does the dev server use?"), plain knowledge and small talk stay at `low`. It costs one more Haiku call, on such a first message only; every message's first read is exactly as before. A level or a model you name still wins, and with `analyzeEffort` no higher than `talkEffort` the question is not asked.

## [1.21.7] — 2026-12-27

- An order that ends a plan's work and can't be taken back now goes at `high` (your hard-build effort) for its own turn. Ask for a plan and its build in one message, and the agent may do both in one turn and end with "Merge and deploy to production?". Your "go" was then taken for the go-ahead to build the plan, so the merge and the deploy ran at `medium`, against the README's push/merge/deploy row. Now such a message gets a second question to the classifier: does it order the plan built, or a push, a merge, a deploy or release, a delete, a change to production data, or spending money? Building the plan stays at `medium`, and so does the work after that turn. The second question is asked only while a plan is the work under way, and only of a message read as a hard build or as a word to go on; every message's first read is exactly as before. A build effort you named for the plan still wins.

## [1.21.6] — 2026-12-26

- What you ask for under a long paste now reaches the classifier. It read only the first 4,000 characters of a message, so with a long log, review or document pasted first and the ask typed under it, the pilot never saw the ask: "check each of these findings" under a pasted review ran at `low`, and "at max effort" there was lost. A longer message is now read by its first 2,000 and its last 2,000 characters, so an ask above the paste or under it counts. A message of up to 4,000 characters, notifications and subagent briefs are read exactly as before.
- Tested on Claude Code 2.1.358.

## [1.21.5] — 2026-12-25

- A skill that only gets the agent ready no longer starts the build of a plan. Asked in one message to plan and then build, the agent often loads such a skill first: one that makes a git worktree or a branch, starts a dev environment, or explains a tool, a workflow or the project's conventions. That was read as carrying the plan out, so the review and the planning still to come ran at the build effort (`medium`) instead of `high`. Now the work moves to the build effort only when a loaded skill builds something of the plan. The new words go to the classifier only with a skill the agent loads during such a plan; every message, brief and notification is read exactly as before.
- Tested on Claude Code 2.1.358.

## [1.21.4] — 2026-12-22

- An effort you change with a shortcut (`Shift+Up`, `Shift+Down`, `Ctrl+X =`, `Ctrl+X -`) or in the `/effort` slider is now kept. Only a level typed after `/effort` was taken as yours: after a shortcut, Claude Code showed the new level while the pilot went on sending its own pick. Now it works as `/effort <level>` does: the work under way and its follow-ups go at your level, and a new task goes back to the pilot's pick. An effort Claude Code raises for one turn (`ultrathink`, a skill's own effort) is not taken for yours. A `Ctrl+X` shortcut reaches no plugin, so it is seen from the change itself: not before a session's first message, not in the middle of a turn, and not when it lands on `xhigh`; `Shift+Up` and the slider work there too.
- An effort you set for some work, in words or by hand, now also holds when you ask to shorten, rephrase or translate its last answer. Such a request took the pilot's own pick, mostly `low`, whatever level you had set; where you set none, it still does.
- Opus 5.6 works like Opus 5.5: its effort goes per message, so a switch costs no prompt cache, and `/effort-pilot report` counts its cost at its own prices. Its own default effort is `medium`, and an effort you saved for Opus 5.5 does not carry over; the pilot's levels stay as you set them.
- Tested on Claude Code 2.1.354.

## [1.21.3] — 2026-12-18

- A classifier answer that corrects itself is now read by its correction. The small model now and then writes its answer, adds "wait, correcting:" and writes a second one; the pilot read the two together as no answer at all, so the turn ran at your own effort (a headless session asked again, a second call). It now takes the last complete answer, and the first one when the second is cut off. Long briefs for verification agents showed it most often. Every answer with a single object reads exactly as before.
- Tested on Claude Code 2.1.352.

## [1.21.2] — 2026-12-17

- A screenshot or a link with only a few words beside it is now read by what those words mean there. "What is this?" under an error or an email that turned up goes at `high`, as analysis, and "not there" or "nothing" under a screenshot, right after the agent said the work was done, goes at `high` as a fix of work that fell short. Both often read as a quick remark and ran at `low`, though the agent then had to dig. "What is this number?" stays `low`, and so does a few-word answer to the agent's own question. Only a message with a link or an image and at most forty characters of words carries the new line to the classifier; every other message is read exactly as before.
- Tested on Claude Code 2.1.351.

## [1.21.1] — 2026-12-16

- An approved plan is now built at the build effort from its first step, on Claude Code 2.1.348 or later, when you approve it into auto mode, auto-accepted edits or bypassed permissions. Claude Code takes a new effort only with new input, and until 2.1.348 an approval was none, so a build that followed it in the same turn stayed at the plan's `high` until your next message or a loaded skill, however many steps it took. From 2.1.348 such an approval does switch the effort, but the pilot's own line about the switch, placed right behind it, held the old one. That line now goes with the next tool's result instead, and the prompt cache stays intact. With each edit approved by hand, or on an older Claude Code, nothing changes: the effort still moves with the next message, and the line says so.
- Tested on Claude Code 2.1.348.

## [1.21.0] — 2026-12-15

- Effort Pilot now works on Bedrock, Vertex, Foundry and gateways too, from Claude Code 2.1.347. It used to stand aside on any session without an Anthropic login, because there effort went out as one setting of the whole request, and every switch rewrote the conversation's prompt cache. Claude Code 2.1.347 sends effort per message there for the newer models (Opus 5.5, Fable 5.1 and later), so a switch keeps the cache, and the pilot now steers those sessions as it does with an Anthropic login. The classifier call goes through the same provider, so its small model must be enabled there; where it gives no answer, the turn runs at your own effort. On an older Claude Code, on Claude 4.x, Opus 5 or Fable 5, or with an effort set as a number, it still stands aside, and the band now names the version that lifts it. If a switch is still seen to rewrite the cache (a gateway that drops the per-message setting), it stands aside on that model for the rest of the session, as before.
- Tested on Claude Code 2.1.347.

## [1.20.11] — 2026-12-14

- A message read as a quick question no longer keeps the whole turn at `low` once the agent starts real work on it. "Did you run the checks? The pages should all look good too" reads as a question, yet the agent may answer it with a design pass over every page, and all of that ran at `low`. Now, when the agent loads a skill on such a turn, the classifier reads that skill with your message: building, fixing or testing goes at the build effort (`high` when hard), a review, an investigation or a plan at `high`, from the very next request, and follow-ups keep it. A skill that only looks something up changes nothing, an effort you named stands, and the turn is never lowered. It costs one more Haiku call, only when a skill loads on a turn read as talk; how your messages themselves are read is unchanged.

## [1.20.10] — 2026-12-13

- A message that is only a screenshot or a link, with no words, is now read as something for the agent to look into: it goes at `high`, as analysis, or at the build's own effort while something is being built or fixed. It often read as small talk and ran at `low`, though the agent then had to open it and find out what was wrong. Such a message now carries one line about this to the classifier in place of the one for a question about a link or an image; every message with words is read exactly as before.
- An image sent from an app or the SDK, which hand it beside the text and not as `[Image #1]` in it as the terminal does, is now known to the classifier too: a question about it, or the image alone, is read as in the terminal.

## [1.20.9] — 2026-12-12

- A question about a link or a screenshot that the agent has to open and look into ("take a look at how this run came out", "why did this email go out twice?") now goes at `high`, as analysis. It often read as a quick question and ran at `low`, though answering it took a dozen steps of digging. A message with a link or an image in it now carries one line about this to the classifier; a question about a word or a label on it stays `low`, an order to change what it shows is read as building or fixing, and every other message, notifications and subagent briefs too, is read exactly as before.
- Tested on Claude Code 2.1.346.

## [1.20.8] — 2026-12-08

- During the build of an approved plan, an order that can't be taken back now goes at `high` (your hard-build effort) for its own turn, as the README promises for a push, a merge or a deploy. Say a plan was approved and built at `medium`, and you then wrote "commit everything and deploy it to production": the classifier read it as hard, but the rule that keeps a plan's build at the build effort kept that turn at `medium` too. Now such an order (a push, a merge, a deploy or release, a delete, a change to production data, spending money) gets the hard-build effort for that turn only. So that a requirement added to the build ("also show the date in the file name") keeps the build effort, the classifier is told, only while a plan's build step is under way, that hard there means an order that can't be taken back; every other message, an analysis turn during the build too, is read exactly as before.
- The install steps no longer need `/reload-plugins` on Claude Code 2.1.339 or later, which loads a newly installed plugin into an open session on its own. Tested on Claude Code 2.1.339.

## [1.20.7] — 2026-12-06

- A headless session run as an agent (`claude -p --agent <type>`, or `sessionAgent`) whose brief has it send emails or messages to people, post publicly or spend money now goes at `high` by default (read as analysis or as hard work), even when the brief calls it a routine daily pass within its caps. Such a session acts on its own, with no one reading along, yet a scheduled outreach pass read as routine work and ran at `medium` on about a quarter of its runs. The session's brief now carries one line about this; a subagent's brief, a message and a notification are read exactly as before.

## [1.20.6] — 2026-12-05

- On Opus 5 (and Sonnet 5 or Haiku 5, where you list them in `models`), effort is one setting of the whole request, not of each message: Effort Pilot now stands aside there from the first request and leaves your own effort alone, instead of standing aside only after its first switch had rewritten the conversation's prompt cache. Opus 5.5, Sonnet 5.5, Haiku 5.5 and Fable 5.1 and later take effort per message, and the pilot steers them as before.

## [1.20.5] — 2026-12-04

- A request mid-turn to think it all through, with no level named, no longer puts the turn on max: the work goes on at its own effort. Naming a level ("do it on high") still sets it.

## [1.20.4] — 2026-12-03

- Internal: the report's fell-short count no longer carries a fallback for records written before 1.0.0; no change in what it shows.

## [1.20.3] — 2026-12-01

- `/effort-pilot off` (and `shadow`) now holds over an in-process `/resume`, and so does a model you asked for in words. Claude Code starts the conversation you open, or come back to, with none of Effort Pilot's state, and only `/clear` carried these over: after `/resume` the pilot was on again and set the effort, and your requests went back on the session's own model, though the switch line said the model "holds until Claude Code restarts". `/branch`, and a `/resume` of the conversation you are in, lost them the same way. All of these now carry them as `/clear` does, and the last thing you said wins, in whichever conversation you said it. After a `/resume` the status line can show, until your first message, what still holds (shadow mode, the model you asked for, or why the pilot stands aside), where 1.20.2 showed nothing; it never shows the effort of the conversation you left. In plan mode it may stay empty until that message. A model asked for the planning holds like any other. The model you asked for is kept, but takes effect only while the session is on a model Effort Pilot steers: if Claude Code puts the session on another one when you resume a conversation (Haiku, say), your requests go on that. A new process (`--resume`) still starts with the pilot on, on the session's own model.

## [1.20.2] — 2026-12-01

- An in-process `/resume` no longer carries the conversation you left into the one you open. Claude Code goes on in the same process there, and some of what Effort Pilot knew stayed with the process. The status line kept showing the old conversation's effort ("effort: max · you asked") until your next message; it now shows nothing until then, as after `--resume`. An effort set with `/effort` and not yet used went on the first message of the other conversation; it now ends with the conversation it was set in (Claude Code's own effort setting stays as you set it). The work under way in the conversation you open still comes back, with its effort. `/branch` goes on as the same conversation: the status line and an effort set by hand stay. `/clear` keeps an effort set by hand, as before. After `/clear` too the status line no longer shows the effort of the conversation that ended: until your first message it shows only what still holds (an effort set by hand, plan mode, shadow mode, a model you asked for, or why the pilot stands aside), else nothing.
- A line the agent is given once a conversation (why no model is switched on a model Effort Pilot does not steer, the model a plan will be built on, the test stage in full) is now given again after an in-process `/resume`, and the last two after `/clear` too: the agent in that conversation had not read them, and where both conversations held the same, it was told nothing or only reminded.

## [1.20.1] — 2026-12-01

- An in-process `/resume` no longer makes Effort Pilot stand aside. To find models where a switch of effort costs the prompt cache, it compares each request with the one before it. After a turn at another effort, `/resume` to a longer conversation compared the first request there with the last one of the conversation you left, which has a cache of its own. That could read as a rewritten cache, and the pilot then left your own effort on that model until Claude Code was closed ("off on claude-opus-5-5"). Requests of two conversations are no longer compared. A rewrite within one conversation is still caught, and `/clear` works as before.
- After an approved plan, the work under way now begins with the plan itself, as you approved it (with your edits, if you edited it). It used to begin with Claude Code's approval message: its opening words and the plan file's path took part of the 600 characters kept, so the classifier read less of the plan, and that path was kept too. This also corrects the 1.20.0 note below: what is kept is the first 600 characters of the message that began the work, or, after an approved plan, of the plan (in 1.20.0, of the approval message).

## [1.20.0] — 2026-12-01

- The work under way now comes back with a resumed session. Say you asked for a task "at max effort", closed Claude Code, and came back with `--resume` or `/resume`: each resume was a new process that knew no work, so it guessed it from the session's last messages with one Haiku call, and what the guess missed was lost. By the second resume "and a unit test for it" ran at `medium`. The same loss hit an effort set with `/effort`, the effort or model named for the build of a plan, a test stage, and an approved plan's build (which could rise to the hard-build effort). Effort Pilot now keeps the work under way with the conversation: a resume or a fork (`--fork-session`) brings it back, with no call to guess it; a rewind (`/rewind`) puts back the work that was under way there; `/clear` starts without one, as before. What is kept is small (the kind of work, its effort, what you asked for, and the first 600 characters of the message that began it), lies in the session's own transcript, which already holds that message, and is checked when it comes back: anything that does not hold up is treated as no work known. Off and shadow mode and a model you asked for in words are not kept, as before: a new process starts with the pilot on, on the session's own model. Needs Claude Code 2.1.333; on an older one, and in a session begun before this version, the work is guessed from the last messages, as before.
- The first message after `/clear` now goes as a fresh start. Claude Code records `/clear`, and any command it runs itself before your first message (`/effort`, `/model`, `/compact`, a plugin's own command), as rows of the conversation, and Effort Pilot took them for your request: one Haiku call was spent naming the work under way, and that work became small talk about the command. Such a record is now no message; with nothing else said there is no call and no work under way. A skill or a prompt command you typed is your request, as before.
- A subagent whose own definition picks a model Effort Pilot does not manage (the built-in web-fetch agent runs on Haiku) no longer shows an effort the pilot never set. Its description said "effort high" while it ran at its own effort, and a Haiku call was spent on reading its brief each time. Claude Code does not say at the start which model a definition picks, so the pilot now learns it from the type's first run in the session: the next ones get no label and no call, and the transcript line still says what they ran at. A type seen on a managed model again is steered from its next start, and a call that names a model is steered by that model, as before.

## [1.19.0] — 2026-11-22

- Setting the effort by hand no longer switches Effort Pilot off. `/effort high`, typed or run by a plugin (an effort picker in the prompt line, say), paused the pilot for the rest of the session: it set no effort and switched no model asked for in words until `/effort-pilot on`, so one click on a picker's effort turned it off. Now `/effort <level>` means what naming the level in words means. The work under way takes it at once (the status line, the band and what other plugins show say so), the next message you send goes at it unless that message names an effort of its own, its follow-ups keep it, and a new task goes back to the pilot's pick. In plan mode it is the planning's effort. Such turns are never control turns when measuring. `/effort auto` hands the effort back to the pilot now, as before; `/effort-pilot off` is still the one way to switch the pilot off.
- Switching the model by hand (`/model`, typed or from a picker) keeps the pilot on, as before: it ends a model you asked for in words, and the pilot goes on setting the effort on the new model. Now covered by tests.

## [1.18.1] — 2026-11-20

- A question or a remark in the middle of a build now keeps the build's effort. Say a plan was just approved and the build runs at `medium`, and you add "by the way, we never said: the project uses our usual stack", or ask "which port does the old service run on?". Such a message could read as a question or a side remark and run at `low`, while the agent took the new requirement into the build, or answered and went on building, in that same turn. Now, while a build or a fix is the work under way, anything the classifier reads as a question, a remark or a side question (about the build or not) goes at the build's effort, and the build stays the work under way. Only a new task moves off it: a tiny request of its own ("fix the typo in the README title") still goes at `low`, and other new work at its own effort. Reverses the rule, in place since 1.0 and kept in 1.3.1, that a question about the build runs at the talk effort because answering it builds nothing. A question about a plan or an analysis still goes at `low`, as before. The classifier is unchanged.
- The build of a plan stays at the build effort through its follow-ups. A requirement added right after an approved plan ("by the way, the project uses our standard stack") could read as a hard build step and raise the build to the hard-build effort (`high` by default), and every later turn of that build, a plain question too, went on at `high`; an approved plan's build never runs at the hard-build effort. Now, while the work under way is the build of a plan (approved, or built after one asked for in chat), a build or fix step that continues it keeps the build's effort. A new task, an analysis, or an effort you name still sets its own.
- A message typed while planning is now read against the plan you started. When you switched to plan mode (Shift+Tab) and typed your request, and the classifier read it as a follow-up of the work before it, the plan kept that older work's opening message as its own: a message typed later in plan mode, or right after the plan, was then read against work that was no longer under way. The plan now begins with the prompt it started with.
- The line after an approved plan, or plan mode entered mid-turn, now says what is true: "reasoning effort goes to medium from the next message". Claude Code sends a new effort only with new input, and the line itself goes out as a system note, so the rest of that turn stays at the effort it had; the line used to say the effort "is now" the new one. A model the switch moves to (a plan-mode or build model) takes over at once, as before.
- The README's first image no longer shows a question about the work at `low` right after a build; its last step is now a tiny task of its own.

## [1.18.0] — 2026-11-19

- A build on a model you picked with `/model` now says so, with or without a plan before it. Say you typed `/model fable` for a heavy review (Claude Code keeps it as your default for new sessions), set no `planModeModel`, and later asked for a change. Effort Pilot rightly switches no model you picked yourself, so the build went on Fable, with no word, where you may have expected it on Opus. Now, the first time a build or a fix starts in a conversation on a session model of another family than the default build model (the first model Effort Pilot steers, `opus` by default), a toast reads "building on claude-fable-5-2, your /model choice", and the agent and the transcript get a line naming the build effort, the `/model` that builds on the default model (e.g. `/model opus`), and that a model named for the build in your message wins. Once a conversation (a `/clear` starts a new one). The model is still never switched. Nothing is said on the default build model's family, when a model you named for the build takes over, with the pilot off, in shadow mode, paused by `/effort`, for notifications, or in a headless session run as an agent. The 1.17.0 line for a session also on the plan-mode model is unchanged.

## [1.17.0] — 2026-11-18

- A build on the session's own model, when that model is also the plan-mode model, now says so. With `planModeModel` set to, say, Fable, and the session itself on Fable (a `/model fable` choice, which Claude Code keeps for new sessions), Effort Pilot rightly switches no model: plan mode already runs on Fable. But once the plan was approved, or you left plan mode and said build it (or, with `planModelForPlans` on, built a plan asked for outside plan mode), the build went on Fable too, with no word, where you may have expected "plan on Fable, build on Opus". Now, the first time a build follows a plan in a conversation, a toast reads "building on claude-fable-5-2, your /model choice (also the plan-mode model)", and the agent and the transcript get a line naming the build effort and the `/model` that builds on another model (the first other family Effort Pilot steers, e.g. `/model opus`). The model is still never switched: your `/model` choice stands. Nothing is said when a model you named for the build takes over, with the pilot off, in shadow mode, paused by `/effort`, or in a headless session run as an agent.

## [1.16.0] — 2026-11-17

- A session that runs an older Effort Pilot than the one installed now says so. After `claude plugin update`, a session already open keeps the code it loaded until `/reload-plugins`, and nothing told you: a fix you had installed did not reach the session you were working in. On your next message (checked at most once every five minutes) a toast reads "Effort Pilot 1.16.0 is installed; this session still runs 1.15.0. Type /reload-plugins to use it.", once per newer version. It reads Claude Code's own install record; nothing shows for a plugin loaded with `--plugin-dir`, in headless runs, or when the record is missing or unreadable.
- Notices meant for you now show on screen. The line about a test stage read from your message, the line about the model a plan will be built on, and the shadow-mode line were written as transcript notes, which the default view does not draw (only the verbose view, or ctrl+o, showed them). Each now also shows as a toast; the transcript notes stay.
- "Run it again" is read as an order to act. A message such as "Run it again, the provider asked for a verification and I was away" could read as a remark and run at `low`, while the agent had to find what to restart and how. "run it again" now sits with the other orders (start it, test it now, deploy…) that go as a build or a fix. Checked on the labelled message set before and after: no field got worse.

## [1.15.0] — 2026-11-17

- A message that says the work went wrong, asked only as questions, now runs as a fix. A session that opens with "What is this? It posts the same text five times. Did you even test it?", or such a question right after a side question, could read as a plain question and run at `low`, while the agent had to dig through logs and code to find what broke. When the classifier reads that the work fell short but sees only a question, and no build, plan or analysis is under way to redo, the turn now goes as a fix at the hard-build effort (`high` by default). Under a build, a plan or an analysis it keeps that work's effort, as before. An effort you name still wins, and a question that does not say anything went wrong still goes at `low`. The classifier is unchanged.
- A plan and its build asked for in one message now move to the build once the agent starts building. "Plan the CSV export for the reports page, then implement it" ran planning at `high` (on the plan model, with `planModelForPlans` on), and then the agent loaded a skill to carry the plan out in the same turn, with no new message from you: the whole build stayed at the plan's effort, on the plan's model. Now, while a plan is the work under way outside plan mode, a skill the agent loads is read by the classifier (one call). A skill that carries the plan out (`implement-plan`, `executing-plans`, a test-driven development skill) sets what an approved plan sets: the build effort (`medium` by default, or the one you named for the build), back on the session's own model or the one you named for the build, from the very next request, with the same line and toast ("back on the session's model at medium for the build"). A skill that writes, reviews or researches the plan changes nothing, nor does a read that fails. Subagents' skills and plan mode are left alone: leaving plan mode already sets the build.

## [1.14.1] — 2026-11-16

- A model or effort you name for something the work builds is no longer pressed on the agent as its own test stage. "Set up a nightly job that runs the test suite with Haiku at low effort" could be read as a test stage on Haiku at `low`, and the agent was then told to run its own testing and review there, with a reminder on every build turn. The line the agent gets now says the plugin read a test stage from your message, and that if you named that model or level for something the work builds or sets up (a job, a script, a setting, an API call) rather than for testing the work, it ignores the line; the reminder carries the same words in short. The agent reads your message, so it tells the two apart. The notice you see now says what was read ("read a test stage on haiku at low in your message") instead of stating it as your request. The classifier is unchanged.

## [1.14.0] — 2026-11-16

- A third stage you can name in words: testing. "Plan on Fable at high, build on Opus at medium, test on Haiku at low: add pagination to the users endpoint" now sets the whole pipeline in one message, typed or dictated, in any language. Planning and building switch the main loop's model as before. The test stage does not: once building has started (the plan approved, "go", or a build from the start), the agent is told to run testing, checking and review in a subagent on the model you named, at the effort you named, and a notice says so. A subagent starts with a small, fresh context, so the test stage costs no extra request without the prompt cache, where switching the main loop's model costs one. When the agent starts a subagent on that model and its call names no effort, the effort you named for testing goes on that subagent's requests, on Sonnet and Haiku too; its description shows it (`· effort low`). The band and the status line show the stage held (`test: haiku·low`). "And test it on Haiku" said later, at the prompt or while the agent works, adds the stage to the work under way; a new task drops it. A sentence you ask the agent to write (into the README, a commit message) still sets nothing.
- Plan, build and test may each name Opus, Sonnet, Haiku or Fable. On a model Effort Pilot does not manage (Sonnet and Haiku by default) it sets no effort of its own: the effort you named for that stage holds, and with none named your own effort goes.
- The classifier reads two more fields for this (`testModel`, `test`), only on your own messages, and only reads a message again when it names a stage, model or level, as before.

## [1.13.1] — 2026-11-16

- In a run with no one at the prompt (`claude -p`, the Agent SDK, with the `headless` setting on), a message the classifier gives no answer for (a timeout, an outage, a reply it cannot read) is now read once more before the turn runs at the run's own effort. Before, a timeout on the run's first message left the work under way unknown for the whole run: every later notification (a background task finished, a scheduled prompt fired) was routed on its own, so a test run finishing in the middle of a build could go at `low`. The second read uses the same prompt, model and time limit, and happens only after a miss. Interactive sessions are unchanged: one read, so you never wait twice on an outage.

## [1.13.0] — 2026-11-15

- A new setting, `planModelForPlans` (off by default): with `planModeModel` set, a plan you ask for outside plan mode also goes on that model, at the plan effort. "Plan the CSV export for the reports page", or a planning slash command such as `/create-plan …`, now runs on the plan model (say Fable) without plan mode and without naming the model each time. The model follows the work under way, not each message: a side question, a question about the plan or pushback on it ("no, the export goes inside the existing job") stays on the plan model with no new switch, only at its own effort as before. Once building starts ("looks good, build it"), or you start other work, your requests go back on the session's own model, the build at the build effort. A line and a toast say each switch ("planning on fable at high", "back on the session's model at medium for the build"), the status line and the band name the model, and the turn is recorded on the model its requests went on. A model you name in words still wins over the setting, subagents keep their own model, and plan mode works as before. Each switch costs one request that re-reads the conversation without the prompt cache. Off: only plan mode switches the model, as before.

## [1.12.7] — 2026-11-15

- A subagent your agent starts at a named effort now keeps it when the agent sends it a follow-up message. When an Agent call names its effort (say `medium`), the pilot leaves that subagent alone; but when the agent later woke the same subagent with a message ("QA returned FIX: the list can grow past its cap."), that message was read as a fresh brief and the pilot set its own effort over the one the call asked for. A woken subagent now goes on at the call's effort, with no classifier call. A subagent started without a named effort is still read from its brief and set by the pilot when woken, as before.

## [1.12.6] — 2026-11-14

- Pushing back on a build now keeps the build's effort. When the agent is implementing or fixing something and your next message says it fell short ("I did not ask you to change that", "what did you do? two tests fail now"), that turn undoes or redoes the work at the build's effort. Before, such a message could read as a question about the build and go at the light effort (`low`). A plain question about the build still goes at `low`.

## [1.12.5] — 2026-11-12

- Pushing back on a plan now keeps the plan's effort. When the work under way is a plan you asked for in chat and your next message says it missed the point ("no, you misunderstood: I want it inside the existing job"), that turn reworks the plan at the plan effort (`high` by default). Before, such a message could read as carrying the plan out and go at the build effort (`medium`). A go-ahead ("looks good, build it") still goes at the build effort, and nothing changes while an analysis is under way.

## [1.12.4] — 2026-11-11

- Tests only, no change to the plugin: each test now gets 30 seconds instead of the test kit's 5-second default, so the suite holds on a heavily loaded machine. A test that sets its own timeout keeps it.

## [1.12.3] — 2026-11-11

- A switch of model typed while the agent works now reaches the model with your message itself. Since 1.12.2 its line went with the next tool result, so a reply that ran no tool first could still say it cannot switch, though the request already went on the model you named. The message is now read when you send it: the switch is made then and its line goes with the message. Reading it takes a second or two before the message is queued; if the agent's next request starts in that time, the message reaches the model one request later, as it would have if typed a moment later.
- A reminder of something the agent was told to do and did not ("you did not open X either") reads again as the work falling short. Since 1.12.2 such a message could read as a new request, which left it out of the report's fell-short rate. Effort was never affected.

## [1.12.2] — 2026-11-11

- Text you ask the agent to write is no longer read as an ask. A sentence you dictate or quote for a file, the README, docs, a commit message, release notes, an issue or a reply to post ("in the README, replace the example with: plan this on Fable at high, then build on Opus at medium") used to switch the model, and could set the effort, because it names a model and a level. Such text is now the content to write: it switches no model and asks for no level, quoted or not. A model or level you name for the agent's own work beside such an edit still counts ("plan this on Fable at high, then edit the README").
- When one of the two reads of a message names a model and the other names none, a third read now decides; it used to take the model at once. A single misread no longer switches you to a model you only wrote about, and a plan model one read misses is still taken when the third read names it. With no third answer (a timeout), the model one read named still stands.
- Where Effort Pilot switches no model you name in words, the model is now told why, once, so it neither promises a switch nor says it cannot switch without the reason: with the effort set by hand (`/effort high`, until `/effort-pilot on` or `/effort auto`), on a model the pilot does not steer (Sonnet and Haiku by default), and on one where it stands aside (effort is one setting of the whole request there). The line says that `/model` switches the model.
- A switch of model typed while the agent works, or named in a slash command's arguments, now reaches the model too. Mid-turn, its line goes with the next tool result the model reads; with a slash command, with the command's prompt. Both used to show only a notice to you, so the model could still say it cannot switch.

## [1.12.1] — 2026-11-11

- When you switch the model in words, a toast now says so: it names where your requests go and at what effort ("Effort Pilot: now on sonnet at low", "Effort Pilot: back on claude-opus-5-5 at high"). It is the only toast for that message: the effort toast no longer fires beside it, which used to show an effort change and say nothing of the model. A model the API refuses now gets a toast too, beside its line and the status line.
- The model now knows which model it runs on after a switch. Claude Code's system prompt still names the session's own model, so the line given to the model with your message used to leave it with two claims, and asked "which model are you?" it could name the wrong one. The line now says this turn already runs on the model you named, whatever the system prompt says. Every later turn on another model than the session's (one you named, or `planModeModel` in plan mode) gets one short line saying so; a turn without one runs on the session's model. A plan's build model is still said to take over only when building starts.
- The lines now say only what is true. Going back with an effort named ("back to Opus at high") says the effort was your ask, and so does a switch with one. A switch with no effort named says it goes at your own effort. The line said the model holds "for this session"; a session resumed in a new Claude Code process starts on its own model again, so the line now says the model holds until Claude Code restarts. In shadow mode a model you name is not switched, and the line now says so instead of claiming a switch.

## [1.12.0] — 2026-11-11

- Other plugins can show the model Effort Pilot sends the main conversation's requests on, as they already show the effort it sends: a toolbar or status line that lights the session's model now lights Fable while your requests go on Fable because you asked for it in words, made a plan on it, or set it as `planModeModel`. It is published as `effectiveModel` (`{ model, source: 'asked' | 'plan' | 'setting' }`, or null while the requests go on the session's own model) beside `effective`, and follows every switch: a model you name or leave, plan mode entered or left, an approved plan's build model, `/clear`, `/effort-pilot off` or `shadow`, your own `/model`, and a model the API refuses. Both values now also match each request as it goes: a turn the pilot does not route (a command it never reads) shows the session's own model and your own effort. After `/clear`, a model you asked for shows from the new conversation's start, not only from its first prompt.
- A model you name is now read twice whenever a read names one, with or without an effort, and a model either read names is taken; two reads that name different models switch nothing. A model named with no effort used to get one read, which now and then missed the plan model beside a build model ("plan it on Fable, then implement on Sonnet"), so the planning stayed on the session's model; and a model was taken only when both reads named it.
- `/model` naming the session's own model (such as a toolbar's Opus button while your requests go on Fable) now ends a model you asked for in words, as a pick of another model does; it used to leave the requests on the asked model.

## [1.11.0] — 2026-11-10

- Name a model in words, like an effort: "switch me to Sonnet at medium", "use Fable from now on", "back to Opus". From that message on, the main conversation's requests go on that model for the rest of the session (a `/clear` too), until you name another, pick one with `/model`, or run `/effort-pilot off`. It is kept only for the session, never written to your settings. Subagents keep their own model. On a model Effort Pilot manages, the effort is picked turn by turn as usual; on one it does not (Sonnet and Haiku by default), the effort you named with the switch holds as long as the model does, and with none named your own effort stays. The status line and the band name the model, one line says where the requests now go, and turns on a model you named are recorded on it and counted as your choice (left out of the report's comparison). Talking about a model is not asking: one for a subagent, a job or another tool, in code or a setting, comparing models, or in a quote switches nothing. Like a level, a model is read twice and taken only when both reads agree.
- A model for making a plan and another for carrying it out: "plan it on Opus at xhigh, then implement on Sonnet at high". The plan model takes over at once; the build model when building starts, whether the plan is approved or you say "go" to it, with the build effort you named. A model you name for the plan wins over `planModeModel`; with none named, `planModeModel` holds in plan mode as before, and after the plan the requests go back on the model they were on.
- A model the API refuses (unknown, or not available to you) ends its turn with the error; the next turn goes back on the session's model, with a line saying so.

## [1.10.0] — 2026-11-10

- A model for plan mode: set `planModeModel` in `/config` → **effort-pilot** to an alias (`fable`, `opus`) or a full model id, and while plan mode is on the main conversation's requests go on that model, at the plan effort. Once the plan is approved, or plan mode is left, they go on the session's own model again, at the effort the pilot picks (the build effort for an approved plan). Only plan mode switches the model, never a plan the classifier reads from a message: every switch costs one request that re-reads the conversation without the prompt cache, so it follows a setting you turn on yourself. Subagents keep the model they run on. It applies while Effort Pilot is on and the session's model is one it manages; on a plan-mode model where effort is one setting of the whole request (such as Fable 5), the model still switches and your own effort is left on it. The status line and the band name the model (`effort: high plan · fable-5-2`), the line added when plan mode starts or ends mid-turn says where the requests now go, and a turn in plan mode is recorded on the model its requests went on. A switch of model is never taken for an effort switch that rewrote the cache. Empty (the default): the model is never changed, as before.
- The first prompt after you leave plan mode with Shift+Tab is classified like any other. It used to run at the plan effort, with the band still saying `plan mode … until you leave it`, until the prompt after it.

## [1.9.0] — 2026-11-10

- Plans and plan mode now run at `high` by default instead of `xhigh`: the same depth as leaving effort on `high`, at less cost and time per planning turn. If you prefer the deeper plans, set `planEffort` to `xhigh` (or `max`) in `/config` → **effort-pilot**; a value you saved yourself is kept. Asking for a level in words ("plan it on xhigh") and `ultrathink` work as before.

## [1.8.2] — 2026-11-10

- A level you name for another AI or tool to run at ("have Codex write the articles at high effort") is no longer taken as the effort you asked Claude to think at. It was read as your ask, and since an asked level holds for the whole piece of work, the plan it came with and the turns after it ran at that level. Such a level now counts as a setting, like a level named as a default or a rule; a level you name for Claude's own work holds as before.

## [1.8.1] — 2026-11-09

- A turn the classifier gives no answer for (a timeout, an outage) runs at your own effort instead of the effort the turn before it picked: a hard request right after a light chat turn no longer goes at `low`. The status line says `effort: your own · the classifier gave no answer`, and the band shows your own effort with the same reason. It holds for that turn only; the next turn is classified as usual. Such a turn is not recorded. A turn in plan mode, and a message typed mid-turn, work as before; a notification that arrives during work under way still goes at that work's effort.
- The report no longer compares plan-mode turns. Plan mode never runs a control turn, so its turns filled the pilot side of the plan phase against only the plan requests made outside plan mode. A turn in plan mode is now recorded with `planMode: true` and counted as not compared. Records written before this release cannot be told apart and still count until they age out (90 days); `/effort-pilot reset` clears them.
- Each model is priced at its own rate in the report: Fable 5.2, Fable 5.1, Fable 5, Opus 5.5 and Opus 5 by Anthropic's current price list, where every Fable model used to be priced as Fable 5.1 and every other model as Opus 5.5. A version not on the list takes its family's newest price.

## [1.8.0] — 2026-11-09

- Subagents are no longer sent at `high` for work that does not need it. A brief that finds, maps or lists code, collects facts or makes an inventory is light work, however thorough it asks the agent to be; `high` goes to briefs that ask the agent itself for a conclusion: a cause, a verdict, a judgement of cases, the defects of a change, a recommendation, a design. Routine steps (commit, run the tests, the usual deploy, report back) no longer make a build hard: a fix whose cause the brief names, a scoped change, layout, copy or config goes at the build effort. Measured on a few hundred labelled real briefs: work that needs only `medium` was recognised in 47% of reads instead of 37%, with `high` work missed about as rarely as before.
- A long brief is read up to 12,000 characters instead of 4,000, so a scheduled job's session is classified with its check's output in view.

## [1.7.2] — 2026-11-09

- An effort level the classifier reads from your message is read twice, and only a level both reads agree on is taken: the lower one, or none when only one read names a level. Now and then the classifier read a level you never named (such as `max` from "think it through well"), and since an asked level holds for the whole piece of work, one misread could run several turns at `max`. A level you really name is read the same both times and holds as before; if the second read gets no answer, the first stands. The extra Haiku call happens only on a turn whose first read names a level (or takes one back), so most turns still make one call.

## [1.7.1] — 2026-11-07

- A steered subagent woken again after `/reload-plugins` (or after the plugin was turned on mid-run) keeps the effort it runs at. The pilot had forgotten its brief, so it read the message that woke the agent, such as a background task's notification, as the whole brief and could lower the rest of a hard build. It now leaves such a run at its own effort; its transcript line says `left as is: resumed before the pilot saw its brief`. The same holds for an agent whose brief got no classifier answer at its first spawn: when it is woken again, it stays at its own effort.

## [1.7.0] — 2026-11-07

- You see the effort of every subagent. Where it is known at spawn (set by the pilot, named in the Agent call, or `CLAUDE_CODE_SUBAGENT_EFFORT`), the agent's description ends in `· effort <level>`: it shows in the agents panel and in the agent's "finished" line. Where it is known only at the agent's first request (an agent running at the effort its own definition sets, a control run, a model the pilot does not manage, an agent started by another subagent), one dim line in the transcript says it, e.g. `effort-pilot: reviewer «Check the login flow» — effort high (its own)`. One line per agent run, not sent to the model.
- The band and `/effort-pilot stats` show each subagent's real level and who set it (`high (own)`, `low (call)`, `med (not managed)`) instead of "its own"; the band lists the agents running, then the most recent finished ones.
- A subagent's brief can no longer raise its effort as if you had asked for a level: the classifier sometimes read a brief such as "thoroughness: very thorough" as an ask for `max`. A brief now sets the effort by the kind of work only; to name a level for a subagent, use the Agent call's effort.

## [1.6.1] — 2026-11-07

- A test for the report pane's per-agent groups. No change in behaviour.

## [1.6.0] — 2026-11-07

- Your own and plugin agents can be steered too. A new option, `agents`, lists agent types the pilot sets by their brief, like the built-in ones, even when the agent's file declares an effort: a plugin's agent (`lab:builder`), every agent of a plugin (`lab:*`), your own or a project's agent by its name (`reviewer`), or `*` for every agent that is not built in. Empty by default: nothing changes until you list one. An effort named in the Agent call, `CLAUDE_CODE_SUBAGENT_EFFORT`, a number budget and a model the pilot does not manage still win; forks, teammates and workflow agents are left alone.
- A headless session started as an agent (`claude -p --agent <type>`) with `headless` on reads its first prompt as that agent's brief: never below the build effort. The agent is detected from Claude Code; a launcher can name it with the new `sessionAgent` option. If you already run `headless` with `--agent`, your first prompt is now read as a brief.
- Records of these runs carry `agent` and `via` (`listed` for a listed subagent, `session` for a headless agent session), and the report has its own groups per agent type, pilot against control.
- A fresh session no longer stops steering on a false cache alarm: Claude Code re-sends part of the first request on the second, which the cache check took for a rewrite caused by the effort switch.

## [1.5.3] — 2026-11-07

- In plan mode, an effort you ask for in the prompt ("plan it on max") now shows as asked on the band and the status line, and the turn is recorded as asked, so the report keeps it out of its comparisons instead of counting it as the pilot's own plan turn.
- A planned turn records the effort it actually planned at, also when the plan was approved and the build went on in the same turn. It used to record the plan setting whatever went out.

## [1.5.2] — 2026-11-06

- A subagent's hand-back (the message that returns a background agent's result) was skipped: its turn ran at whatever effort the last one had, and the report counted it as one of your prompts. It is now read like any background result: during a plan or an analysis at least `high`, otherwise at its own effort.
- The report's "fell short" counts a turn only when the very next message is yours and says it fell short. A turn followed by a notification's turn is no longer charged with a complaint you made later about other work. A subagent's run is still judged by your next message.
- With `CLAUDE_CODE_DISABLE_ULTRATHINK` set, the word `ultrathink` no longer raises the turn to `xhigh`: the classifier is told the keyword is off.

## [1.5.1] — 2026-11-05

- The report's net line no longer says the pilot pays for itself (or costs more than it saves) from the point estimate alone. While any compared phase's cost range still spans zero, it keeps the numbers and says "not clear yet", with how many compared phases are still unclear. Once every compared phase's cost verdict is clear, the sign of the saving less the classifier's cost decides, as before. The report pane says the same.

## [1.5.0] — 2026-11-05

- Notifications while work is under way are classified instead of always keeping the work's effort. An agent's result the agent only relays or hands to the next agent runs at its own effort: at least `medium`, never above the work's. The work's effort is kept when the result needs thinking (a plan, an analysis, a hard step), reports a failure, is a background command's output, or arrives in a hard build. During a plan or an analysis, a finished task's result never goes below `high`.
- A message from another Claude session is routed as a notification. It used to run at the session's own effort.
- `hard` follows what the agent itself does in the turn: briefing or relaying is not hard; a risky operation is. An order to act (deploy, push, pay, delete) is a build step, never chat. "Why is this slow", "how does it work under the hood" and "should we…" are analysis.
- A subagent brief that only finds, lists or collects runs at `medium`; one that weighs what it finds (a cause, a design, a recommendation) at the analysis effort; one that acts on the world (sends, posts, writes production data) at the hard build effort.
- Turn records keep the classifier's own pick (`pick`) and whether the work's effort was kept (`kept`).
- On a labelled set of 420 messages, turns that need `high` get it in about 84% of runs (was 76%), and turns that need less get less more often.

## [1.4.1] — 2026-11-05

- On a model the pilot does not know, a switch that rewrites the prompt cache on a short conversation is now caught, and the pilot stands aside on that model. It used to look for a cache read under half of the prompt before, which the system prompt and tools alone pass on a short conversation; it now looks at how much of that prompt was not read back.

## [1.4.0] — 2026-11-05

- `ultrathink` runs its turn at `xhigh`, as Claude Code does. The classifier used to read the keyword as asking for `max`, and the pilot then sent `max` in place of Claude Code's `xhigh`. A message that only quotes or talks about the keyword asks for nothing.
- A built-in subagent on another model than the session's is set by its brief again. Since Claude Code 2.1.317 such a subagent starts at that model's saved effort or its default, which the pilot took for an effort chosen for that agent and left alone. On the session's own model, an effort other than the session's is still the agent's own, as is a number.
- With `CLAUDE_CODE_SUBAGENT_EFFORT` set, subagents run at the effort it names: the pilot makes no classifier call for them and leaves them as they start.

## [1.3.1] — 2026-11-05

- A word to go on during a build ("done", "ok", "continue") keeps the build's effort. It used to take the talk effort, and the agent then carried on building at `low`. A question about the build still runs at the talk effort, as it builds nothing.
- A skill or prompt command you type (`/some-plugin:create-plan <what you want>`, or a built-in one such as `/init`) is classified like any typed message, from its line as typed. Typed with no request after it, it is classified by what the command says it does (its description, else the start of its instructions). It used to be skipped, so the turn ran at the effort of the turn before and its record was not marked as yours. Built-in commands that run on their own (`/clear`, `/compact`, `/model`, `/effort`, `/effort-pilot`) are still left alone, and a turn the pilot did not read is no longer recorded under the previous turn's label.

## [1.3.0] — 2026-11-04

- `/effort-pilot report` opens a pane beside the chat with charts: per phase, bars for pilot vs control (cost a turn, model time, fell short) with their 90% ranges and a verdict in words, turns by effort sent, the classifier's cost and wait, and the net. While a phase has too few turns, the pane says so and claims no verdict. A Refresh button (`r`) reads the records again. Under `claude -p`, or where no pane can be shown, the command returns the text report as before.
- "Fell short" counts fewer false failures: the classifier no longer reads a new request, a change of taste (another colour, layout or order), a decision the person makes otherwise, or a problem in something the agent did not make as a sign that the previous turn failed.

## [1.2.1] — 2026-11-04

- A plain question about a plan or an analysis (asking what was found, to explain it again, where it stands) now runs at the talk effort instead of keeping the plan's or the analysis's. Its answer is already in that work. A follow-up that needs new reasoning (a doubt, a new case), or says the work was wrong, keeps the work's effort, as does a word to go on ("continue"). The plan or analysis stays the work under way.

## [1.2.0] — 2026-11-04

- Effort Pilot stands aside where effort is one setting of the whole request, since there every switch rewrites the conversation's prompt cache: Claude 4.x and older, Fable 5 (not 5.1), sessions without an Anthropic login (Bedrock, Vertex, Foundry, a gateway), and an effort set as a number. Your own effort goes untouched, nothing is classified (no Haiku call), no control turns or records are made, and subagents keep the session's effort. The newer models with an Anthropic login (Opus 5 and 5.5, Fable 5.1) switch as before: there effort goes per message and the cache holds.
- On a model it does not know, it watches the cache: a switch that reads less than half of the prompt before it from the cache (same model, the conversation only grown, within five minutes) marks the model, and from the next request your own effort stands, for the rest of the session. One toast says so.
- The band, the status line, `/effort-pilot` and `/effort-pilot stats` say when and why it stands aside.

## [1.1.2] — 2026-11-04

- An approved plan is built at the build effort from the very next request, and plan mode entered mid-turn runs at the plan effort at once. Claude Code applies a new per-message effort only on a request with new input, and a plan's approval arrives as a tool result, so the rest of that turn used to stay at `xhigh` until your next message. The pilot now adds one short line to the conversation after the approval, which counts as new input. The "running at xhigh for now" warning is gone.

## [1.1.1] — 2026-11-04

- The first prompt after `/clear` is classified again. `/clear` starts a conversation with empty plugin state, so that prompt (and the work it started) ran at the session's own effort and left no turn record.
- `/effort-pilot off` or `shadow`, and an effort set by hand with `/effort <level>`, now last across `/clear` (one or several in a row), as Claude Code's own effort does. Before, the pilot came back at auto and overrode them. A new session still starts at auto.
- Subagent turn records (with **measure** on) mark an effort the brief asked for, so `/effort-pilot report` leaves those runs out of the comparison, as it does for the main loop.

## [1.1.0] — 2026-11-03

- Turn records (with **measure** on) move to the plugin's data folder, `~/.claude/plugins/data/effort-pilot-effort-pilot/turns/`, so uninstalling the plugin removes them (unless `--keep-data`). Records from the old folder, `~/.claude/effort-pilot/turns/`, move there on the first turn or report; the old files are left empty.
- Records are bounded: one file a day, 90 days kept, at most 90 files, each under 3 MiB.
- `/effort-pilot reset` deletes every turn record and says how many it cleared.

## [1.0.0] — 2026-11-02

First public release.

- Effort per turn from a Haiku classifier: plan `xhigh`, analyze `high`, build `medium` (`high` when hard), talk `low`.
- Follow-ups keep the effort of the work they belong to; side questions take their own.
- Efforts asked for in words, in any language; "back to auto" releases them.
- Plan mode at `xhigh`; an approved plan is built at `medium`.
- Subagents (at least `medium`) and background notifications.
- Band above the prompt, status line and toasts.
- Settings in `/config`: efforts per phase, managed models, headless runs, measuring.
- Optional measuring against `high`: cost, model time and turns that fell short, with `/effort-pilot report`.
