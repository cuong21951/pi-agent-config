import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { PI_DIR } from "../../scripts/pi-installs.mjs";

const { createJiti } = await import(pathToFileURL(path.join(PI_DIR, "node_modules/jiti/lib/jiti-static.mjs")).href);
const jiti = createJiti(import.meta.url, {
	alias: {
		"@earendil-works/pi-coding-agent": path.join(PI_DIR, "dist/index.js"),
		"@earendil-works/pi-tui": path.join(PI_DIR, "node_modules/@earendil-works/pi-tui/dist/index.js"),
	},
});

const here = path.dirname(fileURLToPath(import.meta.url));
const { promptLines, withArgumentHint, argumentHint, editorName, externalEditorCommand, stepHint, hintShowing, hintRow, NO_HINT, HINT_MS, default: install } = await jiti.import(path.join(here, "index.ts"));
const { CustomEditor } = await jiti.import(path.join(PI_DIR, "dist/index.js"));
const { KeybindingsManager } = await jiti.import(path.join(PI_DIR, "dist/core/keybindings.js"));
const { setKeybindings } = await jiti.import(path.join(PI_DIR, "node_modules/@earendil-works/pi-tui/dist/keybindings.js"));

const keybindings = KeybindingsManager.create(path.join(process.env.USERPROFILE ?? "", ".pi/agent"));
setKeybindings(keybindings);
const ANSI = /\x1b\[[0-9;]*m/g;
const plain = (s: string) => s.replace(ANSI, "");
const id = (t: string) => t;

{
	const rows = promptLines(["────────", "hi      ", "────────", "auto1"], id);
	assert.deepEqual(rows, ["auto1", "──────────", "❯ hi      ", "──────────"], "rules stretch to full width, text gets the prompt, autocomplete rows move above the box with no gap");
}

{
	const { bangBox } = await jiti.import(path.join(here, "index.ts"));
	assert.deepEqual(promptLines(bangBox(["────────", "!ls     ", "────────"]), id, "! "), ["──────────", "! ls      ", "──────────"], "in bash mode the mark is \"!\" and the typed \"!\" is not drawn twice, like Claude 2.1.289");
	assert.equal(bangBox(["────────", "ls      ", "────────"]), undefined, "ordinary text keeps the prompt");
	assert.equal(bangBox(["────────", "\x1b[7m!\x1b[27mls", "────────"]), undefined, "with the cursor on the \"!\" the row is left as typed");
}

{
	const rows = promptLines(["────────", "hi      ", "────────", "auto1", "auto2"], id);
	assert.deepEqual(rows.slice(0, 2), ["auto1", "auto2"], "every autocomplete row moves above the box, not just the first");
	assert.equal(rows[2], "──────────", "the top rule sits directly under the menu, no blank row between");
}

{
	const rows = promptLines(["─── ↑ 2 more ───", "a", "b", "────────────────"], id);
	assert.equal(rows[0], "─── ↑ 2 more ─────", "scroll indicator survives inside the top rule");
	assert.equal(rows[1], "❯ a", "first row carries the prompt, a no-break space after the glyph like Claude 2.1.280's input row");
	assert.equal(rows[2], "  b", "later rows align under the text");
	assert.equal(rows[3], "──────────────────");
}

{
	const rows = promptLines(["────────", "hi", "────────"], id, "<busy>");
	assert.equal(rows[1], "<busy>hi", "a custom prompt mark (the busy-turn colour) replaces the default one");
}

{
	const { commandMatchLength, colourCommand } = await jiti.import(path.join(here, "index.ts"));
	const names = ["clear", "clone", "model"];
	assert.equal(commandMatchLength("/clear", names), 6, "a bare known command matches its full length");
	assert.equal(commandMatchLength("/clear now please", names), 6, "arguments after the command are not part of the match, like Claude's measured '/clear now please' (only '/clear' turns 99ccff)");
	assert.equal(commandMatchLength("/clear/notarealcommand", names), 6, "a known name still matches even glued to trailing text with no separating space, like Claude's measured capture");
	assert.equal(commandMatchLength("/notarealcommand", names), 0, "an unrecognised /word gets no match at all, like Claude's measured '/notarealcommand' (plain colour throughout)");
	assert.equal(commandMatchLength("hello world", names), 0, "plain text with no leading slash gets no match");
	assert.equal(commandMatchLength("@README.md check this", names), 0, "an @mention gets no match either, like Claude's measured capture (plain colour throughout)");
	assert.equal(commandMatchLength("/clone", names), 6, "the longest matching name wins when more than one name could be a prefix");
	const { noMatchRow, promptLines } = await jiti.import(path.join(here, "index.ts"));
	const grey = (t: string) => `<grey>${t}</grey>`;
	assert.deepEqual(noMatchRow("/notarealcommand", grey), ['<grey>  No commands match "/notarealcommand"</grey>'], "an unmatched command token gets Claude 2.1.280's grey row (suggestionsEmptyMessage)");
	assert.deepEqual(noMatchRow("/", grey), [], "a bare slash has no message: Claude needs more than one character");
	assert.deepEqual(noMatchRow("/clear now", grey), [], "arguments are not a command token");
	assert.deepEqual(noMatchRow("hello", grey), [], "plain text is not a command");
	assert.deepEqual(noMatchRow("/cle", grey, ["clear"]), [], "a token that starts a known command never gets the message, even when the menu is closed");
	assert.deepEqual(promptLines(["────", "/x", "────"], id, "❯ ", undefined, ["msg"]).slice(0, 2), ["msg", "──────"], "the message sits where the menu would, only when the menu is empty");
	assert.deepEqual(promptLines(["────", "/c", "────", "menu"], id, "❯ ", undefined, ["msg"])[0], "menu", "a real menu wins");
	const blue = (t: string) => `<blue>${t}</blue>`;
	assert.equal(colourCommand("/clear now please", { names, paint: blue }), "<blue>/clear</blue> now please", "only the matched command prefix is painted; the rest keeps the line's own text");
	assert.equal(colourCommand("hello world", { names, paint: blue }), "hello world", "no match leaves the line untouched");
	assert.equal(colourCommand("/clear\x1b_pi:c\x07\x1b[7m \x1b[27m", { names, paint: blue }), "<blue>/clear</blue>\x1b_pi:c\x07\x1b[7m \x1b[27m", "the editor's cursor marker and inverse-video cursor after the command survive the colouring");
	assert.equal(colourCommand("/cl\x1b[7me\x1b[27mar x", { names, paint: blue }), "<blue>/cl\x1b[7me\x1b[27mar</blue> x", "a cursor inside the command keeps its inverse video");
}

{
	const tui = { requestRender() {}, terminal: { rows: 40, columns: 80 } };
	const theme = { borderColor: id, selectList: {} };
	let factory: any;
	let onInput: any;
	let typed = "";
	let handler: any;
	install({ on: (n: string, fn: any) => { if (n === "session_start") handler = fn; }, getCommands: () => [{ name: "clear" }, { name: "model" }] });
	handler({}, { hasUI: true, ui: { getEditorComponent: () => undefined, setEditorComponent: (f: any) => { factory = f; }, onTerminalInput: (fn: any) => { onInput = fn; }, getEditorText: () => typed, theme: { fg: (_role: string, text: string) => text } } });
	const editor = factory(tui, theme, keybindings);
	assert.ok(editor instanceof CustomEditor, "falls back to pi's CustomEditor when nothing else owns the editor");
	editor.setText("hello");
	const lines: string[] = editor.render(40).map(plain);
	assert.equal(lines[0], "─".repeat(40), "top rule spans the full width");
	assert.match(lines[1], /^❯ hello/, "real editor row carries the prompt");
	assert.equal(lines[lines.length - 1], "─".repeat(40), "bottom rule spans the full width");
	for (const line of lines) assert.equal(line.length, 40, `real editor row fits width: ${JSON.stringify(line)}`);
	editor.setText("/clear");
	const commandLine = editor.render(40)[1] as string;
	assert.ok(commandLine.includes("\x1b[38;2;153;204;255m/clear\x1b[39m"), `real editor row paints a known typed command 99ccff, like Claude 2.1.280's measured '/clear' run: ${JSON.stringify(commandLine)}`);
}

{
	const { placeholderText, withPlaceholder } = await jiti.import(path.join(here, "index.ts"));
	assert.equal(placeholderText("abc"), 'Try "fix lint errors"', "Claude 2.1.283's f4r: the example is picked by (|hash(session id)| >>> 8) % 8, hash being its QJ string hash");
	assert.equal(placeholderText("session-7"), 'Try "how does <filepath> work?"', "another session id lands on another of the eight examples, <filepath> standing in for the example files Claude never collects on win32");
	const examples = new Set(Array.from({ length: 4000 }, (_, i) => placeholderText(`session-${i}-0123456789`)));
	assert.ok(examples.has('Try "edit <filepath> to…"') && examples.has('Try "create a util logging.py that…"') && examples.size === 8, "Claude 2.1.332 ends the two open-ended examples with the ellipsis character, not three dots (measured m4a-keys: Try \"edit <filepath> to…\")");
	const rows = withPlaceholder(["────────────────────────────", "\x1b_pi:c\x07\x1b[7m \x1b[0m                           ", "────────────────────────────"], 'Try "x"');
	assert.equal(rows[1], '\x1b_pi:c\x07\x1b[2mTry "x"\x1b[22m' + " ".repeat(21), "the empty row becomes the dim example, the hardware cursor marker kept in front and the inverse-video cursor dropped (Claude parks its real cursor on the T)");
	assert.equal(plain(rows[1]).replace(/\x1b_[^\x07]*\x07/g, "").length, 28, "the row keeps its width");
}

{
	const tui = { requestRender() {}, terminal: { rows: 40, columns: 80 } };
	const theme = { borderColor: id, selectList: {} };
	const handlers: Record<string, any> = {};
	let factory: any;
	let onInput: any;
	let typed = "";
	install({ on: (n: string, fn: any) => { handlers[n] = fn; }, getCommands: () => [] });
	const start = (entries: unknown[]) => handlers.session_start({}, { hasUI: true, sessionManager: { getEntries: () => entries, getSessionId: () => "abc" }, ui: { getEditorComponent: () => undefined, setEditorComponent: (f: any) => { factory = f; }, onTerminalInput: (fn: any) => { onInput = fn; }, getEditorText: () => typed, theme: { fg: (_role: string, text: string) => text } } });
	const row = () => plain(factory(tui, theme, keybindings).render(40)[1]).replace(/\x1b_[^\x07]*\x07/g, "");
	start([]);
	assert.equal(row(), '❯ Try "fix lint errors"'.padEnd(40), "an empty box in a fresh session shows the dim example, like Claude's M0 modes/plan captures");
	start([{ type: "message" }]);
	assert.equal(row().trim(), "❯", "a session with messages shows no example (Claude's hasMessages)");
	start([]);
	handlers.input({ text: "hi", source: "interactive" });
	assert.equal(row().trim(), "❯", "after the first submit no example again, even in a new session (Claude's submitCount outlives /clear)");
	install({ on: (n: string, fn: any) => { handlers[n] = fn; }, getCommands: () => [] });
	start([]);
	assert.equal(row().trim(), "❯", "a reloaded extension (pi's /clear starts a fresh runtime) still knows a prompt was sent");
	const restored: number[] = [];
	(globalThis as any).__claudeQueued = { count: 2, restore: () => restored.push(1) };
	assert.equal(row(), "❯ Press up to edit queued messages".padEnd(40), "while a message waits the empty box shows Claude's dim queued placeholder, even after the first prompt");
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.deepEqual(onInput("[A"), { consume: true }, "Up with a message queued is taken");
	assert.equal(restored.length, 1, "and pulls the queue back into the box");
	assert.equal(onInput("a"), undefined, "other keys pass");
	(globalThis as any).__claudeQueued = { count: 0, restore: () => restored.push(1) };
	assert.equal(onInput("[A"), undefined, "an empty queue leaves Up to the editor");
	assert.equal(row().trim(), "❯", "the placeholder is gone once nothing waits");
	delete (globalThis as any).__claudeQueued;
}

{
	const box = ["────────────────────", "/model              ", "────────────────────"];
	const hinted = withArgumentHint(box, "/model ", (t: string) => `<${t}>`);
	assert.equal(hinted[1], "/model  <[model]>     ", "Claude 2.1.283 draws \"/model  [model]\": the hint starts after the typed space and the cursor cell, muted, the row keeps its width");
	assert.equal(argumentHint("/effort "), "[low|medium|high|xhigh|max|auto]", "the effort hint is Claude's own text, measured");
	assert.equal(argumentHint("/model"), undefined, "no trailing space, no hint (Claude shows the menu instead)");
	assert.equal(argumentHint("/model x"), undefined, "typed arguments hide the hint");
	assert.equal(argumentHint("/tree "), undefined, "a command Claude has no hint for shows none (measured: /tree, /settings, /hotkeys)");
	assert.equal(argumentHint("/import "), undefined, "pi's /import takes a session file, so Claude's codex|gemini|cursor hint stays off");
	assert.equal(withArgumentHint(["──────────", "/resume   ", "──────────"], "/resume ", (t: string) => t)[1], "/resume  …", "a hint wider than the row is cut with an ellipsis (Claude's truncate-end)");
	assert.deepEqual(withArgumentHint(box, "hello", (t: string) => t), box, "plain text is untouched");
}

{
	assert.equal(editorName("notepad"), "Notepad", "Windows' default editor is named like Claude 2.1.289's `ctrl+g to edit in Notepad`");
	assert.equal(editorName("code"), "VS Code", "Claude's editor table names `code` VS Code");
	assert.equal(editorName("code -w"), "VS Code", "the first word names an editor with arguments");
	assert.equal(externalEditorCommand({}, "win32"), "notepad", "pi's external editor falls back to notepad on Windows");
	assert.equal(externalEditorCommand({ EDITOR: "vim", VISUAL: "code" }, "linux"), "code", "VISUAL beats EDITOR");
	const hint = stepHint(NO_HINT, true, 1000);
	assert.equal(hintShowing(hint, 1000 + HINT_MS - 1), true, "the hint shows 5 s (timeoutMs 5000) after the box turns multi-line (measured 2026-10-05: there at 4.5 s, gone at 5.5 s)");
	assert.equal(hintShowing(hint, 1000 + HINT_MS), false, "and is gone at 5 s even though the text is still multi-line");
	assert.equal(stepHint(hint, true, 9000), hint, "typing a third row does not restart the timer (measured: nothing new on a third row after expiry)");
	assert.deepEqual(stepHint(hint, false, 2000), NO_HINT, "back to one line removes it and the next multi-line text shows it again (measured: `again` snapshot)");
	assert.equal(hintShowing({ ...hint, dismissed: true }, 1500), false, "Esc's `esc again to clear` notice displaces the hint for good (measured: blank at 2.9 s)");
	assert.equal(hintRow("notepad", 132, id), " ".repeat(105) + "ctrl+g to edit in Notepad", "right-aligned, two columns from the edge: 105 spaces at 132 like Claude's row");
}

console.log("claude-input selftest: all assertions passed");
