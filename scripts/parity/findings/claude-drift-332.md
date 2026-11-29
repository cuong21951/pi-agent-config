# claude-drift-332: 2.1.310 -> 2.1.332 terminal-UI change inventory

Method: two sources. (1) The first full suite run against `claude-2.1.332.exe` (84 cases, 17 clean) was diffed screen by screen and reduced to `sandbox/d1.compact`; every root cause in it is table A, ported in commit `25c372c` ("M14b WIP") or recorded as an exception. In `d1.compact` the `-` side is Claude 2.1.332 and the `+` side is pi before the port. (2) Claude's own `CHANGELOG.md` (versions 2.1.311 to 2.1.332, lines 3-2471 of `sandbox/CHANGELOG.md`) filtered by hand for items that touch something pi draws; table B lists those that no suite case exercises. Table B is changelog text only: no bundle string was checked for it (`ctx.py claude-2.1.332.exe '<regex>'` is the check to run before porting a row), and the VSCode, Claude Tag, Slack, cloud, self-hosted, login, SDK-only, managed-settings, Bedrock and Vertex items were skipped. 2.1.311-2.1.325 are covered by the changelog only; no capture of those versions exists. Verdicts: `ported` = pi changed in `25c372c` and the case is expected clean on the next run; `exception` = recorded in README under Not matched; `open` = in `d1.compact`, not addressed by `25c372c`.

## A. Measured and ported

| # | What Claude 2.1.332 draws | Cases (`d1.compact`) | Where pi draws it | Verdict |
| --- | --- | --- | --- | --- |
| 1 | Mode row ends `· esc to interrupt` (grey `999999`) while a turn runs, after `/tasks to see subagents` when that shows | agent finished, bash-no-thinking, interrupt, m4b-queued-message, m6a-ctrlb, m6j-interrupt-queued, parallel-calls, screen-newmsg, screen-resize-tool, slow-search, spinner-states, stream-lines | `extensions/claude-footer/index.ts` `trailingHints`, `INTERRUPT_HINT`, busy flag from `agent_start`/`agent_end` | ported |
| 2 | Mode row ends `· ↓ to manage` while a shell or the agents list is up; `· enter to view tasks` when the shells pill is focused | agent waiting, m6a-bg, m6a-ctrlb, m6a-details closed/focus, m6a-sendnow, m6a-stop, m6a-timeout, m6f-view view-done/view-nosel, m6g-stop | `claude-footer/index.ts` `MANAGE_HINT`, `VIEW_TASKS_HINT`, `FOCUSED_PILL` | ported |
| 3 | `· ← for agents` after `1 shell` (m6a-bg, m6a-stop, m6g-sendrun, m6g-stop end) | same cases | none: counts other Claude sessions; diff.py pattern now stops before `· ↓ to manage` | exception (README Not matched, `· ← N agents`) |
| 4 | A permission or question dialog sits on the bottom rows, its hint row (`Esc to cancel · Tab to amend`, `Enter to select · ↑/↓ to navigate · Esc to cancel`, `… ctrl+g to edit in Notepad …`) in the prompt region, not under the transcript | m2-edit-permission asking, permission asking, plan dialog, question asking, question-afk asking/countdown, question-chat asking/chat-focused, question-multi q1/q2/q2-checked/review | `extensions/claude-bottom-input/index.ts` `resolvePad` (pad = every row the transcript and dialog leave free); the fullscreen stack-entry switch (`dockFullscreen`, `inlineDialog`) is gone | ported |
| 5 | Question review step has no `Ready to submit your answers?` row and `2. Cancel` sits in the prompt region | question-multi review | `patches/rpiv-ask-user-question.patch` (`SubmitTabStrategy`, residual spacer rows removed) | ported |
| 6 | Result rows without `User`: `● Answered Claude's questions:`, `● Declined to answer Claude's questions:`, `● Approved Claude's plan`, and `  ⎿  Plan saved to: <path> · /plan to edit` wrapped at the terminal width | question, question-multi, question-chat, plan | `patches/rpiv-ask-user-question.patch` (`answeredRows`); `extensions/claude-modes/dialog.ts` `approvedRows` (wraps with `wrapTextWithAnsi`); diff.py `rejoined`/`PLAN_WRAPS` joins a wrapped pair before comparing | ported |
| 7 | Plan file `<slug>-of-<session id>.md`, prompt part cut at 30 characters | plan | `extensions/claude-modes/modes.ts` `planSlug`, `extensions/claude-modes/index.ts` `fileOf` | ported |
| 8 | No `✻ … · done` line after a turn that ended in an API error or at a refused tool call (`STOP what you are doing and wait…`) | error-replay, error-width-replay, m2-permission-decline, m4d-decline-edit | `extensions/claude-working/index.ts` `stopped`, `silentDoneIds` (also hides the done row of a resumed session) | ported |
| 9 | Settled group sentence for a refused call: `did not run 1 call` + the command under an elbow; for an interrupted one `no result recorded for 1 call` + the command; `· 1 failed` after the sentence (grey dot, red count) | m2-permission-decline, interrupt, m6j-interrupt-queued; m4d-bash-rows, m5a-parallel-fail, m6a-timeout, mcp, shell-credit-replay, task | `extensions/claude-tools/rows.ts` `cut`, `cutRows`, `failedRow`, `aborted`/`declined` sets | ported |
| 10 | A classified bash call (ls, cat) in a settled group earns no `ran 1 shell command` credit | plan, shell-credit-replay | `claude-tools/rows.ts` `shellCount`; `scripts/parity/replays/shell-credit.jsonl` | ported |
| 11 | `  ⎿  Rejected update to <path>` (no `User`), no done line after it | m4d-decline-edit, m2-permission-decline | `extensions/claude-tools/format.ts` declined row | ported |
| 12 | Failed edit row `Couldn't edit file` (was `Error editing file`) | edit-create-replay | `claude-tools/format.ts` | ported |
| 13 | ctrl+o Bash result ends `⎿  … more output (57.5KB in all) saved to ~\…\tool-results\<id>.txt` when the output file exceeds Claude's cut | m4d-bash-rows | `extensions/intent-tools/render.ts` `moreOutputNote`, `intent-tools/index.ts` | ported |
| 14 | `Shell cwd was reset to <dir>` rows when the work dir sits under `%TEMP%` (Git Bash sees `/tmp`) | m13-bang, m4c-long-line, m4d-bash-rows, m5a-parallel-fail | harness: suite default `--out` is now `~/.pi/sandbox/out/suite` (`scripts/parity/suite.py`) | ported (harness) |
| 15 | ctrl+o hint row reads `↑/↓ to scroll` (was `↑↓ scroll`) | m4c-long-line, m4d-bash-rows, m5a-parallel-fail, m6a-bg ctrlo, thinking-md-replay | `claude-footer/index.ts` `TRANSCRIPT_KEYS` | ported |
| 16 | `esc again to clear` lower-case | m10-multiline-hint, m4a-keys esc1 | `extensions/claude-keys/index.ts` `ESC_NOTICE` | ported |
| 17 | `  ⎿  Queued · ctrl+x ctrl+s to send now` | m4b-queued-message, m6j-interrupt-queued | `patches/pi-coding-agent.patch.mjs` (queued build, `__claudeQueuedBuild`) | ported |
| 18 | `paste again to expand` replaces the mode row only while the `[Pasted text #N]` placeholder is still in the box | m15-paste final/cleared/deleted-last | `patches/pi-coding-agent.patch.mjs` `claudeFooterNotice` | ported |
| 19 | Exit notice `Press Ctrl-C again to exit` replaces only the mode row; the status row (`[PONYTAIL] · … · ctx N%`) stays | m4a-exit armed, m4a-keys ctrlc-text/ctrld | `patches/pi-coding-agent.patch.mjs` `claudeFooterRows` (row 1 only) | ported |
| 20 | Placeholder `Try "edit <file> to…"` uses the `…` character | m4a-keys (six snapshots show the `Try` block on pi's side only) | `extensions/claude-input/index.ts` `examples`; diff.py `PLACEHOLDER` accepts `…`. The mechanism behind the six one-sided snapshots was not re-derived | ported (unconfirmed) |
| 21 | Bang mode: status row `[PONYTAIL] · … · ctx 0%` stays under the box | m13-bang typed | `claude-footer/index.ts` `bangTyped` branch | ported |
| 22 | `100% context used` / `N% context used` in `999999` on a model without a model-default auto-compact window (Haiku 4.5, Opus 4.5, Sonnet 4.5), `N% until auto-compact` on the others | m5b-context-low-replay | `extensions/claude-context/index.ts` `contextLow`, `windowEnforced`, `contextUsedText` | ported |
| 23 | Retry row `✻ API error · retrying in Ns · attempt 1/10`, `retrying…` at 0 s (the scenario's `until` was `Retrying in`, so its snapshot came late and showed Claude's finished turn) | retry-live | `extensions/claude-working/index.ts` `retryLine`; `scenarios/retry-live.json` waits for `retrying` | ported |
| 24 | Selected row in the agents list: `❯` in `99ccff`; `enter to view · x to stop` lower-case; viewed row `●` bold `3399ff`; `↑/↓ to select · enter to view` | agent select-agent/select-main, m6f-view back-main/sel-agent/sel-main/view/view-up/view-nosel | `patches/pi-subagents.patch` (`fleetRowLine`, `fleetMainLine`, hint at `src/ui/fleet-list.ts`), `patches/pi-subagents.selftest.ts` | ported |
| 25 | `  ⎿  Viewing agent` row, and the agent card in `/tasks`: bold description as title, subtitle `✔ Completed · <type> · Ns · N tokens · N tools · <model>` (a running agent: the facts alone, then a `Progress` list with `›` on the last call), `Prompt` capped at 300 characters, hint `← to go back · [x to stop · ]f to foreground · Enter/Space to close · Esc to close` in italic | m6f-view final/done/tasks | `extensions/claude-tasks/index.ts` `viewingRows`, `detailRows` | ported |
| 26 | Stopped background agent keeps its row `◯ type  desc  stopped · Ns · ↓ N tokens`; the turn that ends after `TaskStop` draws the done line (not `Waiting for 1 background agent`) and the stop notification starts its own turn | m6g-stop final/end | `patches/pi-subagents.patch` fleet list (`stopped`), `stillRunningInBackground` (`stopped` no longer counts); `patches/pi-subagents.selftest.ts` | ported |
| 27 | Finished agent row `⎿  Done (1 tool use · 15 tokens)`: tool uses and tokens only above 0, duration only from 1 s; `1 of 2 agents finished` with `⎿  Failed` for a killed one | m6g-nofork, m6g-cap | `patches/pi-subagents.patch` (completed branch of the Agent result renderer; `notificationStatus`) | ported |
| 28 | Subagent model-facing text: queued-message note (`Sending this moved nothing it is running to the background just now …`), `<note>` and `<summary>` wording of the task notification, `ListAgents` `cursor` parameter, no `; there is no separate address syntax`, `feature flag` (not `GrowthBook gate`) in the Agent examples, `<tools-used-before-summary>` line in the hand-back, coordinator message without `<system-reminder>` wrapper, private-information bullet in the subagent system prompt | m6g-sendrun, m6g-nest, m6g-nofork, m6g-types | `patches/pi-subagents.patch`; `reqdiff.py` normalisers (`<total_tokens>`, bullet anchor) | ported |
| 29 | Fable 5.2 in the model list (`max_tokens` 128000) | m6g-fable | `scripts/parity/mock.py` catalogue | ported (harness) |
| 30 | Shell details card: `99ccff` rule, bold `99ccff` title (the description), grey `shell` subtitle, `Status:` value in the default colour (pi `00cccc`), heading `Output` (no colon) over a boxed tail of the last 10 non-empty lines and `Showing 10 lines`, hint `← to go back · x to stop · Enter/Space to close · Esc to close` | m6a-details | `extensions/intent-tools/details.ts` | ported |
| 31 | `/context`: `Context usage`, `Estimated tokens by category`, rows `System prompt: 16k (8%)` without the word `tokens`, no System tools, Autocompact buffer or `Auto-compact window:` row on a model with no enforced window, one count line `1 memory file · 24 skills`, `/context all` expands | m6d-panels context/final | `extensions/claude-panels/context.ts` (`bufferFor`, `windowRowText`, `expanded`) | ported |
| 32 | `/status` and `/usage` cards two columns in, tab bar then one blank row, hint `←/→ to switch · Esc to close` dim italic, `Total cost` replaced by `Estimated cost:` | m6d-panels status/usage | `extensions/claude-panels/status.ts`, `usage.ts`, `tabs.ts` (`panelHintRow`), `colors.ts` (`hexItalic`) | ported |
| 33 | `/status` rows Peer address, Auth token, Anthropic base URL, Managed settings (remote), Organization policy, Auto mode server | m6d-panels status | none: Claude account and gateway rows; diff.py indent updated | exception (README Not matched) |
| 34 | `/mcp` panel two columns in: `MCP servers`, `Other MCPs` group, `Learn more:` row, hints `Enter to view · Esc to close`, `↑/↓ to navigate · Enter to view · Esc to go back`, server page `Capabilities:     2 tools`, unnumbered actions ending `Back`, tool page without `Tool name` | m6e-mcp-panel | `patches/pi-mcp-adapter.patch`, `patches/pi-mcp-adapter.selftest.ts` | ported |
| 35 | `/resume` picker: `Resume session` title, search box and project name two columns in, empty state `No sessions in this project yet`, footer `Ctrl+A to show all projects · Ctrl+B to only show current branch · Esc to close` (`Type to search` only once there are sessions) | m6c-resume-empty | `extensions/claude-resume/index.ts`, `store.ts` | ported |
| 36 | `/clear` description `Start a new session with empty context; loops carry over, and the old one stays in /resume`; `/resume` `Resume a previous session`; `/help` `Show help and available commands`; `Args from unknown skill: <args>` row | clear, slash-colour, slash-nearest, slash-skill | `patches/pi-coding-agent.patch.mjs` (builtin descriptions), `extensions/claude-slash-menu/index.ts`, `extensions/claude-commands/index.ts` `unknownCommandRows` | ported |
| 37 | Diff and Write-preview gutter numbers dim in the default colour (pi had `f8f8f2`); identifiers (`variable`, `variable.language`, `property`) on an added line `f8f8f2` (pi `ffffff`) | highlight, m2-edit-permission, m4d-decline-edit, plan, task | `extensions/claude-tools/format.ts` (`DEFAULT_FG`, dim gutter), `claude-tools/highlight.ts` | ported |
| 38 | Code-fence keywords and classes `brightblue` (SGR 94) | markdown-langs-replay, markdown-replay, markdown-tight-replay, screen-scroll-replay, thinking-md-replay | `extensions/claude-tools/markdown-highlight.ts` | ported |
| 39 | Link in a terminal without hyperlink support: default-colour text then plain ` (url)`; the same inside ctrl+o thinking | markdown-replay, screen-scroll-replay pgup2, screen-sticky-replay, thinking-md-replay | `patches/pi-coding-agent.patch.mjs` (`styledLink`, `linkUrl`) | ported |
| 40 | ctrl+o thinking: `∴` row not italic; model stamp row one column further right | m4c-long-line, m5a-parallel-fail, m6a-bg ctrlo, thinking-md-replay | `claude-tools/format.ts` `thinkingRows`, `MODEL_TAIL` | ported |
| 41 | Sticky prompt row at the top of a scrolled view: `❯` and text `ffffff` on `373737` (pi had `505050`) | screen-resize-tool, screen-scroll-replay, screen-size-132x60/60x40/80x24, screen-sticky-replay | `extensions/claude-scroll/index.ts` (`theme.fg("text")` on the clip row) | ported |
| 42 | Resize while scrolled up lands on the row holding the same amount of text (word count above the top row), not the old row number | screen-size-132x60, -60x40, -80x24 resized-scrolled | `extensions/claude-scroll/index.ts` `anchorTop`, `__claudeResizeAnchor`; hook in `patches/pi-coding-agent.patch.mjs` | ported (residual ±1 row: table C) |
| 43 | Fixture and timing: `slow-search` grep fixture now matches every 2003rd line; mock `<total_tokens>` regex; panels scenario waits for the status row | slow-search, m6d-panels, retry-live | `scripts/parity/run.py`, `reqdiff.py`, `scenarios/m6d-panels.json` | ported (harness) |
| 44 | Footer `ctx 20%` against pi's `ctx 21%` while a turn runs | agent finished, slow-search | not addressed by `25c372c`; cause not isolated | open |

## B. Changelog items that touch something pi draws, not exercised by a suite case

| # | Ver | Item | pi surface | Verdict |
| --- | --- | --- | --- | --- |
| 1 | 326 | Bash commands that delete or overwrite files (`find -delete`, `cat a > b`, `sort -o`) are no longer summed up as a search or a read | `claude-tools/rows.ts` command classifier (group sentence) | port? |
| 2 | 326 | Hint in the empty prompt that says what to do after a request fails | `claude-input` placeholder | port? |
| 3 | 326 | `esc to stop` footer hint in a subagent's view where Esc stops it | mode row, `claude-footer`, agent view | port? |
| 4 | 326 | Footer offers `↓ to resume subagent` after Ctrl+C stopped background agents | mode row | new |
| 5 | 326 | Prompt borders show how many lines of a long prompt are out of view (fullscreen) | box rules, `claude-bottom-input` | port? |
| 6 | 312 | Click on the `to send now` hint sends the message (fullscreen) | queued hint row | new |
| 7 | 312 | Effort indicator says a mid-task change may wait for the next message | effort notice, `claude-working` | port? |
| 8 | 329 | `/tasks` header and the footer's background count are one number covering shells, monitors, MCP calls, agents, workflows, scheduled tasks | mode row pill (`N shell`), `/tasks` card | port? |
| 9 | 329 | `/tasks` lists scheduled tasks, `/loop` wakeups, the goal and forks; `x` stops one after asking | `claude-tasks` | new |
| 10 | 319 | `Earlier in this session` row in `/tasks` lists finished subagents so one can be reopened | `claude-tasks` | new |
| 11 | 326 | Hook failures red, a hook that stops Claude yellow, reason shown under the row | transcript rows | new |
| 12 | 326 | Ctrl+O shows hidden startup notices | header rows | new |
| 13 | 326 | Key hints in dialogs and `?` lists show the keys that work, in one order and wording | dialog hint rows, `claude-help` | port? |
| 14 | 326 | Errors, warnings and confirmations in dialogs start with ✘, ⚠ or ✔ | panels, dialogs | port? |
| 15 | 326 | Long menus (`/permissions`, `/resume`, `/model`) say how many rows are above and below; `/` and `@` menus count hidden rows outside fullscreen | slash menu, resume picker | port? |
| 16 | 326 | More lists wrap at both ends; checkbox lists take Home and End | slash menu, pickers | port? |
| 17 | 327 | Arrow keys on most permission prompts stop at No instead of wrapping; a number past the last answer moves to No | permission dialog (`claude-modes`) | port? |
| 18 | 332 | PgUp and Home go to No on destructive questions | permission dialog | port? |
| 19 | 326 | `/autocompact` and `/scroll-speed` slider | not in pi | new |
| 20 | 326 | Alignment and spacing in `/btw`, `/help`, `/scroll-speed` | `claude-help` card | port? |
| 21 | 327 | Narrow terminals: `/status`, forms and detail screens lay out better, `/model` and `/effort` fit at about 40 columns, key hints shorten | `claude-panels`, narrow footer | port? |
| 22 | 327 | Transcript search finds text in edits and written files; `n`/`N` fixed | ctrl+o `/` search (not matched, README) | new |
| 23 | 327 | `/` menu lists one row per skill name, not one per duplicate | `claude-slash-menu` | port? |
| 24 | 327 | `/resume` lists as many sessions as the window has room for; selected row stays on screen with long branch or folder names | `claude-resume` | port? |
| 25 | 330 | `/resume` no longer lists sessions where you only opened a screen such as `/model` | `claude-resume/store.ts` | port? |
| 26 | 327 | `+N lines` count no longer too high for output with links or colours | `… +N lines` rows | port? |
| 27 | 327 | The transcript's `?` help no longer hides how to exit in a short window | ctrl+o hint row | port? |
| 28 | 326 | ctrl+o transcript no longer hints Ctrl+B to background a command in fullscreen (it pages up) and shows a sign that Claude is still working | ctrl+o hint row | port? |
| 29 | 314 | No blank line above some `⎿` rows in the ctrl+o view | ctrl+o rows | port? |
| 30 | 314 | Markdown tables no longer jump between grid and stacked layout on half-typed rows; long tables no longer fall back to raw pipes | pi-tui tables (patch edit for GFM) | port? |
| 31 | 314 | Ctrl+R history matches text inside collapsed `[Pasted text]` pills | `claude-history` | port? |
| 32 | 331 | Notice when tap-mode voice dictation stops by itself (15 s without speech, 2-minute limit) | pi voice extension | port? |
| 33 | 329 | `Server message` row on a server's page in `/mcp` for a remote HTTP server that refuses the connection | pi-mcp-adapter panel | port? |
| 34 | 330 | Reconnect in `/mcp` keeps the server's page open, with the cause, when it still fails | pi-mcp-adapter panel | port? |
| 35 | 323 | `/mcp` shows how many of a server's tools were left out for an invalid input schema | pi-mcp-adapter panel | new |
| 36 | 326 | Esc while an MCP server reconnects closes the wait, the reconnect continues in the background | MCP panel | new |
| 37 | 319 | MCP tool calls that run as tasks move to the background; `/tasks` shows their questions; Esc answers later (325) | background pill, `/tasks` | new |
| 38 | 328 | Spinner and subagent token counts no longer count a retried reply twice, include unstreamed replies, and move while Claude thinks | spinner `↓ N tokens`, fleet row tokens | port? |
| 39 | 326 | "background agents launched" line stopped at two when three or more start in one reply | `● N background agents launched` row | port? |
| 40 | 326 | Long background agent and command results wrap under their text, not under the bullet | `● Agent "d" finished`, `Background command` rows | port? |
| 41 | 326 | An opened background agent shows the retry spinner while its requests retry | agent view spinner | port? |
| 42 | 326 | Up and Esc no longer move the main conversation's queued messages into a viewed subagent's box | agent view, queue | port? |
| 43 | 326 | Every earlier turn's done line no longer reads `1 shell still running` while a background task runs | done rows, `claude-working` | port? |
| 44 | 311 | Ctrl+D in agent view matches the prompt: twice on an empty input exits | agent view keys | port? |
| 45 | 326 | Quitting with Ctrl+C twice, Ctrl+D twice or `/exit` after `←` in an empty conversation ends that session | agent view keys | port? |
| 46 | 328 | `/exit` and Ctrl+D describe running work the same; 317 exit skips the "Background work is running" prompt for plugin monitors | exit dialog (pi has none) | new |
| 47 | 319 | Subagent hand-back reports no longer show an internal marker and provenance note when expanded outside verbose | `[Subagent hand-back]` marker, `patches/pi-subagents.patch` | port? |
| 48 | 323 | Terminal control sequences in a subagent's message show as plain text when expanded | agent view rows | port? |
| 49 | 328 | A message to a background agent shows a pasted image as `[Image #n]`, not a long file path (326 for agent view) | agent view user rows | port? |
| 50 | 325 | Long options in lists and permission prompts no longer partly overwritten when they wrap | permission dialog option rows | port? |
| 51 | 314 | A long permission-prompt reason takes fewer rows | permission dialog | port? |
| 52 | 314 | Pasted text and dragged files kept in the question dialog unless the "Other" row has focus | `rpiv-ask-user-question` | port? |
| 53 | 326 | A note typed on a permission prompt is not sent after Tab hid it | permission dialog (`Tab to amend`) | port? |
| 54 | 326 | `/plan <description>` uses the description when plan mode is already on | pi `/plan` | port? |
| 55 | 327 | `/export` asks before overwriting a file | pi `/export` | port? |
| 56 | 319 | `/context` table keeps each list to its 10 largest rows; on-demand MCP tools share one row per server | `claude-panels/context.ts` | port? |
| 57 | 321 | Background command notifications and TaskStop results show only the start and end of a command over 1,000 characters | model-facing `TaskStop` result (`reqdiff` `result:TaskStop`) | port? |
| 58 | 317 | A message to a running background agent moves its running command to the background | pi-subagents (table C) | new |
| 59 | 318 | Background subagents move a shell command to the background after 3 minutes | pi-subagents (table C) | new |
| 60 | 332 | Skills from MCP servers show as `server:skill` in the `/` menu | slash menu skill rows | new |
| 61 | 332 | Footer line that stays while a flagged message has the session on a different model | footer | n/a |
| 62 | 323 | Diff panel `/diff to close` hint; `/diff` itself | not in pi | new |
| 63 | 330, 328, 326 | Code Mode: script tool calls shown with their command and output, `Interrupted` under a stopped command | not in pi | new |
| 64 | 326 | `/usage` in fullscreen puts plan limit bars before session cost for subscribers | Claude-account bars (README Not matched) | n/a |
| 65 | 323 | Options menu when a model needs usage credits | account feature | n/a |
| 66 | 326 | Hook, plugin and `claude plugin` output marks success, failure, warnings the same way | not in pi | n/a |
| 67 | 311 | `ultrathink` rainbow only where the keyword can raise effort | prompt colouring, not in pi | n/a |
| 68 | 321 | `/model` picker groups older models under a `More models` row | pi's own model picker | n/a |
| 69 | 327 | Fullscreen text selection leaves out the glyph of system, thinking and inbound message lines | terminal selection | n/a |

## C. Not matched

| # | Claude 2.1.332 | Why pi differs | Evidence |
| --- | --- | --- | --- |
| 1 | m6g-sendrun: the agents list row reads `◯ general-purpose  waiting on 1 shell · Long sleeper · since 2:20 PM` and the notification summary `Agent "Long sleeper" is waiting on its own background work`; the main footer keeps `1 shell · ← for agents · ↓ to manage` | Claude moves a subagent's running Bash to the background when a message arrives (changelog 2.1.317) and the agent then waits on that shell; pi's subagent bash has no such move, so the agent finishes and pi draws `finished` | `d1.compact` m6g-sendrun final/end |
| 2 | Subagent system prompt ends `<total_tokens>N tokens left</total_tokens>` | internal flag on Claude's side; pi has no counterpart and `reqdiff.py` masks the line | `d1.compact` m6g-types |
| 3 | `/usage` card has a `Prompt cache (main):` row | pi keeps no prompt-cache tracker | `scripts/parity/diff.py` exception text |
| 4 | Resize while scrolled up: Claude's virtual list lands one row above or below the row that held the same text, differing from run to run | pi lands on the row itself; `diff.py` `without_resize_shift` drops a ±1 shift | `d1.compact` screen-size-* resized-scrolled; `diff.py` `RESIZE_SHIFT` |
| 5 | `/context` names MCP tools that load on demand (`· /mcp (loaded on-demand)`, one row per server, changelog 2.1.319) | pi loads MCP tools by its own lazy-lifecycle rule; the part is drawn from pi's counts only | `extensions/claude-panels/context.ts` hint text |

## Candidates for later milestones

Most visible first. Rows refer to table B.

- Transcript sentences: bash classification of file-changing commands (1), `+N lines` count (26), earlier done lines naming running shells (43).
- Mode row and footer: `esc to stop` in an agent view (3), `↓ to resume subagent` (4), one background count across shells, monitors, agents, workflows (8), long-prompt border counter (5), empty-prompt hint after a failure (2), effort-change note (7).
- Keys in dialogs and lists: arrows stop at No (17), PgUp/Home to No (18), lists wrap at both ends (16), rows-above/below counts (15), hint wording (13), ✘ ⚠ ✔ prefixes (14).
- `/tasks`: scheduled tasks and `/loop` wakeups (9), `Earlier in this session` (10), MCP tasks (37).
- Agent view and agent rows: retry spinner (41), queued messages stay with the main prompt (42), Ctrl+D and Ctrl+C exits (44, 45), control sequences as text (48), hand-back marker (47), wrap under text (40), launch line at three or more (39).
- MCP panel: `Server message` row (33), Reconnect page keeps the cause (34), left-out tools count (35).
- Slash menu and pickers: duplicate skill names (23), `/resume` sessions with only a screen opened (25), room for one more row (24), `server:skill` rows (60).
- Markdown and ctrl+o: table layout while streaming (30), blank row above `⎿` (29), transcript hint rows (27, 28), search in edits (22).
- Spinner: token counts (38).
- Voice: tap-mode stop notice (32).
