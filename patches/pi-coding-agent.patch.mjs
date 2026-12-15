// Claude Code 2.1.261 look for seven things pi-coding-agent draws itself (measured live 2026-09-05,
// anchors ported to pi 0.85.1 on 2026-09-23):
// 1. a hidden thinking block draws nothing, so tool rows sit one blank line apart (pi drew a spacer
//    plus an empty label line, three blank rows per thinking run);
// 2. an interrupted response ends with grey "  ⎿ \u00a0Interrupted · What should Claude do instead?"
//    instead of red "Operation aborted";
// 3. PI_SKIP_VERSION_CHECK (set by the pi wrapper) also skips the "Package Updates Available" box,
//    which pi only gates on PI_OFFLINE. Claude Code shows no update box at startup;
// 4. a status notice ("MCP: 1 servers connected", "Model: x") is Claude's grey "● notice" at column 0
//    (Claude Code 2.1.280 draws a SessionStart hook message that way, measured 2026-09-23);
// 5. /new leaves the command as a prompt row, "❯ /new", the way Claude's /clear leaves "❯ /clear"
//    (measured 2026-09-23), instead of an accent "✓ New session started";
// 6. a reply that failed and that pi is about to retry by itself leaves the transcript, like Claude's
//    transient retry notice; only a final failure keeps its error row;
// 7. a change that only repaints lines already scrolled above the viewport (a blinking dot, a ticking
//    timer) no longer clears the screen and scrollback for a full redraw — the flicker and the doubled
//    rows in the scrollback. A change that moves lines above the viewport still redraws.
// 8. the editor's top/bottom border briefly paints with getEditorTheme()'s own "borderMuted" default
//    before updateEditorBorderColor() sets the real thinking-level colour; the last two of the 132
//    columns kept that stale colour instead of the rest of the rule's (Claude Code 2.1.280 measured,
//    2026-09-23: the rule is one solid colour edge to edge), so the default now matches thinking
//    level "off" too.
// 9. generateDiffString's Update-diff preview used 4 lines of context per side (Claude's jsdiff
//    K8e=3) and always appended a trailing "..." row after the shown context even at the true end
//    of the diff, where Claude prints nothing further; contextLines drops to 3 and that trailing
//    row is dropped for the two duplicated copies of the function (generateDiffString/2) in the
//    bundle.
// 10. a markdown heading never shows its "#" prefix in Claude Code 2.1.280, at any level (measured
//     2026-09-23 on h1/h2/h3); pi only dropped it for h1/h2, so h3+ now drops it too.
// 11. a nested markdown bullet indents 2 columns per depth in Claude Code 2.1.280 (measured 2026-09-23);
//     pi indented 4.
// 12. a markdown blockquote's left border is "▎" (U+258E) in Claude Code 2.1.280 (measured 2026-09-23);
//     pi drew the box-drawing "│".
// 13. a markdown thematic break ("---" alone on a line) renders as its own literal text in Claude Code
//     2.1.280, not a rule (measured 2026-09-23 both stand-alone and right after a blockquote), so pi's
//     "hr" case now pushes the raw token text instead of a drawn rule.
// 14. a markdown table header row is not bold, and a cell honours its column's GFM alignment (":---",
//     ":---:", "---:"), in Claude Code 2.1.280 (measured 2026-09-23: centre pads floor/ceil, right
//     pads all on the left); pi always bolded the header and left-aligned every cell.
// 15. a fenced markdown code block drops its "```lang" / "```" fence lines in Claude Code 2.1.280
//     (measured 2026-09-23: only the indented, highlighted code shows); pi always drew both fences.
//     The code's own 2-space indent on top of the gutter hang is separate — settings.json's
//     markdown.codeBlockIndent, not this bundle.
// 16. a markdown code fence's syntax highlighting in Claude Code 2.1.280 is plain ANSI-16 colour (not
//     the tool-diff palette) produced by the exact algorithm read out of the 2.1.280 bundle's own
//     markdown renderer: highlight.js's per-node _emitter tree walked post-order, each node's OWN
//     scope (only, not inherited) looked up in a 36-entry scope→ANSI-16 map with iterative dot-stripped
//     fallback (e.g. "title.class.inherited" falls back to "title.class"), everything else left at the
//     default foreground. pi's case "code" markdown-renderer now calls
//     globalThis.__claudeFenceHighlight?.(token.text,token.lang) first — implemented in the ordinary
//     source file extensions/claude-tools/markdown-highlight.ts on highlight.js 11.12.0, registered by
//     extensions/claude-markdown-highlight — falling back to pi's own theme.highlightCode only if that
//     hook is absent. An untagged fence (no "```lang") never reaches hljs at all in Claude: each line's
//     trimmed run is coloured with the "permission" role (ANSI blue) and its leading/trailing
//     whitespace is left plain; a tagged-but-unsupported language gets a dim label line above a
//     "plaintext" (unstyled) body.
// 17. the slash-command menu's SelectList.renderItem() only had pi's own "→ name  desc" single-line
//     row, one shared accent colour and a one-line-ellipsis description; Claude Code 2.1.280 draws it
//     "  /name  desc" (2-space indent, no arrow), 99ccff on the selected row (bold on the typed prefix
//     only) vs flat 999999 on the rest, description wrapped onto up to 2 lines with a trailing "…" when
//     cut, and the name column fixed at 32 (SLASH_COMMAND_SELECT_LIST_LAYOUT's own min/max both set to
//     30 so it no longer shrinks to the widest visible item); renderItem now returns one or two lines
//     per row and createAutocompleteList() stashes the typed prefix on the list for the bold match.
// 18. a markdown h1 heading is bold+italic+underline in Claude Code 2.1.280 (measured 2026-09-23, the
//     pyte capture now records italic); pi's h1 was bold+underline only, no italic.
// 19. a markdown blockquote's left border "▎" draws dim (SGR 2) in Claude Code 2.1.280, and the single
//     space right after it does not (measured 2026-09-23 per-character); pi drew neither dim.
// 20. (retired 2026-09-23, folded into 16) rule 16 used to hack around pi's vendored hljs 10.7.3, whose
//     TypeScript grammar wraps a whole function signature in one "function" scope so a return type like
//     "number" inherited the function name's colour instead of hljs 11.12.0's real "built_in" tag on it;
//     switching the fence path to 11.12.0 (see 16) makes the grammar emit that tag correctly on its own,
//     so the regex-based "function"/"params" passthrough hack is gone — extensions/claude-tools/
//     markdown-highlight.ts's own scope map is now the single source of truth.
// 21. a markdown link's text draws in the named ANSI-16 colour brightblue (SGR 94) in Claude Code
//     2.1.280, not a truecolour RGB (measured 2026-09-23 per-character); pi's mdLink theme colour
//     resolves to a 256-colour SGR, so the link formatter now emits the literal SGR 94 escape instead.
//     Claude Code 2.1.332 draws that colour (with an OSC 8 hyperlink) only when the terminal supports
//     hyperlinks; otherwise the link is plain default-coloured text followed by plain " (url)" (measured
//     2026-11-29), so the colour is applied only on the hyperlink branch and the url suffix is unstyled.
//     A scroll view that is scrolled up and re-laid-out at a new width keeps the text at its top row,
//     not its row number: Claude Code 2.1.332 lands on the row holding the same word count of text
//     (measured 2026-11-29 on three resizes), so claude-scroll gets a hook before updateLayout.
// 22. word wrap follows Ink's wrap-ansi with trim:false, which Claude Code 2.1.280 renders every text
//     through: a row after one that is exactly full starts with a space, so it holds one column less
//     (the space itself never shows). Measured 2026-09-23: 26 of 27 captured paragraphs match that rule,
//     24 match plain greedy wrap, and both greedy misses are rows right after a full 130-column row.
// 23. InteractiveMode's widgetContainerAbove (claude-working, claude-bottom-input) always opened with a
//     hardcoded Spacer(1), even while a non-overlay ctx.ui.custom() dialog (the permission prompt,
//     ask_user_question) had swapped the editor slot out from under it, so a live capture of Claude Code
//     2.1.280 showed the dialog's rule sitting directly under the transcript's own trailing blank line
//     while pi's showed three (permission) or five (ask_user_question) extra blank rows above it
//     (measured 2026-09-23). The spacer/leading-gap booleans now read whether the editor slot still holds
//     the real editor (editorContainer.children[0]===this.editor); showExtensionCustom's open and close
//     paths call renderWidgets() again so that check is re-evaluated the moment a dialog swaps the slot,
//     instead of staying pinned to whatever it was at session start.
// 24. not a look change: jiti keeps its transpiled-extension cache in %TEMP%\jiti, which Windows temp
//     cleanup empties after a week without pi, and the next start re-transpiles ~430 files (16 s
//     instead of 2 s, measured 2026-12-15). fsCache now points at <agentDir>/jiti-cache.
// The bundle is minified, so this is string surgery on the chunk that holds AssistantMessageComponent.
//   node patches/pi-coding-agent.patch.mjs          apply to every installed pi (idempotent)
//   node patches/pi-coding-agent.patch.mjs --check  exit 1 unless every edit is present everywhere
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { piInstalls } from "../scripts/pi-installs.mjs";

const INSTALLS = piInstalls();
const MARKER = "let thinkingRunIndex=0;";

const EDITS = [
	[
		'c2.type==="thinking"&&c2.thinking.trim())&&this.contentContainer.addChild(new Spacer(1));let thinkingRunIndex=0;',
		'c2.type==="thinking"&&c2.thinking.trim()&&!(this.hideThinkingBlock&&!this.hiddenThinkingLabel))&&this.contentContainer.addChild(new Spacer(1));let thinkingRunIndex=0;',
	],
	[
		"if(i--,thinkingBlocks.length===0)continue;",
		"if(i--,thinkingBlocks.length===0||this.hideThinkingBlock&&!this.hiddenThinkingLabel)continue;",
	],
	[
		'if(message.stopReason==="aborted"){let abortMessage=message.errorMessage&&message.errorMessage!=="Request was aborted"?message.errorMessage:"Operation aborted";this.contentContainer.addChild(new Spacer(1)),this.contentContainer.addChild(new Text(theme.fg("error",abortMessage),this.outputPad,0))}',
		'if(message.stopReason==="aborted"){this.contentContainer.addChild(new Text(theme.fg("muted","  ⎿ \\u00a0Interrupted · What should Claude do instead?"),0,0))}',
	],
	[
		'else if(message.stopReason==="error"){let errorMsg=message.errorMessage||"Unknown error";',
		'else if(message.stopReason==="error"&&message.errorMessage==="This operation was aborted"){this.contentContainer.addChild(new Text(theme.fg("muted","  ⎿ \\u00a0Interrupted · What should Claude do instead?"),0,0))}else if(message.stopReason==="error"){let errorMsg=message.errorMessage||"Unknown error";',
	],
	[
		"async checkForPackageUpdates(){if(process.env.PI_OFFLINE)return[];",
		"async checkForPackageUpdates(){if(process.env.PI_OFFLINE||process.env.PI_SKIP_VERSION_CHECK)return[];",
	],
	[
		'this.lastStatusText.setText(theme.fg("dim",message)),this.ui.requestRender();return}let spacer=new Spacer(1),text=new Text(theme.fg("dim",message),1,0);',
		'this.lastStatusText.setText(theme.fg("muted",`● ${message}`)),this.ui.requestRender();return}let spacer=new Spacer(1),text=new Text(theme.fg("muted",`● ${message}`),0,0);',
	],
	[
		'if(firstChanged<prevViewportTop){logRedraw(`firstChanged < viewportTop (${firstChanged} < ${prevViewportTop})`),fullRender(!0);return}',
		'if(firstChanged<prevViewportTop&&newLines.length===this.previousLines.length){let visibleChange=-1;for(let i=prevViewportTop;i<=lastChanged;i++)if(newLines[i]!==this.previousLines[i]){visibleChange=i;break}if(visibleChange===-1){this.positionHardwareCursor(cursorPos,newLines.length),this.previousLines=newLines,this.previousViewportTop=prevViewportTop,this.previousHeight=height;return}firstChanged=visibleChange}if(firstChanged<prevViewportTop){logRedraw(`firstChanged < viewportTop (${firstChanged} < ${prevViewportTop})`),fullRender(!0);return}',
	],
	[
		'case"auto_retry_start":{this.retryEscapeHandler=this.defaultEditor.onEscape,',
		'case"auto_retry_start":{for(let i=this.chatContainer.children.length-1;i>=0;i--){let child=this.chatContainer.children[i];if(child instanceof AssistantMessageComponent){child.lastMessage?.stopReason==="error"&&this.chatContainer.removeChild(child);break}}this.retryEscapeHandler=this.defaultEditor.onEscape,',
	],
	[
		'this.chatContainer.addChild(new Text(`${theme.fg("accent","\\u2713 New session started")}`,1,1))',
		'this.chatContainer.addChild(new UserMessageComponent(this.clearCommandText??"/new"))',
	],
	[
		'function getEditorTheme(){return{borderColor:text=>theme.fg("borderMuted",text),selectList:getSelectListTheme()}}',
		'function getEditorTheme(){return{borderColor:text=>theme.fg("thinkingOff",text),selectList:getSelectListTheme()}}',
	],
	[
		"styledHeading=headingLevel>=3?headingStyleFn(headingPrefix)+headingText:headingText;",
		"styledHeading=headingText;",
	],
	[
		'renderList(token,depth,width,styleContext){let lines=[],indent="    ".repeat(depth)',
		'renderList(token,depth,width,styleContext){let lines=[],indent="  ".repeat(depth)',
	],
	[
		"this.theme.quoteBorder(\"\\u2502 \")",
		"this.theme.quoteBorder(\"\\u258e\")+\" \"",
	],
	[
		"headingLevel===1?headingStyleFn=text=>this.theme.heading(this.theme.bold(this.theme.underline(text))):headingStyleFn=text=>this.theme.heading(this.theme.bold(text));",
		"headingLevel===1?headingStyleFn=text=>this.theme.heading(this.theme.bold(this.theme.italic(this.theme.underline(text)))):headingStyleFn=text=>this.theme.heading(this.theme.bold(text));",
	],
	[
		"quoteBorder:text=>theme.fg(\"mdQuoteBorder\",text),hr:text=>theme.fg(\"mdHr\",text),",
		"quoteBorder:text=>`\x1b[2m${theme.fg(\"mdQuoteBorder\",text)}\x1b[22m`,hr:text=>theme.fg(\"mdHr\",text),",
	],
	[
		"case\"hr\":lines.push(this.theme.hr(\"\\u2500\".repeat(Math.min(width,80)))),nextTokenType&&nextTokenType!==\"space\"&&lines.push(\"\");break;",
		"case\"hr\":lines.push(this.applyDefaultStyle(token.raw.trim())),nextTokenType&&nextTokenType!==\"space\"&&lines.push(\"\");break;",
	],
	[
		"let headerCellLines=token.header.map((cell,i)=>{let text=this.renderInlineTokens(cell.tokens||[],styleContext);return this.wrapCellText(text,columnWidths[i],styleContext?.stylePrefix)}),headerLineCount=Math.max(...headerCellLines.map(c2=>c2.length));for(let lineIdx=0;lineIdx<headerLineCount;lineIdx++){let rowParts=headerCellLines.map((cellLines,colIdx)=>{let text=cellLines[lineIdx]||\"\",padded=text+\" \".repeat(Math.max(0,columnWidths[colIdx]-visibleWidth(text)));return this.theme.bold(padded)});lines.push(`\\u2502 ${rowParts.join(\" \\u2502 \")} \\u2502`)}",
		"let padCell=(text,w,align)=>{let pad=Math.max(0,w-visibleWidth(text));return align===\"right\"?\" \".repeat(pad)+text:align===\"center\"?\" \".repeat(Math.floor(pad/2))+text+\" \".repeat(pad-Math.floor(pad/2)):text+\" \".repeat(pad)},headerCellLines=token.header.map((cell,i)=>{let text=this.renderInlineTokens(cell.tokens||[],styleContext);return this.wrapCellText(text,columnWidths[i],styleContext?.stylePrefix)}),headerLineCount=Math.max(...headerCellLines.map(c2=>c2.length));for(let lineIdx=0;lineIdx<headerLineCount;lineIdx++){let rowParts=headerCellLines.map((cellLines,colIdx)=>{let text=cellLines[lineIdx]||\"\";return padCell(text,columnWidths[colIdx],token.header[colIdx]?.align)});lines.push(`\\u2502 ${rowParts.join(\" \\u2502 \")} \\u2502`)}",
	],
	[
		"for(let rowIndex=0;rowIndex<token.rows.length;rowIndex++){let rowCellLines=token.rows[rowIndex].map((cell,i)=>{let text=this.renderInlineTokens(cell.tokens||[],styleContext);return this.wrapCellText(text,columnWidths[i],styleContext?.stylePrefix)}),rowLineCount=Math.max(...rowCellLines.map(c2=>c2.length));for(let lineIdx=0;lineIdx<rowLineCount;lineIdx++){let rowParts=rowCellLines.map((cellLines,colIdx)=>{let text=cellLines[lineIdx]||\"\";return text+\" \".repeat(Math.max(0,columnWidths[colIdx]-visibleWidth(text)))});lines.push(`\\u2502 ${rowParts.join(\" \\u2502 \")} \\u2502`)}rowIndex<token.rows.length-1&&lines.push(separatorLine)}",
		"for(let rowIndex=0;rowIndex<token.rows.length;rowIndex++){let rowCellLines=token.rows[rowIndex].map((cell,i)=>{let text=this.renderInlineTokens(cell.tokens||[],styleContext);return this.wrapCellText(text,columnWidths[i],styleContext?.stylePrefix)}),rowLineCount=Math.max(...rowCellLines.map(c2=>c2.length));for(let lineIdx=0;lineIdx<rowLineCount;lineIdx++){let rowParts=rowCellLines.map((cellLines,colIdx)=>{let text=cellLines[lineIdx]||\"\";return padCell(text,columnWidths[colIdx],token.header[colIdx]?.align)});lines.push(`\\u2502 ${rowParts.join(\" \\u2502 \")} \\u2502`)}rowIndex<token.rows.length-1&&lines.push(separatorLine)}",
	],
	[
		"case\"code\":{let indent=this.theme.codeBlockIndent??\"  \";if(lines.push(this.theme.codeBlockBorder(`\\`\\`\\`${token.lang||\"\"}`)),this.theme.highlightCode){let highlightedLines=this.theme.highlightCode(token.text,token.lang);for(let hlLine of highlightedLines)lines.push(`${indent}${hlLine}`)}else{let codeLines=token.text.split(`\n`);for(let codeLine of codeLines)lines.push(`${indent}${this.theme.codeBlock(codeLine)}`)}lines.push(this.theme.codeBlockBorder(\"```\")),nextTokenType&&nextTokenType!==\"space\"&&lines.push(\"\");break}",
		"case\"code\":{let indent=this.theme.codeBlockIndent??\"  \";if(this.theme.highlightCode){let highlightedLines=globalThis.__claudeFenceHighlight?.(token.text,token.lang)??this.theme.highlightCode(token.text,token.lang);for(let hlLine of highlightedLines)lines.push(`${indent}${hlLine}`)}else{let codeLines=token.text.split(`\n`);for(let codeLine of codeLines)lines.push(`${indent}${this.theme.codeBlock(codeLine)}`)}nextTokenType&&nextTokenType!==\"space\"&&lines.push(\"\");break}",
	],
	[
		"link:text=>theme.fg(\"mdLink\",text),linkUrl:",
		"link:text=>`\u001b[94m${text}\u001b[39m`,linkUrl:",
	],
	[
		"styledLink=this.theme.link(this.theme.underline(linkText));if(getCapabilities().hyperlinks)",
		"styledLink=getCapabilities().hyperlinks?this.theme.link(this.theme.underline(linkText)):linkText;if(getCapabilities().hyperlinks)",
	],
	[
		"linkUrl:text=>theme.fg(\"mdLinkUrl\",text),code:",
		"linkUrl:text=>text,code:",
	],
	[
		"{let previousScrollTop=node.state.scrollTop,contentWidth=",
		"{node.state.onLayoutHeight?.(height);let previousScrollTop=node.state.scrollTop,contentWidth=",
	],
	[
		"contentHeight=childBox.rect.height,viewportHeight=height===void 0?contentHeight:Math.max(0,Math.floor(height));node.state.updateLayout(contentHeight,viewportHeight,context.requestRender)",
		"contentHeight=childBox.rect.height,viewportHeight=height===void 0?contentHeight:Math.max(0,Math.floor(height));globalThis.__claudeResizeAnchor?.(node.state,contentWidth,renderCached(context,node.component,contentWidth));node.state.updateLayout(contentHeight,viewportHeight,context.requestRender)",
	],
	[
		'function generateDiffString(oldContent,newContent,contextLines=4){let parts=diffLines(oldContent,newContent),output=[],oldLines=oldContent.split(`\n`),newLines=newContent.split(`\n`),maxLineNum=Math.max(oldLines.length,newLines.length),lineNumWidth=String(maxLineNum).length,oldLineNum=1,newLineNum=1,lastWasChange=!1,firstChangedLine;for(let i=0;i<parts.length;i++){let part=parts[i],raw=part.value.split(`\n`);if(raw[raw.length-1]===""&&raw.pop(),part.added||part.removed){firstChangedLine===void 0&&(firstChangedLine=newLineNum);for(let line of raw)if(part.added){let lineNum=String(newLineNum).padStart(lineNumWidth," ");output.push(`+${lineNum} ${line}`),newLineNum++}else{let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(`-${lineNum} ${line}`),oldLineNum++}lastWasChange=!0}else{let nextPartIsChange=i<parts.length-1&&(parts[i+1].added||parts[i+1].removed),hasLeadingChange=lastWasChange,hasTrailingChange=nextPartIsChange;if(hasLeadingChange&&hasTrailingChange)if(raw.length<=contextLines*2)for(let line of raw){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}else{let leadingLines=raw.slice(0,contextLines),trailingLines=raw.slice(raw.length-contextLines),skippedLines=raw.length-leadingLines.length-trailingLines.length;for(let line of leadingLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}output.push(` ${"".padStart(lineNumWidth," ")} ...`),oldLineNum+=skippedLines,newLineNum+=skippedLines;for(let line of trailingLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}}else if(hasLeadingChange){let shownLines=raw.slice(0,contextLines),skippedLines=raw.length-shownLines.length;for(let line of shownLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}skippedLines>0&&(output.push(` ${"".padStart(lineNumWidth," ")} ...`),oldLineNum+=skippedLines,newLineNum+=skippedLines)}',
		'function generateDiffString(oldContent,newContent,contextLines=3){oldContent=oldContent.replace(/^\\t+/gm,m=>"  ".repeat(m.length)),newContent=newContent.replace(/^\\t+/gm,m=>"  ".repeat(m.length));let parts=diffLines(oldContent,newContent),output=[],oldLines=oldContent.split(`\n`),newLines=newContent.split(`\n`),maxLineNum=Math.max(oldLines.length,newLines.length),lineNumWidth=String(maxLineNum).length,oldLineNum=1,newLineNum=1,lastWasChange=!1,firstChangedLine;for(let i=0;i<parts.length;i++){let part=parts[i],raw=part.value.split(`\n`);if(raw[raw.length-1]===""&&raw.pop(),part.added||part.removed){firstChangedLine===void 0&&(firstChangedLine=newLineNum);for(let line of raw)if(part.added){let lineNum=String(newLineNum).padStart(lineNumWidth," ");output.push(`+${lineNum} ${line}`),newLineNum++}else{let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(`-${lineNum} ${line}`),oldLineNum++}lastWasChange=!0}else{let nextPartIsChange=i<parts.length-1&&(parts[i+1].added||parts[i+1].removed),hasLeadingChange=lastWasChange,hasTrailingChange=nextPartIsChange;if(hasLeadingChange&&hasTrailingChange)if(raw.length<=contextLines*2)for(let line of raw){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}else{let leadingLines=raw.slice(0,contextLines),trailingLines=raw.slice(raw.length-contextLines),skippedLines=raw.length-leadingLines.length-trailingLines.length;for(let line of leadingLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}output.push(` ${"".padStart(lineNumWidth," ")} ...`),oldLineNum+=skippedLines,newLineNum+=skippedLines;for(let line of trailingLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}}else if(hasLeadingChange){let shownLines=raw.slice(0,contextLines);for(let line of shownLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}}',
	],
	[
		'function generateDiffString2(oldContent,newContent,contextLines=4){let parts=diffLines(oldContent,newContent),output=[],oldLines=oldContent.split(`\n`),newLines=newContent.split(`\n`),maxLineNum=Math.max(oldLines.length,newLines.length),lineNumWidth=String(maxLineNum).length,oldLineNum=1,newLineNum=1,lastWasChange=!1,firstChangedLine;for(let i=0;i<parts.length;i++){let part=parts[i],raw=part.value.split(`\n`);if(raw[raw.length-1]===""&&raw.pop(),part.added||part.removed){firstChangedLine===void 0&&(firstChangedLine=newLineNum);for(let line of raw)if(part.added){let lineNum=String(newLineNum).padStart(lineNumWidth," ");output.push(`+${lineNum} ${line}`),newLineNum++}else{let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(`-${lineNum} ${line}`),oldLineNum++}lastWasChange=!0}else{let nextPartIsChange=i<parts.length-1&&(parts[i+1].added||parts[i+1].removed),hasLeadingChange=lastWasChange,hasTrailingChange=nextPartIsChange;if(hasLeadingChange&&hasTrailingChange)if(raw.length<=contextLines*2)for(let line of raw){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}else{let leadingLines=raw.slice(0,contextLines),trailingLines=raw.slice(raw.length-contextLines),skippedLines=raw.length-leadingLines.length-trailingLines.length;for(let line of leadingLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}output.push(` ${"".padStart(lineNumWidth," ")} ...`),oldLineNum+=skippedLines,newLineNum+=skippedLines;for(let line of trailingLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}}else if(hasLeadingChange){let shownLines=raw.slice(0,contextLines),skippedLines=raw.length-shownLines.length;for(let line of shownLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}skippedLines>0&&(output.push(` ${"".padStart(lineNumWidth," ")} ...`),oldLineNum+=skippedLines,newLineNum+=skippedLines)}',
		'function generateDiffString2(oldContent,newContent,contextLines=3){oldContent=oldContent.replace(/^\\t+/gm,m=>"  ".repeat(m.length)),newContent=newContent.replace(/^\\t+/gm,m=>"  ".repeat(m.length));let parts=diffLines(oldContent,newContent),output=[],oldLines=oldContent.split(`\n`),newLines=newContent.split(`\n`),maxLineNum=Math.max(oldLines.length,newLines.length),lineNumWidth=String(maxLineNum).length,oldLineNum=1,newLineNum=1,lastWasChange=!1,firstChangedLine;for(let i=0;i<parts.length;i++){let part=parts[i],raw=part.value.split(`\n`);if(raw[raw.length-1]===""&&raw.pop(),part.added||part.removed){firstChangedLine===void 0&&(firstChangedLine=newLineNum);for(let line of raw)if(part.added){let lineNum=String(newLineNum).padStart(lineNumWidth," ");output.push(`+${lineNum} ${line}`),newLineNum++}else{let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(`-${lineNum} ${line}`),oldLineNum++}lastWasChange=!0}else{let nextPartIsChange=i<parts.length-1&&(parts[i+1].added||parts[i+1].removed),hasLeadingChange=lastWasChange,hasTrailingChange=nextPartIsChange;if(hasLeadingChange&&hasTrailingChange)if(raw.length<=contextLines*2)for(let line of raw){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}else{let leadingLines=raw.slice(0,contextLines),trailingLines=raw.slice(raw.length-contextLines),skippedLines=raw.length-leadingLines.length-trailingLines.length;for(let line of leadingLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}output.push(` ${"".padStart(lineNumWidth," ")} ...`),oldLineNum+=skippedLines,newLineNum+=skippedLines;for(let line of trailingLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}}else if(hasLeadingChange){let shownLines=raw.slice(0,contextLines);for(let line of shownLines){let lineNum=String(oldLineNum).padStart(lineNumWidth," ");output.push(` ${lineNum} ${line}`),oldLineNum++,newLineNum++}}',
	],
	[
		'this.defaultEditor.onEscape=()=>{this.session.abortRetry()},this.showStatusIndicator(new RetryStatusIndicator(this.ui,event.attempt,event.maxAttempts,event.delayMs)),this.ui.requestRender();break}case"auto_retry_end":{this.retryEscapeHandler&&(this.defaultEditor.onEscape=this.retryEscapeHandler,this.retryEscapeHandler=void 0),this.clearStatusIndicator("retry"),event.success||this.showError(`Retry failed after ${event.attempt} attempts: ${event.finalError||"Unknown error"}`),this.ui.requestRender();break}',
		'this.defaultEditor.onEscape=()=>{this.session.abortRetry()},globalThis.__claudeRetry?globalThis.__claudeRetry.start(event):this.showStatusIndicator(new RetryStatusIndicator(this.ui,event.attempt,event.maxAttempts,event.delayMs)),this.ui.requestRender();break}case"auto_retry_end":{this.retryEscapeHandler&&(this.defaultEditor.onEscape=this.retryEscapeHandler,this.retryEscapeHandler=void 0),globalThis.__claudeRetry?.end(),this.clearStatusIndicator("retry"),event.success||globalThis.__claudeRetry||this.showError(`Retry failed after ${event.attempt} attempts: ${event.finalError||"Unknown error"}`),this.ui.requestRender();break}',
	],
	[
		'if(text==="/new"){this.editor.setText(""),await this.handleClearCommand();return}',
		'if(text==="/new"||text==="/clear"){this.editor.setText(""),this.clearCommandText=text,await this.handleClearCommand();return}',
	],
	[
		'{name:"new",description:"Start a new session"},',
		'{name:"new",description:"Start a new session"},{name:"clear",description:"Start a new session with empty context; loops carry over, and the old one stays in /resume"},',
	],
	[
		'lines.push(this.renderItem(item,isSelected,width,descriptionSingleLine,primaryColumnWidth))',
		'lines.push(...this.renderItem(item,isSelected,width,descriptionSingleLine,primaryColumnWidth))',
	],
	[
		'renderItem(item,isSelected,width,descriptionSingleLine,primaryColumnWidth){let prefix=isSelected?"\\u2192 ":"  ",prefixWidth=visibleWidth(prefix);if(descriptionSingleLine&&width>40){let effectivePrimaryColumnWidth=Math.max(1,Math.min(primaryColumnWidth,width-prefixWidth-4)),maxPrimaryWidth=Math.max(1,effectivePrimaryColumnWidth-PRIMARY_COLUMN_GAP),truncatedValue2=this.truncatePrimary(item,isSelected,maxPrimaryWidth,effectivePrimaryColumnWidth),truncatedValueWidth=visibleWidth(truncatedValue2),spacing=" ".repeat(Math.max(1,effectivePrimaryColumnWidth-truncatedValueWidth)),descriptionStart=prefixWidth+truncatedValueWidth+spacing.length,remainingWidth=width-descriptionStart-2;if(remainingWidth>MIN_DESCRIPTION_WIDTH){let truncatedDesc=truncateToWidth(descriptionSingleLine,remainingWidth,"");if(isSelected)return this.theme.selectedText(`${prefix}${truncatedValue2}${spacing}${truncatedDesc}`);let descText=this.theme.description(spacing+truncatedDesc);return prefix+truncatedValue2+descText}}let maxWidth=width-prefixWidth-2,truncatedValue=this.truncatePrimary(item,isSelected,maxWidth,maxWidth);return isSelected?this.theme.selectedText(`${prefix}${truncatedValue}`):prefix+truncatedValue}',
		'renderItem(item,isSelected,width,descriptionSingleLine,primaryColumnWidth){if(this.layout&&this.layout.claudeMenu){let SEL="\\x1b[38;2;153;204;255m",UNSEL="\\x1b[38;2;153;153;153m",RST="\\x1b[39m",BOLD="\\x1b[1m",NOBOLD="\\x1b[22m",color=isSelected?SEL:UNSEL,prefix="  ",prefixWidth=2;let full=item.value,bare=full.startsWith("/")?full.slice(1):full,slash="/";let effectiveWidth=Math.max(1,Math.min(primaryColumnWidth,width-prefixWidth-4)),maxNameWidth=Math.max(1,effectiveWidth-PRIMARY_COLUMN_GAP);let truncatedBare=truncateToWidth(bare,Math.max(0,maxNameWidth-visibleWidth(slash)),"");let matchPrefix=(this.matchPrefix||"").toLowerCase(),typedBare=matchPrefix.startsWith("/")?matchPrefix.slice(1):matchPrefix;let matchLen=isSelected&&typedBare&&truncatedBare.toLowerCase().startsWith(typedBare)?typedBare.length:0;let nameOut=matchLen>0?BOLD+truncatedBare.slice(0,matchLen)+NOBOLD+truncatedBare.slice(matchLen):truncatedBare;let nameWidth=visibleWidth(slash)+visibleWidth(truncatedBare),spacing=" ".repeat(Math.max(1,effectiveWidth-nameWidth)),descriptionStart=prefixWidth+nameWidth+spacing.length,remainingWidth=width-descriptionStart-2;let firstLine=color+prefix+slash+nameOut;if(descriptionSingleLine&&remainingWidth>MIN_DESCRIPTION_WIDTH){let wrap2=(text,w)=>{if(visibleWidth(text)<=w)return[text];let cut=text.length;for(let k=text.length;k>0;k--){if(visibleWidth(text.slice(0,k))<=w){cut=k;break}}let sp=text.lastIndexOf(" ",cut),l1=sp>0?text.slice(0,sp):text.slice(0,cut),rest=text.slice(l1.length).trimStart();if(rest.length===0)return[l1];return[l1,truncateToWidth(rest,w,"\\u2026")]};let wrapped=wrap2(descriptionSingleLine,remainingWidth);firstLine+=spacing+wrapped[0]+RST;if(wrapped[1]!==void 0)return[firstLine,color+" ".repeat(descriptionStart)+wrapped[1]+RST];return[firstLine]}firstLine+=RST;return[firstLine]}let prefix=isSelected?"\\u2192 ":"  ",prefixWidth=visibleWidth(prefix);if(descriptionSingleLine&&width>40){let effectivePrimaryColumnWidth=Math.max(1,Math.min(primaryColumnWidth,width-prefixWidth-4)),maxPrimaryWidth=Math.max(1,effectivePrimaryColumnWidth-PRIMARY_COLUMN_GAP),truncatedValue2=this.truncatePrimary(item,isSelected,maxPrimaryWidth,effectivePrimaryColumnWidth),truncatedValueWidth=visibleWidth(truncatedValue2),spacing=" ".repeat(Math.max(1,effectivePrimaryColumnWidth-truncatedValueWidth)),descriptionStart=prefixWidth+truncatedValueWidth+spacing.length,remainingWidth=width-descriptionStart-2;if(remainingWidth>MIN_DESCRIPTION_WIDTH){let truncatedDesc=truncateToWidth(descriptionSingleLine,remainingWidth,"");if(isSelected)return[this.theme.selectedText(`${prefix}${truncatedValue2}${spacing}${truncatedDesc}`)];let descText=this.theme.description(spacing+truncatedDesc);return[prefix+truncatedValue2+descText]}}let maxWidth=width-prefixWidth-2,truncatedValue=this.truncatePrimary(item,isSelected,maxWidth,maxWidth);return isSelected?[this.theme.selectedText(`${prefix}${truncatedValue}`)]:[prefix+truncatedValue]}',
	],
	[
		'let layout=prefix.startsWith("/")?SLASH_COMMAND_SELECT_LIST_LAYOUT:void 0,list2=new SelectList(items,this.autocompleteMaxVisible,this.theme.selectList,layout);',
		'let layout=prefix.startsWith("/")?SLASH_COMMAND_SELECT_LIST_LAYOUT:void 0,list2=new SelectList(items,this.autocompleteMaxVisible,this.theme.selectList,layout);list2.matchPrefix=prefix;',
	],
	[
		'SLASH_COMMAND_SELECT_LIST_LAYOUT={minPrimaryColumnWidth:12,maxPrimaryColumnWidth:32}',
		'SLASH_COMMAND_SELECT_LIST_LAYOUT={minPrimaryColumnWidth:30,maxPrimaryColumnWidth:30,claudeMenu:!0}',
	],
	[
		'filtered=fuzzyFilter(commandItems,prefix,item=>item.name).map(item=>({value:item.name,label:item.label,...item.description&&{description:item.description}}));return filtered.length===0?null:{items:filtered,prefix:textBeforeCursor}}',
		'filtered=(globalThis.__claudeSlashMatch?globalThis.__claudeSlashMatch(commandItems,prefix):fuzzyFilter(commandItems,prefix,item=>item.name)).map(item=>({value:item.name,label:item.label,...item.description&&{description:item.description}}));return filtered.length===0?null:{items:filtered,prefix:textBeforeCursor}}',
	],
	[
		"isWhitespace?(currentLine=tracker.getActiveCodes(),currentVisibleLength=0)",
		"isWhitespace?(currentLine=tracker.getActiveCodes(),currentVisibleLength=currentVisibleLength>=width?1:0)",
	],
	[
		"this.renderWidgetContainer(this.widgetContainerAbove,this.extensionWidgetsAbove,!0,!0),this.renderWidgetContainer(this.widgetContainerBelow,this.extensionWidgetsBelow,!1,!1)",
		"this.renderWidgetContainer(this.widgetContainerAbove,this.extensionWidgetsAbove,this.editorContainer.children[0]===this.editor,this.editorContainer.children[0]===this.editor),this.renderWidgetContainer(this.widgetContainerBelow,this.extensionWidgetsBelow,!1,!1)",
	],
	[
		"else this.disposeActiveSelector(),this.editorContainer.clear(),this.editorContainer.addChild(component),this.ui.setFocus(component),this.ui.requestRender()",
		"else this.disposeActiveSelector(),this.editorContainer.clear(),this.editorContainer.addChild(component),this.ui.setFocus(component),this.renderWidgets(),this.ui.requestRender()",
	],
	[
		"restoreEditor2=()=>{this.editorContainer.clear(),this.editorContainer.addChild(this.editor),this.editor.setText(savedText),this.ui.setFocus(this.editor),this.ui.requestRender()}",
		"restoreEditor2=()=>{this.editorContainer.clear(),this.editorContainer.addChild(this.editor),this.editor.setText(savedText),this.ui.setFocus(this.editor),this.renderWidgets(),this.ui.requestRender()}",
	],
	[
		"handleCtrlC(){let now=Date.now();now-this.lastSigintTime<500?this.shutdown():(this.clearEditor(),this.lastSigintTime=now)}handleCtrlD(){this.shutdown()}",
		'handleCtrlC(){this.claudeExitPress("Ctrl-C",()=>this.clearEditor())}handleCtrlD(){this.claudeExitPress("Ctrl-D")}claudeExitPress(key,first){let now=Date.now();if(this.claudeExitKey!==void 0&&now-this.lastSigintTime<=800){this.shutdown();return}first?.(),this.claudeExitKey=key,this.lastSigintTime=now,clearTimeout(this.claudeExitTimer),this.claudeExitTimer=setTimeout(()=>{this.claudeExitKey=void 0,this.ui.requestRender()},800),this.ui.requestRender()}claudeFooterRows(rows,width){let notice=this.claudeFooterNotice(rows);notice!==void 0&&(rows=[...rows.slice(0,1),`  ${theme.fg("muted",notice)}`,...rows.slice(2)]);for(let filter of globalThis.__claudeFooterRows??[])rows=filter(rows,width)??rows;return rows}claudeFooterNotice(rows){if(this.claudeExitKey!==void 0)return`Press ${this.claudeExitKey} again to exit`;let editor=this.editor;if(rows.length>1&&Date.now()<(editor?.claudeExpandUntil??0)){let tag=`[Pasted text #${editor.claudeExpandLast}`,text=editor.getText();if(text.includes(`${tag}]`)||text.includes(`${tag} +`))return"paste again to expand";editor.claudeExpandUntil=0}}',
	],
	[
		"this.footerContainer=new Container,this.footerContainer.addChild(this.footer),",
		"this.footerContainer=new Container,this.footerContainer.addChild(this.footer),this.footerContainer.render=(render=>width=>this.claudeFooterRows(render(width),width))(this.footerContainer.render.bind(this.footerContainer)),",
	],
	[
		'resumeCommand&&process.stdout.write(`${source_default.dim("To resume this session:")} ${resumeCommand}\n`)',
		"resumeCommand&&process.stdout.write(source_default.dim(`\nResume this session with:\n${resumeCommand}\n`))",
	],
	[
		'this.showStatus(`Tool output: ${expanded?"expanded":"collapsed"}`)}',
		"globalThis.__claudeTranscript=expanded,this.ui.requestRender()}",
	],
	[
		"this.documentContainer.addChild(this.chatContainer),this.pendingMessagesContainer=new Container,",
		"this.documentContainer.addChild(this.chatContainer),globalThis.__claudeChatView={show:messages=>{let chat=this.chatContainer,pending=this.pendingTools,view=this.claudeViewContainer??=new Container,slot=this.documentContainer.children.indexOf(chat);view.clear(),this.chatContainer=view,this.pendingTools=new Map;try{this.renderSessionItems(messages)}finally{this.chatContainer=chat,this.pendingTools=pending}view.children[0]instanceof Spacer||view.children.unshift(new Spacer(1));slot>=0&&(this.documentContainer.children[slot]=view),this.ui.requestRender()},hide:()=>{let slot=this.documentContainer.children.indexOf(this.claudeViewContainer);slot>=0&&(this.documentContainer.children[slot]=this.chatContainer),this.ui.requestRender()}},this.pendingMessagesContainer=new Container,",
	],
	[
		"this.editorContainer=new Container,this.editorContainer.addChild(this.editor),",
		"this.editorContainer=new Container,this.editorContainer.addChild(this.editor),this.editorContainer.render=(render=>width=>this.toolOutputExpanded&&this.editorContainer.children[0]===this.editor?[]:render(width))(this.editorContainer.render.bind(this.editorContainer)),",
	],
	[
		'if(content.type==="text"&&content.text.trim())this.contentContainer.addChild(new Markdown(',
		'if(content.type==="text"&&content.text.trim())this.contentContainer.addChild({render:width=>globalThis.__claudeTranscriptStamp?.(message,width)??[],invalidate(){}}),this.contentContainer.addChild(new Markdown(',
	],
	[
		"await this.rebindCurrentSession(),this.renderInitialMessages(),onThemeChange(",
		"this.claudeNoticeStart=this.chatContainer.children.length,await this.rebindCurrentSession(),this.claudeNotices=this.chatContainer.children.splice(this.claudeNoticeStart),this.renderInitialMessages(),this.chatContainer.children.push(...this.claudeNotices),onThemeChange(",
	],
	["PASTE_MARKER_REGEX=/\\[paste #", "PASTE_MARKER_REGEX=/\\[Pasted text #"],
	["PASTE_MARKER_SINGLE=/^\\[paste #", "PASTE_MARKER_SINGLE=/^\\[Pasted text #"],
	['!text.includes("[paste #")', '!text.includes("[Pasted text #")'],
	["new RegExp(`\\\\[paste #${pasteId}", "new RegExp(`\\\\[Pasted text #${pasteId}"],
	["`[paste #${x2-1}${suffixGroup}]`", '`[Pasted text #${x2-1}${suffixGroup??""}]`'],
	[
		"let pastedLines=filteredText.split(`\n`),totalChars=filteredText.length;if(pastedLines.length>10||totalChars>1e3){this.pasteCounter++;let pasteId=this.pasteCounter;this.pastes.set(pasteId,filteredText);let marker=pastedLines.length>10?`[paste #${pasteId} +${pastedLines.length} lines]`:`[paste #${pasteId} ${totalChars} chars]`;this.insertTextAtCursorInternal(marker);return}",
		"let pastedLines=filteredText.split(`\n`),totalChars=filteredText.length,expandId=this.claudeExpandLast,expandMarker=expandId===void 0?void 0:new RegExp(`\\\\[Pasted text #${expandId}( \\\\+\\\\d+ lines)?\\\\]`);if(expandMarker&&this.pastes.get(expandId)===filteredText&&expandMarker.test(this.getText())){this.claudeExpandUntil=0,this.claudeExpandLast=void 0,this.pastes.delete(expandId),this.setTextInternal(this.getText().replace(expandMarker,()=>filteredText));return}if(totalChars>800||pastedLines.length-1>Math.max(0,Math.min((this.tui?.terminal?.rows??24)-10,2))){this.pasteCounter++;let pasteId=this.pasteCounter;this.pastes.set(pasteId,filteredText);let marker=pastedLines.length>1?`[Pasted text #${pasteId} +${pastedLines.length-1} lines]`:`[Pasted text #${pasteId}]`;this.insertTextAtCursorInternal(marker),this.claudeExpandLast=pasteId,totalChars<=1e5&&(this.claudeExpandUntil=Date.now()+8e3,setTimeout(()=>this.tui?.requestRender?.(),8e3).unref?.());return}",
	],
	[
		'let cancelHint=`(${keyText("app.interrupt")} to cancel)`,label=reason==="manual"?`Compacting context... ${cancelHint}`:`${reason==="overflow"?"Context overflow detected, ":""}Auto-compacting... ${cancelHint}`;super("compaction",ui,spinner=>theme.fg("accent",spinner),text=>theme.fg("muted",text),label)',
		'let label="Compacting conversation\\u2026";super("compaction",ui,spinner=>theme.fg("mdCode",spinner),text=>theme.fg("mdCode",text),label)',
	],
	[
		'label=theme.fg("customMessageLabel","\\x1B[1m[compaction]\\x1B[22m");if(this.addChild(new Text(label,0,0)),this.addChild(new Spacer(1)),this.expanded){',
		'label=theme.fg("customMessageLabel","\\x1B[1m[compaction]\\x1B[22m");if(this.paddingX=this.paddingY=this.expanded?1:0,this.setBgFn(this.expanded?t=>theme.bg("customMessageBg",t):void 0),!this.expanded){this.addChild(new Text(theme.fg("muted","  \\u23BF \\u00a0")+"\\x1B[2mCompacted (ctrl+o to see full summary)\\x1B[22m",0,0));return}if(this.addChild(new Text(label,0,0)),this.addChild(new Spacer(1)),this.expanded){',
	],
	[
		"let firstChanged=-1,lastChanged=-1,maxLines=Math.max(newLines.length,this.previousLines.length);",
		"let reanchorTop=Math.max(0,newLines.length-height);if(newLines.length<this.previousLines.length&&reanchorTop<prevViewportTop&&!this.hasOverlayEntries&&!newLines.some(isImageLine)){logRedraw(`shrink re-anchored viewport (${prevViewportTop} -> ${reanchorTop})`);let out=new BoundedTerminalWriter(data=>this.terminal.write(data));out.append(\"\\x1B[?2026h\");let up=hardwareCursorRow-prevViewportTop;up>0?out.append(`\\x1B[${up}A`):up<0&&out.append(`\\x1B[${-up}B`);out.append(\"\\r\");for(let row=0;row<height;row++){row>0&&out.append(\"\\x1B[1B\\r\");out.append(\"\\x1B[2K\");let i=reanchorTop+row;i<newLines.length&&out.append(newLines[i])}out.append(\"\\x1B[?2026l\"),out.flush();this.hardwareCursorRow=reanchorTop+height-1,this.cursorRow=Math.max(0,newLines.length-1),this.maxLinesRendered=newLines.length,this.previousViewportTop=reanchorTop;this.positionHardwareCursor(cursorPos,newLines.length),this.previousLines=newLines,this.previousKittyImageIds=this.collectKittyImageIds(newLines),this.previousWidth=width,this.previousHeight=height;return}let firstChanged=-1,lastChanged=-1,maxLines=Math.max(newLines.length,this.previousLines.length);",
	],
	[
		"function loadNativeModifiersHelper(){if(nativeModifiersHelper!==void 0)return nativeModifiersHelper??void 0;nativeModifiersHelper=null;",
		"function loadNativeModifiersHelper(){if(nativeModifiersHelper!==void 0)return nativeModifiersHelper??void 0;nativeModifiersHelper=null;if(process.env.PI_TUI_NO_NATIVE_MODIFIERS)return;",
	],
	[
		"logRedraw(`clearOnShrink (maxLinesRendered=${this.maxLinesRendered})`),fullRender(!0);return}",
		"logRedraw(`clearOnShrink (maxLinesRendered=${this.maxLinesRendered})`),fullRender(!0);return}if(newLines.length<this.previousLines.length&&this.previousLines.some((line,i)=>i<prevViewportTop&&line!==newLines[i])){logRedraw(`shrink changed scrollback (viewportTop=${prevViewportTop})`),fullRender(!0);return}",
	],
	[
		"let bufferLength=Math.max(height,newLines.length);this.previousViewportTop=Math.max(0,bufferLength-height),this.positionHardwareCursor(cursorPos,newLines.length),",
		"let bufferLength=Math.max(height,newLines.length);this.previousViewportTop=Math.max(0,bufferLength-height),this.claudeScrolledOff=this.previousViewportTop,this.positionHardwareCursor(cursorPos,newLines.length),",
	],
	[
		"this.previousViewportTop=Math.max(prevViewportTop,finalCursorRow-height+1),",
		"this.previousViewportTop=Math.max(prevViewportTop,finalCursorRow-height+1),this.claudeScrolledOff=Math.max(this.claudeScrolledOff??0,this.previousViewportTop),",
	],
	[
		'for(let i=0;i<maxLines;i++){let oldLine=i<this.previousLines.length?this.previousLines[i]:"",newLine=i<newLines.length?newLines[i]:"";',
		'let scrolledOff=this.claudeScrolledOff??0;if(reanchorTop>prevViewportTop&&prevViewportTop<scrolledOff&&!this.hasOverlayEntries&&!newLines.some(isImageLine)&&!this.previousLines.some((line,i)=>i<prevViewportTop&&line!==newLines[i])){let top=Math.min(reanchorTop,scrolledOff);logRedraw(`grow re-anchored viewport (${prevViewportTop} -> ${top})`);let out=new BoundedTerminalWriter(data=>this.terminal.write(data));out.append("\\x1B[?2026h");let up=hardwareCursorRow-prevViewportTop;up>0?out.append(`\\x1B[${up}A`):up<0&&out.append(`\\x1B[${-up}B`);out.append("\\r");for(let row=0;row<height;row++){row>0&&out.append("\\x1B[1B\\r");out.append("\\x1B[2K"),out.append(newLines[top+row])}out.append("\\x1B[?2026l"),out.flush();prevViewportTop=viewportTop=top,hardwareCursorRow=top+height-1;this.hardwareCursorRow=hardwareCursorRow,this.previousViewportTop=top,this.maxLinesRendered=Math.max(this.maxLinesRendered,newLines.length),this.previousLines=newLines.slice(0,top+height)}for(let i=0;i<maxLines;i++){let oldLine=i<this.previousLines.length?this.previousLines[i]:"",newLine=i<newLines.length?newLines[i]:"";',
	],
	[
		'if(keybindings.matches(data,"tui.altScreen.pageUp"))return isRelease||this.scrollBy(-Math.max(1,this.getPrimaryScrollView().viewportHeight-PAGE_SCROLL_OVERLAP)),{consume:!0};if(keybindings.matches(data,"tui.altScreen.pageDown"))return isRelease||this.scrollBy(Math.max(1,this.getPrimaryScrollView().viewportHeight-PAGE_SCROLL_OVERLAP)),{consume:!0};',
		'if(keybindings.matches(data,"tui.altScreen.pageUp"))return isRelease||this.scrollBy(-Math.max(1,Math.floor((this.getPrimaryScrollView().viewportHeight-1)/2))),{consume:!0};if(keybindings.matches(data,"tui.altScreen.pageDown"))return isRelease||this.scrollBy(Math.max(1,Math.floor((this.getPrimaryScrollView().viewportHeight-1)/2))),{consume:!0};',
	],
	[
		"routeWheel(event){let remaining=event.direction*this.getWheelScrollLines(event.button),seen=new Set;",
		"claudeWheelLines(direction){let state=this.claudeWheel??={time:0,mult:3,dir:0,frac:0},now=Date.now(),gap=now-state.time,same=direction===state.dir;if(state.time=now,state.dir=direction,same&&gap<5)return 1;if(!same||gap>500)state.mult=3,state.frac=0;else{let decay=Math.pow(.5,gap/150);state.mult=Math.min(gap>=80?3:36,1+(state.mult-1)*decay+7*decay)}let total=state.mult+state.frac,lines=Math.floor(total);return state.frac=total-lines,lines}routeWheel(event){let remaining=event.direction*this.claudeWheelLines(event.direction),seen=new Set;",
	],
	[
		'text=truncateToWidth(this.scrollToEndIndicator(),availableWidth,"")',
		'text=truncateToWidth(this.scrollToEndIndicator(availableWidth),availableWidth,"")',
	],
	[
		'scrollToEndIndicator:()=>{let shortcut=keyDisplayText("tui.altScreen.bottom"),',
		'scrollToEndIndicator:width=>{if(globalThis.__claudeScrollPill)return globalThis.__claudeScrollPill(width);let shortcut=keyDisplayText("tui.altScreen.bottom"),',
	],
	[
		"screen=this.compositeScrollToEndIndicator(screen,nextLayout,width),",
		"screen=this.compositeScrollToEndIndicator(screen,nextLayout,width),screen=globalThis.__claudeStickyPrompt?.(screen,nextLayout.primaryScrollView??this.implicitScrollView,getScrollViewBox(nextLayout,nextLayout.primaryScrollView??this.implicitScrollView),width)??screen,screen=globalThis.__claudeTranscriptPaint?.(screen,nextLayout.primaryScrollView??this.implicitScrollView,getScrollViewBox(nextLayout,nextLayout.primaryScrollView??this.implicitScrollView),width)??screen,",
	],
	[
		'return{transcript,root:new VStack([{component:transcript,basis:0,grow:1,shrink:1,minSize:1},{component:dock,basis:"auto",grow:0,shrink:1,minSize:1}])}',
		'return transcript.onLayoutHeight=height=>{height!==layoutHeight&&(layoutHeight=height,aboveRows=void 0)},globalThis.__claudeViewport={transcript,root:root=new VStack([{component:transcript,basis:0,grow:1,shrink:1,minSize:1},{component:dock,basis:"auto",grow:0,shrink:1,minSize:1}])}',
	],
	[
		'function createChatViewport(options){let transcript=new ScrollView(options.document,{follow:"end",',
		'function createChatViewport(options){let above=new Container,fillRows=0,aboveRows,root,layoutHeight,rows=width=>{if(aboveRows?.width===width)return aboveRows.lines;fillRows=0;let lines=above.render(width),viewportHeight=layoutHeight??transcript.viewportHeight;fillRows=root.entries[0].grow?Math.max(0,viewportHeight+1-lines.length):0,fillRows&&(lines=above.render(width));queueMicrotask(()=>{aboveRows=void 0,transcript.viewportHeight!==viewportHeight&&transcript.requestRenderCallback?.()});return(aboveRows={width,lines}).lines};above.addChild(options.document),above.addChild({render:()=>Array(fillRows).fill(""),invalidate(){}});for(let component of[options.pendingMessages,options.status,...options.widgetsAbove===void 0?[]:[options.widgetsAbove]])above.addChild(component);let content={render:width=>rows(width).slice(0,-1),handleMouse:event=>above.handleMouse(event),invalidate:()=>above.invalidate()},margin={render:width=>rows(width).slice(-1),invalidate(){}},transcript=new ScrollView(content,{follow:"end",',
	],
	[
		"dock=new VStack([{component:options.pendingMessages,shrink:1,minSize:0},{component:options.status,shrink:1,minSize:0},...options.widgetsAbove===void 0?[]:[{component:options.widgetsAbove,shrink:1,minSize:0}],{component:options.editor,shrink:1,minSize:3},",
		"dock=new VStack([{component:margin,shrink:1,minSize:0},{component:options.editor,shrink:1,minSize:0},",
	],
	["{component:options.footer,shrink:1,minSize:1}])", "{component:options.footer,shrink:1,minSize:0}])"],
	[
		"let column=clip.x+Math.floor((availableWidth-textWidth)/2),result=[...screen];",
		"let column=clip.x+Math.ceil((availableWidth-textWidth)/2),result=[...screen];",
	],
	['${this.mouseEnabled?mouseSequence:""}', '${this.claudeMouseSequence=this.mouseEnabled?mouseSequence:""}'],
	[
		"beforeTerminalStop(_options){this.closeSearch(),",
		"afterTerminalStart(){this.claudeMouseSequence&&this.terminal.write(this.claudeMouseSequence)}beforeTerminalStop(_options){this.closeSearch(),",
	],
	[
		"list2.matchPrefix=prefix;",
		"list2.matchPrefix=prefix;layout&&globalThis.__claudeSlashPreselect&&!globalThis.__claudeSlashPreselect(prefix,items[0])&&(list2.selectedIndex=-1);",
	],
	[
		'if(kb.matches(keyData,"tui.select.up"))this.selectedIndex=this.selectedIndex===0?this.filteredItems.length-1:this.selectedIndex-1,this.notifySelectionChange();',
		'if(kb.matches(keyData,"tui.select.up"))this.selectedIndex=this.selectedIndex<=0?this.filteredItems.length-1:this.selectedIndex-1,this.notifySelectionChange();',
	],
	[
		'if(kb.matches(data,"tui.input.tab")){let selected=this.autocompleteList.getSelectedItem();',
		'if(kb.matches(data,"tui.input.tab")){let selected=this.autocompleteList.getSelectedItem()??this.autocompleteList.filteredItems[0];',
	],
	[
		"let commandName=`skill:${skill.name}`;this.skillCommands.set(commandName,skill.filePath),skillCommandList.push({name:commandName,description:this.prefixAutocompleteDescription(skill.description,skill.sourceInfo)})}",
		"let commandName=`skill:${skill.name}`,item={name:commandName,description:this.prefixAutocompleteDescription(skill.description,skill.sourceInfo)};this.skillCommands.set(commandName,skill.filePath),skillCommandList.push(globalThis.__claudeSkillItem?.(item,skill,this.getAutocompleteSourceTag(skill.sourceInfo),[...slashCommands,...templateCommands,...extensionCommands])??item)}",
	],
	[
		'_expandSkillCommand(text){if(!text.startsWith("/skill:"))return text;',
		'_expandSkillCommand(text){let end=text.indexOf(" "),bare=text.startsWith("/")?text.slice(1,end===-1?void 0:end):void 0;if(bare&&this.resourceLoader.getSkills().skills.some(s=>s.name===bare)&&!this.promptTemplates.some(t=>t.name===bare))text="/skill:"+text.slice(1);if(!text.startsWith("/skill:"))return text;',
	],
	[
		"let skillBlock=parseSkillBlock(textContent);if(skillBlock){let component=new SkillInvocationMessageComponent(skillBlock,this.getMarkdownThemeWithSettings());if(component.setExpanded(this.toolOutputExpanded),this.chatContainer.addChild(component),skillBlock.userMessage){this.chatContainer.addChild(new Spacer(1));let userComponent=new UserMessageComponent(skillBlock.userMessage,this.getMarkdownThemeWithSettings(),this.outputPad,this.getMarkdownTransformers());this.chatContainer.addChild(userComponent)}}else{let userComponent=new UserMessageComponent(textContent,this.getMarkdownThemeWithSettings(),this.outputPad,this.getMarkdownTransformers());this.chatContainer.addChild(userComponent)}",
		'let skillBlock=parseSkillBlock(textContent);skillBlock&&(textContent=`/${skillBlock.name}${skillBlock.userMessage?` ${skillBlock.userMessage}`:""}`);let userComponent=new UserMessageComponent(textContent,this.getMarkdownThemeWithSettings(),this.outputPad,this.getMarkdownTransformers());this.chatContainer.addChild(userComponent);',
	],
	[
		"descriptionSingleLine=item.description?normalizeToSingleLine(item.description):void 0;",
		'descriptionSingleLine=item.description?normalizeToSingleLine(item.description):void 0;if(this.layout&&this.layout.claudeMenu&&globalThis.__claudeSlashRow){lines.push(...globalThis.__claudeSlashRow(item,isSelected,width,descriptionSingleLine,primaryColumnWidth,this.matchPrefix||""));continue}',
	],
	[
		"if(startIndex>0||endIndex<this.filteredItems.length){let scrollText=`  (${this.selectedIndex+1}/${this.filteredItems.length})`;",
		"if(!(this.layout&&this.layout.claudeMenu)&&(startIndex>0||endIndex<this.filteredItems.length)){let scrollText=`  (${this.selectedIndex+1}/${this.filteredItems.length})`;",
	],
	[
		'let segmentKind=segmentIsSpace?"space":"word";current&&currentKind!==segmentKind&&flushCurrent(),',
		'let segmentKind=segmentIsSpace?"space":"word";segmentIsSpace&&currentKind==="word"&&pendingAnsi&&(current+=pendingAnsi,pendingAnsi=""),current&&currentKind!==segmentKind&&flushCurrent(),',
	],
	[
		'renderToken(token,width,nextTokenType,styleContext){let lines=[];switch(token.type){',
		'renderToken(token,width,nextTokenType,styleContext){let lines=[];(token.type==="paragraph"||token.type==="code")&&(nextTokenType=void 0);switch(token.type){',
	],
	[
		'errors.push("description is required"):description.length>MAX_DESCRIPTION_LENGTH2&&errors.push(`description exceeds ${MAX_DESCRIPTION_LENGTH2} characters (${description.length})`),errors}function createSkillSourceInfo(',
		'errors.push("description is required"):void 0,errors}function createSkillSourceInfo(',
	],
	[
		'this.statusContainer=new Container,this.widgetContainerAbove=new Container,',
		'this.documentContainer.addChild(this.pendingMessagesContainer),this.statusContainer=new Container,this.widgetContainerAbove=new Container,',
	],
	[
		'pendingMessages:this.pendingMessagesContainer,status:',
		'pendingMessages:new Container,status:',
	],
	[
		'[this.documentContainer,this.pendingMessagesContainer,this.statusContainer,',
		'[this.documentContainer,this.statusContainer,',
	],
	[
		'this.pendingMessagesContainer.addChild(new Spacer(1));for(let message of steeringMessages){let text=theme.fg("dim",`Steering: ${message}`);this.pendingMessagesContainer.addChild(new TruncatedText(text,1,0))}for(let message of followUpMessages){let text=theme.fg("dim",`Follow-up: ${message}`);this.pendingMessagesContainer.addChild(new TruncatedText(text,1,0))}let dequeueHint=this.getAppKeyDisplay("app.message.dequeue"),hintText=theme.fg("dim",`\\u21B3 ${dequeueHint} to edit all queued messages`);this.pendingMessagesContainer.addChild(new TruncatedText(hintText,1,0))}}',
		'for(let message of[...steeringMessages,...followUpMessages]){this.pendingMessagesContainer.addChild(new Spacer(1)),globalThis.__claudeQueuedBuild=!0;let row=new UserMessageComponent(message,this.getMarkdownThemeWithSettings(),this.outputPad,this.getMarkdownTransformers());globalThis.__claudeQueuedBuild=!1,this.pendingMessagesContainer.addChild(row)}this.pendingMessagesContainer.addChild({render:width=>new TruncatedText(theme.fg("muted",width>=39?"  ⎿  Queued · ctrl+x ctrl+s to send now":"  ctrl+x ctrl+s to send now"),0,0).render(width),invalidate(){}})}globalThis.__claudeQueued={count:steeringMessages.length+followUpMessages.length,restore:()=>this.restoreQueuedMessagesToEditor()}}',
	],
	[
		'let queuedText=allQueued.join(`\n\n`),currentText=options?.currentText??this.editor.getText(),combinedText=[queuedText,currentText].filter(t=>t.trim()).join(`\n\n`);',
		'let queuedText=allQueued.join(`\n`),currentText=options?.currentText??this.editor.getText(),combinedText=[queuedText,currentText].filter(t=>t.trim()).join(`\n`);',
	],
	[
		'lines.push(...this.renderList(itemToken,depth+1,width,styleContext)),renderedAnyLine=!0;continue}',
		'lines.push(...this.renderList(itemToken,continuationPrefix,width,styleContext)),renderedAnyLine=!0;continue}',
	],
	[
		'startNumber=typeof token.start=="number"?token.start:1;for(let i=0;i<token.items.length;i++){let item=token.items[i],isLastItem',
		'startNumber=typeof token.start=="number"?token.start:1;typeof depth=="string"&&(indent=depth);for(let i=0;i<token.items.length;i++){let item=token.items[i],isLastItem',
	],
	[
		'if(this.session.isStreaming)this.restoreQueuedMessagesToEditor({abort:!0});else if(this.session.isBashRunning)this.session.abortBash();else if(this.isBashMode)',
		'if(this.session.isStreaming){let{steering,followUp}=this.clearAllQueues(),sent=[...steering,...followUp];if(sent.length===0)this.restoreQueuedMessagesToEditor({abort:!0});else{this.updatePendingMessagesDisplay();let[first,...rest]=sent;this.session._pendingNextTurnMessages.push(...rest.map(text=>({role:"user",content:[{type:"text",text}],timestamp:Date.now()}))),this.session.abort().then(()=>this.session.prompt(first)).catch(error=>this.showError(error instanceof Error?error.message:String(error)))}}else if(this.session.isBashRunning)this.session.abortBash();else if(this.isBashMode)',
	],
	[
		'{name:"resume",description:"Resume a different session"}',
		'{name:"resume",description:"Resume a previous session"}',
	],
	[
		'this.contentContainer.addChild(this.loader),this.addChild(new DynamicBorder(borderColor))}setExpanded(expanded)',
		'this.contentContainer.addChild(this.loader),this.addChild(new DynamicBorder(borderColor))}render(width){return globalThis.__claudeBang?.(this,width)??super.render(width)}setExpanded(expanded)',
	],
	[
		':void 0,result.fullOutputPath)}catch(error){this.bashComponent&&this.bashComponent.setComplete(void 0,!1)',
		':void 0,result.fullOutputPath),result.cancelled&&globalThis.__claudeBang&&!this.editor.getText()&&this.editor.setText((excludeFromContext?"!!":"!")+command)}catch(error){this.bashComponent&&this.bashComponent.setComplete(void 0,!1)',
	],
	[
		'await this.handleBashCommand(command,isExcluded),this.isBashMode=!1,this.updateEditorBorderColor();return',
		'await this.handleBashCommand(command,isExcluded),this.isBashMode=this.editor.getText().trimStart().startsWith("!"),this.updateEditorBorderColor();return',
	],
	[
		'isBashMode=!1;bashComponent=void 0;',
		'isBashMode=!1;bashComponent=(globalThis.__claudeMode=this,void 0);',
	],
	[
		'content:[{type:"text",text:bashExecutionToText(m2)}]',
		'content:globalThis.__claudeBangBlocks?.(m2,messages)??[{type:"text",text:bashExecutionToText(m2)}]',
	],
	[
		'content:[{type:"text",text:bashExecutionToText2(m2)}]',
		'content:globalThis.__claudeBangBlocks?.(m2,messages)??[{type:"text",text:bashExecutionToText2(m2)}]',
	],
	[
		'pastes=new Map;pasteCounter=0;pasteBuffer=""',
		'pastes=new Map;get pasteCounter(){return globalThis.__claudePasteCount??0}set pasteCounter(count){globalThis.__claudePasteCount=Math.max(count,globalThis.__claudePasteCount??0)}pasteBuffer=""',
	],
	[
		"if(isPastedSegmented){let targetId=Number(isPastedSegmented[1]);",
		"if(isPastedSegmented&&(this.pastes.delete(Number(isPastedSegmented[1])),!1)){let targetId=Number(isPastedSegmented[1]);",
	],
	[
		"submitValue(){this.cancelAutocomplete();let result=this.expandPasteMarkers(this.state.lines.join(`\n`)).trim();",
		"submitValue(){this.cancelAutocomplete();let result=globalThis.__claudePasteSubmit?.(this.state.lines.join(`\n`).trim(),this.pastes)??this.expandPasteMarkers(this.state.lines.join(`\n`)).trim();",
	],
	[
		"addToHistory(text){let trimmed=text.trim();",
		"addToHistory(text){let trimmed=(globalThis.__claudePasteShown?.(text)??text).trim();",
	],
	[
		"restoreQueuedMessagesToEditor(options){let{steering,followUp}=this.clearAllQueues(),allQueued=[...steering,...followUp];",
		"restoreQueuedMessagesToEditor(options){let{steering,followUp}=this.clearAllQueues(),allQueued=[...steering,...followUp].map(text=>globalThis.__claudePasteShown?.(text)??text);",
	],
	[
		"onSubmit=async text=>{if(text=text.trim(),!!text){",
		"onSubmit=async text=>{if(text=globalThis.__claudePasteKept?.(text)??text.trim(),!!text){",
	],
	[
		'if((await this.runtimeHost.newSession()).cancelled)return;this.chatContainer.addChild(new Spacer(1)),this.chatContainer.addChild(new UserMessageComponent(this.clearCommandText??"/new"))',
		'if((await this.runtimeHost.newSession()).cancelled)return;this.chatContainer.addChild(new UserMessageComponent(this.clearCommandText??"/new"))',
	],
	[
		'renderedAnyLine||lines.push(firstPrefix),token.loose&&!isLastItem&&lines.push("")}return lines}',
		'renderedAnyLine||lines.push(firstPrefix)}return lines}',
	],
	[
		'let itemLines=this.renderToken(itemToken,itemWidth,void 0,styleContext);for(let line of itemLines)for(let wrappedLine of wrapTextWithAnsi(line,itemWidth)){let linePrefix=renderedAnyLine?continuationPrefix:firstPrefix;',
		'let isCode=itemToken.type==="code",itemLines=this.renderToken(itemToken,isCode?width:itemWidth,void 0,styleContext);for(let line of itemLines)for(let wrappedLine of wrapTextWithAnsi(line,isCode?width:itemWidth)){let linePrefix=isCode?"":renderedAnyLine?continuationPrefix:firstPrefix;',
	],
	[
		'handleMouseEvent(raw){let isMotion=(raw.button&32)!==0,type=',
		'handleMouseEvent(raw){if(globalThis.__claudeMouse?.(raw,this))return;let isMotion=(raw.button&32)!==0,type=',
	],
	[
		"this.editor.setText(\"\"),await this.handleCompactCommand(customInstructions);return}",
		"this.editor.setText(\"\"),await this.handleCompactCommand(customInstructions,text);return}",
	],
	[
		"async handleCompactCommand(customInstructions){this.clearStatusIndicator();try{await this.session.compact(customInstructions)}catch{}}",
		"async handleCompactCommand(customInstructions,text=\"/compact\"){this.clearStatusIndicator();let spacer=new Spacer(1),row=new UserMessageComponent(text,this.getMarkdownThemeWithSettings(),this.outputPad,this.getMarkdownTransformers());this.chatContainer.children.length>0&&this.chatContainer.addChild(spacer),this.chatContainer.addChild(row),this.claudeCompact={rows:[spacer,row],text},this.ui.requestRender();try{await this.session.compact(customInstructions)}catch{}}claudeCompactAbort(){let kept=this.claudeCompact;this.claudeCompact=void 0,kept&&(kept.rows.forEach(row=>this.chatContainer.removeChild(row)),this.editor.setText(kept.text))}claudeCompactError(message){this.claudeCompact=void 0;let text=message.replace(/^Compaction failed: /,\"\");this.session.messages.length===0&&/^Nothing to compact/.test(text)&&(text=\"No messages to compact\"),this.chatContainer.addChild(new Text(theme.fg(\"muted\",\"  \\u23BF \\u00a0\")+theme.fg(\"error\",\"Error: \"+text),0,0))}",
	],
	[
		"this.showStatusIndicator(new CompactionStatusIndicator(this.ui,event.reason)),this.ui.requestRender();break}case\"compaction_end\":",
		"globalThis.__claudeCompact?.start(event)||this.showStatusIndicator(new CompactionStatusIndicator(this.ui,event.reason)),this.ui.requestRender();break}case\"compaction_end\":",
	],
	[
		"this.clearStatusIndicator(\"compaction\"),event.aborted)event.reason===\"manual\"?this.showError(\"Compaction cancelled\"):this.showStatus(\"Auto-compaction cancelled\");else if(event.result){let entries=this.sessionManager.buildContextEntries();if(entries[0]?.type!==\"compaction\")throw new Error(\"Completed compaction is missing from the session context\");this.chatContainer.clear(),this.renderSessionEntries(entries.slice(1)),this.addMessageToChat(createCompactionSummaryMessage(event.result.summary,event.result.tokensBefore,new Date().toISOString())),event.result.usage&&",
		"this.clearStatusIndicator(\"compaction\"),globalThis.__claudeCompact?.end(),event.aborted)event.reason===\"manual\"?this.claudeCompactAbort():this.showStatus(\"Auto-compaction cancelled\");else if(event.result){let entries=this.sessionManager.buildContextEntries();if(entries[0]?.type!==\"compaction\")throw new Error(\"Completed compaction is missing from the session context\");let summaryRow=new CompactionSummaryMessageComponent(createCompactionSummaryMessage(event.result.summary,event.result.tokensBefore,new Date().toISOString()),this.getMarkdownThemeWithSettings());summaryRow.setExpanded(this.toolOutputExpanded),this.claudeCompact=void 0,this.chatContainer.addChild(summaryRow),(globalThis.__claudeCompactRows?.(event.result)??[]).forEach(row=>this.chatContainer.addChild(row)),event.result.usage&&",
	],
	[
		"else event.errorMessage&&(event.reason===\"manual\"?this.showError(event.errorMessage):(",
		"else event.errorMessage&&(event.reason===\"manual\"?this.claudeCompactError(event.errorMessage):(",
	],
	[
		"createJiti(import.meta.url,{moduleCache:!1,...isBunBinary",
		'createJiti(import.meta.url,{moduleCache:!1,fsCache:getAgentDir()+"/jiti-cache",...isBunBinary',
	],
];

const check = process.argv.includes("--check");
let failed = false;
let seen = 0;
for (const install of INSTALLS) {
	const chunks = path.join(install, "dist/bundle/chunks");
	if (!existsSync(chunks)) continue;
	for (const name of readdirSync(chunks)) {
		const file = path.join(chunks, name);
		let src = readFileSync(file, "utf8");
		if (!src.includes(MARKER)) continue;
		seen++;
		let present = 0;
		for (const [from, to] of EDITS) {
			if (src.includes(to)) {
				present++;
				continue;
			}
			const count = src.split(from).length - 1;
			if (count !== 1) {
				console.error(`${file}: expected 1 match, found ${count} for ${from.slice(0, 50)}…`);
				failed = true;
				continue;
			}
			if (!check) {
				src = src.replace(from, to);
				present++;
			}
		}
		if (check) {
			console.log(`${present === EDITS.length ? "ok" : "MISSING"} - ${file}: ${present}/${EDITS.length} edits present`);
			if (present !== EDITS.length) failed = true;
		} else if (!failed) {
			writeFileSync(file, src);
			console.log(`ok - patched ${file}`);
		}
	}
}
if (seen === 0) {
	console.error("no pi-coding-agent chunk with AssistantMessageComponent found");
	failed = true;
}
process.exit(failed ? 1 : 0);
