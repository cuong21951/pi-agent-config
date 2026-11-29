# m15-bundle-332: Claude 2.1.332 bundle re-read of m15-bundle.md (2.1.310)

Method: `ctx.py` / mmap regex over `C:\Users\cuong\.pi\sandbox\claude-2.1.332.exe`. Offsets are byte offsets in that exe. Minified names collide between chunks, so every item is anchored by a unique string. Not captured live. "inferred" = derived by reading, not seen on screen; "not found" = searched, absent.
Paste numbering (section 3 of the old file) was skipped on purpose.
Colours: theme key then dark-daltonized value. Dark-daltonized palette block is the last of six theme blocks at offset 337521359: `text rgb(255,255,255)`, `inactive rgb(153,153,153)`, `permission rgb(153,204,255)`, `suggestion rgb(153,204,255)`, `warning rgb(255,204,0)`, `success rgb(51,153,255)`, `error rgb(255,102,102)`, `claude rgb(255,153,51)`, `background rgb(0,204,204)`, `bashBorder rgb(51,153,255)`, `briefLabelYou rgb(122,180,232)`, `bashMessageBackgroundColor rgb(65,60,65)`, `userMessageBackground rgb(55,55,55)`, `userMessageBackgroundHover rgb(70,70,70)`. (dark = same two user-message values.)

## 1. Transcript view (ctrl+o)

### 1.1 Key bindings, context `Transcript` @335110292: SAME as 2.1.310
```
{context:"Transcript",bindings:{"ctrl+e":"transcript:toggleShowAll","ctrl+c":"transcript:exit",escape:"transcript:exit",q:"transcript:exit",
"ctrl+u":"scroll:halfPageUp","ctrl+d":"scroll:halfPageDown","ctrl+b":"scroll:fullPageUp","ctrl+f":"scroll:fullPageDown","ctrl+n":"scroll:lineDown","ctrl+p":"scroll:lineUp",
g:"scroll:top","shift+g":"scroll:bottom",j:"scroll:lineDown",k:"scroll:lineUp",space:"scroll:fullPageDown",b:"scroll:fullPageUp",up:"scroll:lineUp",down:"scroll:lineDown",home:"scroll:top",end:"scroll:bottom"}}
```
Global `ctrl+o` = `app:toggleTranscript` @335107574 (same). `Scroll` context @335111231: pageup/pagedown/wheelup/wheeldown/ctrl+home/ctrl+end same; NEW in it: `ctrl+shift+c` and `cmd+c` = `selection:copy`, `shift+left/right/up/down/home/end` = `selection:extend*` (text-selection keys, not new transcript behaviour).
Component `jge` (@369391951) registers `transcript:toggleShowAll` only when virtual scroll is OFF (`isActive:!virtualScrollActive`) and `transcript:exit` only while the search bar is CLOSED (`isActive:!searchBarOpen`). Second part is new: with the search bar open, q/esc/ctrl+c go to the search input, not to exit.

### 1.2 Letter keys handled by the view (`V3`, handler `ns`, @369395319): mostly same, 3 differences
```
if(!searchBarClosed||!virtualScrollActive)return; if(key.ctrl)return;          // meta is NOT filtered any more (310: ctrl||meta)
"?" && !dumpMode  -> toggle help card, preventDefault
"/" && !dumpMode  -> jumpRef.setAnchor(); open search bar; close help card
n|N repeated ("nnn"), !dumpMode, matchCount>0 -> nextMatch()/prevMatch() key.length times
{|} repeated, !dumpMode -> prevMessage()/nextMessage()  ("}" = next)
"[" && !dumpMode && !embedded -> onDumpToScrollback(); close card
"v" (no dumpMode check now) -> close card, render to $TMPDIR/cc-transcript-<ms>.txt, open in $VISUAL/$EDITOR
```
- CHANGED: `v` is no longer gated by `!dumpMode`.
- CHANGED: status wording on the footer right: `rendering N messages…` -> `opening <path>` | `wrote <path> · no $VISUAL/$EDITOR set` | `couldn't render: <msg>` (310: `render failed: <msg>`). Cleared after 4000 ms.
- NEW: any manual scroll calls `jumpRef.disarmSearch()` (drops the current-match pointer; `n` then re-anchors).
- NEW: terminal resize while a query exists closes the bar, clears the query and highlight (310 had this too).

### 1.3 Footer bar `kV` (@369386667): CHANGED wording and badge
Box: row, `borderStyle:"single"`, only top border, `borderTopDimColor`, `marginTop:1`, `paddingLeft:2`, `width:100%`, `noSelect`, `alignItems:center`. Left text is one dim `wrap:"truncate-end"` Text with parts joined by ` · `:
```
[ "dialog waiting" (color permission) | "working" (color claude)  -- NEW: "working" when the turn is running ]
"Showing detailed transcript"
"<ctrl+o> to toggle"                      (key from keymap, default ctrl+o)
tail
```
Tail, first match wins:
1. search badge active: `n/N to navigate`
2. virtual scroll (normal fullscreen): `↑/↓ to scroll · v to open in <editor|editor> · ? for shortcuts` if `2 + width(all left parts incl. tail joined " · ") + width(status ? status+" " : verbose-badge) < columns`, else only `? for shortcuts`.
   CHANGED: 310 text was `↑↓ scroll · v to open in editor · ? for shortcuts`; now `↑/↓ to scroll · v to open in X · ? for shortcuts` (slash, "to").
3. virtual scroll off + `suppressShowAll`: `v to open in <editor>`
4. else `ctrl+e to show all` / `ctrl+e to collapse`.
Verbose-badge string is `verbose ` (trailing space), shown only when neither "dialog waiting" nor "working" is present.
Right side (`Hge`): `status` text (default colour, plus trailing space) if set; else dim `<current> of <count> ` when a committed search exists (CHANGED from `cur/count  `); else dim `verbose ` when no waiting/working label; else nothing.
Editor name `Vde()`: `open in <name>` when known else `open in editor`.
Width rule summary (columns = terminal width): fits -> long tail; not -> `? for shortcuts`. Search badge overrides at every width.

### 1.4 `?` help card `Uge` (@369388500): REWRITTEN as a generic hint grid
Replaces the footer (when `?` toggled). Outer box: single top border only, `borderTopDimColor`, `marginTop:1`, `width:100%`, `noSelect`. (NO `paddingLeft` on the box now; the grid has its own paddingX 2.)
Content = component `oen` (@355290110) with `hints` (11 entries, order fixed), each formatted `<chord> to <action>` by `nh({chord,action,format:{keyCase:"lower",shiftAsCase:true}})` (@355304900, default style: modifiers lower-case joined with `+`, arrows `↑ ↓ ← →`, space = `space`, esc = `esc`):
```
 1 q/ctrl+o to exit            chord [transcript:exit key, app:toggleTranscript key]
 2 ? to close
 3 ↑/↓/j/k to scroll
 4 ctrl+u/d to move half a page
 5 space/b to move a page
 6 g/G to go to top/bottom
 7 {/} to jump between prompts
 8 / to search
 9 n/N to cycle matches
10 [ to print to scrollback
11 v to open in <editor|editor>
```
Chord joining (`h7o`): several one-key chords -> keys joined with `/`; if the first key carries modifiers and all share them, the modifier prefix is written once (`ctrl+u/d`); `shift+g` with shiftAsCase -> `G`.
Layout (`oen`, exact code):
```
filter non-empty; for perCol = 3,4,5,...: columns = chunks of perCol (row-major fill down each column)
  stop when 2*2 (paddingX 2 both sides) + 4*(cols-1) (gap) + sum(maxWidth(column)) <= terminalColumns  OR cols <= 1
render: Box flexShrink:0 paddingX:2 flexDirection:row gap:4, one Box column per chunk, each line <Text dimColor>
```
(`Nm(E,zi)` = sum of per-column max widths: inferred.) Hand-computed thresholds with editor shown as "editor": >=112 cols -> 4 columns (3,3,3,2); 91..111 -> 3 columns (4,4,3); 86..90 -> 3 columns (5,5,1); then 2 columns. Entries are left-aligned, no label padding (310 padded labels to a width; that is GONE), no separate "toggle transcript" row: ctrl+o is folded into line 1.
All text dim. Card is closed by `?`, `[`, `v` (and by `/`).

### 1.5 Search bar `Wge` (@369390000 region): CHANGED glyph and counts
- Box: single top border only (`borderTopDimColor`), `marginTop:1`, `paddingLeft:2`, `width:100%`, `noSelect`, autofocus. Row = [input `flexGrow:1 flexShrink:1 width:0`] + [status `flexShrink:0 paddingX:2`, dim].
- Input = `$A` with `placeholder:"Search transcript…"`, `borderless`. Prompt glyph is the default `$2o` = `⌕` (U+2315), then a space, then the query; default colour, NOT dim. (310: literal `/`.) Cursor = inverse cell on the char under the cursor (inverse space at end). Empty query shows the dim placeholder with an inverse first cell.
- Right status text (all dim), parts joined ` · `: 
  - count part (`O2e`): `indexing…` while the index warms; then `indexed in <ms>ms` for 2000 ms when warm-up took >= 20 ms; else if count 0 and query non-empty `no matches` (now DIM, no `error` colour; 310 used `error`); else when count>0 `<current> of <count>` (310: `cur/count`); else nothing.
  - `enter to keep` only when `columns>=70` and count>0.
  - `esc to cancel` only when `columns>=50`.
  - So at width 80 with 3 hits: `2 of 3 · enter to keep · esc to cancel`; at 60: `2 of 3 · esc to cancel`; below 50: just the count part.
- Behaviour: typing searches live (`setSearchQuery`, lower-cased `indexOf` per message text, counts every occurrence; current match = hit nearest the anchor scroll position). Enter commits: `onClose(query)`; the query is kept only if count>0 (`rn(count>0?query:"")`), bar closes, footer switches to `n/N to navigate` and right side `<cur> of <count> `; if no matches the query and counters are reset. Esc (`onCancel`) closes and restores the previous query (`setSearchQuery(prev)` + highlight). `/` first calls `setAnchor()` so Esc restores the old scroll position (`Tt` = "bottom" or {key,rowsPast}).
- Collapsed rows: search runs over `extractSearchText(message)` for every message in the list (tool results use the tool's `extractSearchText(output)`; results cached lower-cased). The transcript list is rendered with `history:"all"` only when show-all/`ctrl+e` is on, else `scriptSources:"collapsed"`. I found NO code that expands or uncollapses a row to reveal a hit; navigation = `scrollToIndex`/`scrollToElement` of the message containing it. What the user sees for a hit inside a folded body: not found (needs capture).

### 1.6 Match highlight: SAME
`StylePool.withInverse` (all hits, SGR 7) and `withCurrentMatch` (@354703327): current match removes default-fg/bg resets then adds `hR` (yellow fg, SGR 33), `hh` (inverse, 7), `fR` (bold, 1), `Dg` (underline, 4) when not already present. Applied by `qv` (@354851679). Fixed ANSI, not a theme key.

## 2. Background tasks dialog (`/tasks` list) and Shell details: SUBSTANTIALLY CHANGED

### 2.1 List dialog (@370060200..370068000, inside the big `Background` component)
Frame `Ye`: `title:"Background"`, `subtitle` = summary string, `escapeAction` = `go back` in actions mode else `close`, `enterAction` = `view` | `show` | none, `keys:[{on:ctrl+x ctrl+k, hint:"stop all agents"}]` when a stoppable local agent is focused. Dialog exit text `Background dialog dismissed` (display skip) same.
Empty: `No tasks currently running` (`fr` = dim).
Rows: `Er` list component (selectable, `maxVisibleCount`, `rowActions`) with `Er.Item{label, icon, meta}` (shell label = command, monitors = description). Group headings are bold text, one blank gap row between groups; NO count in the heading any more (310 had `Label (n)`). Section order and headings (`@370045542`): `Team: <name>` (per team), `Shells` (only when other groups also exist: `shells.length < tasks+scheduled`), `Monitors`, `MCP tasks`, `Cloud agents`, `Background agents`, `Completed`, `Dynamic workflows`, `Scheduled`, `Goal`, (dream / auto-mode-scan / post-turn-memory no heading), `System tasks` (self-managed), `Earlier in this session (N)` (subagent history), `Forks`.
Footer guide (compact style, terse = `<key> <action>`, joined ` · `, built @370063100): `↑↓ select` · `enter view|show` (when a viewable/expandable item focused) · `f foreground` (running in-process teammate / foregroundable agent) · `x stop` (focused item stoppable: running shell, monitor, agent) · `ctrl+x ctrl+k stop all agents` (only when a local agent is focused) · `esc close` (`esc go back` in actions mode). Screen-reader mode drops the guide.
NEW: actions mode: `Actions for <label>` (bold) + select list `View` / `Foreground` / `Stop` (`jat`).
`x` on a row and `x` in details both stop immediately, no confirm (same as 310).

### 2.2 Shell details (`W7`, @370028000; title is the command, no literal "Shell details")
Frame `n8` (@369170410): `title` = `description || command` collapsed whitespace, cut to 200 (`E3r`); `subtitle` = `shell` or `monitor`. Key guide built in `n8`: `left` -> back (hint `go back` only when `onBack` given, else hidden), `x stop` (only when running: `onStop`), `enter`/`space` -> close (hint `close`), `esc` -> close (or `go back` when opened from the list with isEscapeBack). Order: left, x, extra, enter/space. Exact joined footer text from `Ye`: not found (inferred `left go back · x stop · enter/space close · esc close`).
Body = `Ma` table (bold labels, column `width:fill`; rows):
```
Status:   <status text> [ + "exit code N" component `Cs` when result.code known]
Runtime:  <duration, live while running, minus paused time>
Command:  <command cut to 280>     (monitor: label "Script")
Subagent: <owner>                  (only if the shell belongs to a subagent)
```
Status text `Q3e`: running/pending = default colour; completed `success`; failed `error`; killed shown as `stopped` in `warning`; paused `warning` (`AOn`, @367578737). 310 coloured running with `background`: CHANGED to default.
Then bold heading `Output` (`Ys`) and `TTe`: round-bordered box (`borderStyle:"round"`, `paddingX:1`), height `RH+TH` = 10 + 2 lines (shrinks to fit the terminal), shows the LAST `at` non-empty lines each `truncate-end`; below it a dim italic `Showing <N> line(s)` + ` of <size>` when the file is bigger than what was loaded (bytes formatted). Empty: dim `No output yet` (running) / `No output`. Loading: `Loading output…`. Re-polled every 1000 ms while running. CHANGED: texts `No output yet/No output` (310: `No output available`).

## 3. Compaction: SAME logic, wording identical
`Kf` (@367650420) row mode: dim line `Compacted` + detail `N messages summarized (<ctrl+o> to see them)` | `N tokens summarized (…)` | with summary known `(<ctrl+o> for the summary)`; sub-line `Earlier messages are saved in <path>`. Row mode only when `!(fullscreen-hidden manual compaction)` (`qf`). Classic (`cc`, @367799736): `marginY:1` column, `✻` (`EL` = U+273B) + dim `Conversation compacted (<ctrl+o> for history|for the summary)`; below, `paddingLeft:2` dim `Earlier messages are saved in <file link>`. Spinner `Compacting conversation…`, hook rows `Running PreCompact hooks…` / `Running PostCompact hooks…` (@355023990). The `compact_start` event can override text with `hintText`. No change found.

## 4. Loose markdown lists: SAME result
`case"list"` (@349377324) still `e.items.map(...).join("")` with no separator, so no blank line between items of a loose list. New in `list_item`: `promptMode` keeps the item's own `N.`/`N)` number from `raw`, `listIndent`, `quotesAround` options; list item body tokens other than code/blockquote/hr/table/list/space get bullet or number prefix and indentation as before. Still "not captured live".

## 5. New items

### (a) Sticky prompt row and Jump-to-bottom pill
- Sticky prompt `ku` (@367957840), tracker `Np`/`Iu` (@368081716). Row = `Box` flexGrow, `paddingRight:1`, `backgroundColor` `userMessageBackground` rgb(55,55,55), on hover `userMessageBackgroundHover` rgb(70,70,70) (`onMouseEnter/Leave`). Text colour `text`, `wrap:"truncate-end"`, content `❯ <prompt>` (`Me.pointer` + space). `leftMargin` = fullscreen gutter.
- Shown only when scrolled up (not sticky/bottom) and a prompt message exists above the first visible row whose bottom is above the viewport top. Prompt text = first paragraph (cut at first blank line), max 500 chars, whitespace collapsed; bash/`<…>` synthetic user rows are skipped (not sticky candidates).
- CLICK: `scrollTo`: calls the release hook, sets sticky state to `"clicked"` (the bar disappears), then `scrollToElement(promptRow, 1)` (puts the prompt row 1 row below the viewport top; if the row is not mounted yet, scrolls to its index then retries up to 5 passes). It does not select or expand anything.
- `Jump to bottom` pill `xu` (@367956584): absolute bottom, centred; `Box noSelect onClick` -> scroll to bottom (and `jumpToNew`); inner `yE` coloured pill `color` = `userMessageBackground` rgb(55,55,55), hover `userMessageBackgroundHover` rgb(70,70,70) (hover only counts when there is no text selection), `textColor:"text"`, `padded`, `truncate-end`. Label: `Jump to bottom` | `N new message(s)` | `Waiting for your answer`; suffix by width: `<label> (<scroll:bottom key>) ↓`, macOS variants `(click) ↓` / `· fn+↓ to scroll`, else `<label> ↓`, else bare label; first variant that fits `columns-2`.
- Row hover (not sticky): clickable rows (collapsed tool results in fullscreen) use `backgroundColor:"userMessageBackgroundHover"` + `paddingBottom:1` when EXPANDED, hover tint on mouse-over, `hoverIgnoresBlankCells`. This is the "click to expand collapsed tool results" feature (the fullscreen tips line `· Click to expand collapsed tool results`, @367888571).

### (b) Bang (`!cmd`) rows
- Input row `TOn` (@367706922): `Box row`, `marginTop` 1 when `addMargin`, `backgroundColor:"bashMessageBackgroundColor"` rgb(65,60,65), `paddingRight:1`; `! ` in `bashBorder` rgb(51,153,255), then the command in `text`.
- Output row: the next user message `<bash-stdout>…</bash-stdout><bash-stderr>…</bash-stderr>` is rendered by `Nm` -> `Yen` (shared Bash result component, @367518329) -> `zW` (@367350476). No glyph/indent of its own besides the standard result wrapper `Q compact`. Stdout `plain` tone, stderr `error` tone; ANSI underline codes stripped; empty both: dim `(No output)` (or `Done` when no output expected).
- FOLD: `jNi` (@341822911): `l=3` lines, `u=10`. Width wrap = `max(columns-10,10)`. Output with <= 4 lines (3 shown + 1) is printed whole. Otherwise the first 3 lines (wrapped lines counted) and a dim line `… +N lines (ctrl+o to expand)` (`$S(N)` = `… +N line|lines`; hint = `(<app:toggleTranscript key> to expand)`, key from the keymap). Long text over `3*wrap*4` chars is cut before counting. When the screen says clicking expands (context flag `NH`), the `(ctrl+o to expand)` part is omitted: line is just `… +N lines`.
- ctrl+o: verbose = true in the transcript view, so `zW` prints the full output with no fold and no hint.
- Inside groups: bang user rows are plain user messages (not `tool_result`). In the read/search collapser `kxi` (@347746040) such a row hits the final `else{Le(),L.push(ze)}` branch: it FLUSHES the open collapsed group and is pushed as its own row; the next tool uses start a NEW group. They are never folded into a `collapsed_read_search` group (only attachments, system rows, thinking and PreToolUse hook summaries are absorbed). Background-command completion notices (`<task-notification>` from `!`-less bg shells) are a different thing: runs of >=2 become one row `N background commands completed` (`yxi`, @347729364).

## 6. /btw (re-verified against m16-workflow-btw.md section 4)
Same: local-jsx, `immediate`, `keepsScrollPosition`, `argumentHint:"[question]"`, no transcript row, `Usage: /btw <your question>` (system line), history of exchanges (5 shown, `(+N earlier /btw)` dim), answer from a fork that cannot run tools (`Vd` note + `jd` footer text unchanged), esc/enter/space/ctrl+c/ctrl+d close, `[`/`]`/shift+left/right browse, `c` copy, `x` clear, `f` fork. Panel box `paddingLeft:2`, `marginTop:1`.
CHANGED:
- Description (@345148212): `Ask a side question without interrupting Claude` (310: `Ask a quick side question without interrupting the main conversation`); new field `thinClientDispatch:"control-request"`.
- Current-question label `/btw ` is now colour `permission` (rgb 153,204,255) + bold (310: `warning`); dim when browsing history. Question text dim, whitespace-collapsed, cut to `max(20, columns-7)`.
- Waiting line: `Answering…` through the standard spinner-message component (no `warning` colour). With retry: spinner in `warning`, `<status text>` in `warning`, dim ` · retrying in <N>s` (or ` · retrying…` at 0) + ` · attempt <A>/<M>`.
- Hint line (dim, ITALIC now; items joined ` · `, each `<key> to <action>`): `↑/↓ to scroll` (only when the content is taller than the viewport), `⇧←/→ to browse` (modifier glyph style; only with history), `c to copy` (replaced by green `Copied to clipboard` for the copy timer), `f to fork` (answer exists, not synthetic, not browsing history), `x to clear history` (with history), `esc to close`. While forking: `Forking…`.
- Fork messages (@391390315): `Nothing to fork yet. Send a message first.` (310: `Cannot fork before the first conversation turn`), `<who> declined the fork: <reason>`, success `<glyph> forked <name> (<id last 4>)`, failure `Couldn't fork: <err>`. Non-interactive branch title `btw: <question cut 80>`.
- Fallback notice: warning-bold `<warning glyph> <notice>`, marginBottom 1.
- Usage when no argument and no history unchanged.

## 7. Monitor / Cron / ScheduleWakeup rows (re-verified)
- Monitor result row (`qb`, @367628083): `Monitor started` (plain) + dim ` · task <taskId> · timeout <t>` with `t = xn(timeoutMs,{hideTrailingZeros:true})` (duration formatter, NOT `300s`; exact output like `5m`: inferred, formatter not read), or ` · no timeout` for persistent monitors (310: `persistent`).
- CronCreate result (`sw`, @367631400): `Scheduled <bold id>` + dim `(<humanSchedule>[, next run <t>])`; RESOLVED: the next-run suffix is real: `, next run ` + `JWe(iso)`: today -> clock time (`3:05 PM` style via the locale preset), within 7 days -> `<Weekday> <time>`, older -> `<Weekday>, <Mon D>, <time>`.
- CronDelete result (`rw`): `Cancelled <bold id>` (same).
- CronList result (`nw`): empty `No scheduled jobs` (dim); else per job `<bold id> <dim humanSchedule (recurring)|(one-shot)[ [session-only]][, next run <t>][: <prompt cut 60>]>` (same plus next-run text now exactly `aw()`).
- ScheduleWakeup: `userFacingName(){return""}`, `renderToolUseMessage(){return null}`, `shouldDefer:false` (@351058890): no call row, still no result row. Fire rows: `Running scheduled task (<date>)` for cron, `Claude resuming /loop wakeup (<date>)` for loop kind (@391784471), same fold of no-op ticks. `Pending wakeup cancelled` key `loop-wakeup-cancelled` still present (@369778264); timeout/colour not re-read.
- `ctrl+x ctrl+k` = `chat:killAgents` (Chat context).
