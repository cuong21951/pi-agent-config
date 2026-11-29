import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { decodeKittyPrintable, getKeybindings, isKeyRelease, matchesKey, sliceByColumn, stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { TranscriptView } from "../claude-footer/index.ts";
import { promptText } from "../claude-scroll/index.ts";

export type Hit = { row: number; col: number; width: number };
export type Group = { message: number; top: number; first: number; count: number };
export type Search = { query: string; hits: Hit[]; groups: Group[]; ptr: number; ord: number; armed: boolean };
type Paint = (role: string, text: string) => string;
type ScrollView = {
	scrollTop: number;
	viewportHeight: number;
	contentHeight: number;
	isFollowingEnd: boolean;
	scrollBy(lines: number): number;
	scrollTo(top: number): void;
	scrollToStart(): void;
	scrollToEnd(): void;
	requestRenderCallback?: () => void;
};
type Box = { scrollContentLines?: readonly string[]; rect: { x: number; y: number; width: number; height: number }; clip: { y: number; height: number } };
type Bar = { text: string; anchor: number };

const ZONE = /^(?:\x1b\]133;[ABC](?:\x07|\x1b\\))+/;
const POINTER = "❯";
const JUMP_ROWS = 5;
const PROMPT_ROWS = 1;
const CHROME_ROWS = 1;
const STATUS_MS = 4000;
const PLACEHOLDER = "Search transcript…";
const SEARCH_GLYPH = "⌕";
const GUTTER = "  ";
const HIT = ["\x1b[7m", "\x1b[27m"];
const CURRENT_HIT = ["\x1b[7;1;4;33m", "\x1b[27;22;24;39m"];
const ALT_SCREEN_KEYS = [
	"tui.altScreen.pageUp",
	"tui.altScreen.pageDown",
	"tui.altScreen.halfPageUp",
	"tui.altScreen.halfPageDown",
	"tui.altScreen.lineUp",
	"tui.altScreen.lineDown",
	"tui.altScreen.previousPrompt",
	"tui.altScreen.nextPrompt",
	"tui.altScreen.search",
	"tui.altScreen.top",
	"tui.altScreen.bottom",
];
const NAMED_KEYS = ["escape", "enter", "backspace", "up", "down", "left", "right", "pageUp", "pageDown", "home", "end", "ctrl+home", "ctrl+end", "ctrl+u", "ctrl+d", "ctrl+f", "ctrl+b", "ctrl+n", "ctrl+p"];

const startsMessage = (line: string) => (ZONE.exec(line)?.[0] ?? "").includes("133;A");
const plain = (line: string) => stripTerminalSequences(line);

export function editorName(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): string {
	const configured = env.VISUAL || env.EDITOR;
	return configured ? basename(configured.split(" ")[0]).replace(/\.(exe|cmd|bat)$/i, "") : platform === "win32" ? "notepad" : "editor";
}

export function helpHints(editor: string): string[] {
	return ["q/ctrl+o to exit", "? to close", "↑/↓/j/k to scroll", "ctrl+u/d to move half a page", "space/b to move a page", "g/G to go to top/bottom", "{/} to jump between prompts", "/ to search", "n/N to cycle matches", "[ to print to scrollback", `v to open in ${editor}`];
}

export function helpCard(width: number, editor: string, paint: Paint): string[] {
	const hints = helpHints(editor);
	let columns: string[][] = [hints];
	for (let perColumn = 3; ; perColumn++) {
		columns = Array.from({ length: Math.ceil(hints.length / perColumn) }, (_, index) => hints.slice(index * perColumn, (index + 1) * perColumn));
		const widths = columns.map((column) => Math.max(...column.map((hint) => visibleWidth(hint))));
		if (4 + 4 * (columns.length - 1) + widths.reduce((sum, each) => sum + each, 0) <= width || columns.length <= 1) {
			return Array.from({ length: columns[0].length }, (_, row) => paint("muted", truncateToWidth(GUTTER + columns.map((column, index) => (column[row] ?? "").padEnd(widths[index])).join("    ").trimEnd(), width, "")));
		}
	}
}

export function barStatus(width: number, query: string, cur: number, count: number): string {
	const found = count > 0 ? `${cur} of ${count}` : query ? "no matches" : "";
	return [found, width >= 70 && count > 0 ? "enter to keep" : "", width >= 50 ? "esc to cancel" : ""].filter(Boolean).join(" · ");
}

export function barRow(width: number, query: string, cur: number, count: number, paint: Paint): string {
	const status = barStatus(width, query, cur, count);
	const room = Math.max(1, width - GUTTER.length - visibleWidth(status) - 4);
	const cursor = "\x1b[7m \x1b[27m";
	const input = query ? truncateToWidth(`${SEARCH_GLYPH} ${query}`, room - 1, "") + cursor : `${SEARCH_GLYPH} \x1b[7m${paint("muted", PLACEHOLDER[0])}\x1b[27m${paint("muted", PLACEHOLDER.slice(1))}`;
	const gap = Math.max(0, room - visibleWidth(input));
	return GUTTER + input + " ".repeat(gap) + GUTTER + paint("muted", status) + GUTTER;
}

export function findHits(rows: readonly string[], query: string): Hit[] {
	const needle = query.toLowerCase();
	const hits: Hit[] = [];
	if (!needle) return hits;
	rows.forEach((text, row) => {
		const lower = text.toLowerCase();
		for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length)) {
			hits.push({ row, col: visibleWidth(text.slice(0, at)), width: visibleWidth(text.slice(at, at + needle.length)) });
		}
	});
	return hits;
}

export function messageStarts(lines: readonly string[]): number[] {
	return lines.flatMap((line, row) => (startsMessage(line) ? [row] : []));
}

export function messageTop(lines: readonly string[], start: number): number {
	return plain(lines[start]).trim() === "" ? start + 1 : start;
}

export function groupHits(hits: readonly Hit[], lines: readonly string[]): Group[] {
	const starts = messageStarts(lines);
	const groups: Group[] = [];
	let message = -1;
	hits.forEach((hit, index) => {
		while (message + 1 < starts.length && starts[message + 1] <= hit.row) message++;
		const last = groups[groups.length - 1];
		if (last?.message === message) last.count++;
		else groups.push({ message, top: message < 0 ? 0 : messageTop(lines, starts[message]), first: index, count: 1 });
	});
	return groups;
}

export function nearestGroup(groups: readonly Group[], anchor: number): number {
	let best = 0;
	let distance = Number.POSITIVE_INFINITY;
	groups.forEach((group, index) => {
		const away = Math.abs(group.top - anchor);
		if (away <= distance) {
			distance = away;
			best = index;
		}
	});
	return best;
}

export function newSearch(lines: readonly string[], query: string, anchor: number): Search {
	const hits = findHits(lines.map(plain), query);
	const groups = groupHits(hits, lines);
	const ptr = nearestGroup(groups, anchor);
	return { query, hits, groups, ptr, ord: Math.max(0, (groups[ptr]?.count ?? 1) - 1), armed: true };
}

export function currentIndex(search: Search): number {
	const group = search.groups[search.ptr];
	return group ? group.first + search.ord : -1;
}

export function stepSearch(search: Search, direction: 1 | -1): boolean {
	const group = search.groups[search.ptr];
	if (!group) return false;
	const next = search.ord + direction;
	if (search.armed && next >= 0 && next < group.count) {
		search.ord = next;
		return false;
	}
	search.ptr = (search.ptr + direction + search.groups.length) % search.groups.length;
	search.ord = direction > 0 ? 0 : search.groups[search.ptr].count - 1;
	search.armed = true;
	return true;
}

export function promptTops(lines: readonly string[]): { top: number; height: number; message: number }[] {
	const found: { top: number; height: number; message: number }[] = [];
	messageStarts(lines).forEach((row, message) => {
		if (!plain(lines[row]).startsWith(`${POINTER} `)) return;
		const text = promptText(lines, row);
		if (!text || text.startsWith("/")) return;
		let end = row;
		while (end + 1 < lines.length && !(ZONE.exec(lines[end])?.[0] ?? "").includes("133;B")) end++;
		found.push({ top: row, height: end - row + 1, message });
	});
	return found;
}

export function jumpPrompt(lines: readonly string[], scrollTop: number, direction: 1 | -1, focus?: number): { scrollTop: number; message: number } | undefined {
	const prompts = promptTops(lines);
	const starts = messageStarts(lines);
	const current = focus ?? Math.max(0, starts.filter((start) => messageTop(lines, start) <= scrollTop).length - 1);
	const target = direction > 0 ? prompts.find((prompt) => prompt.message > current) : [...prompts].reverse().find((prompt) => (focus === undefined ? prompt.top + prompt.height < scrollTop : prompt.message < focus));
	return target && { scrollTop: Math.max(0, target.top - PROMPT_ROWS), message: target.message };
}

export function paintHits(screen: string[], hits: readonly Hit[], current: number, scrollTop: number, box: Pick<Box, "rect" | "clip">): string[] {
	const result = [...screen];
	const lastRow = box.clip.y + box.clip.height;
	hits.forEach((hit, index) => {
		const row = box.rect.y + hit.row - scrollTop;
		if (row < box.clip.y || row >= lastRow || row >= result.length) return;
		const line = result[row];
		const total = visibleWidth(line);
		const start = box.rect.x + hit.col;
		const end = Math.min(total, start + hit.width);
		if (end <= start) return;
		const [on, off] = index === current ? CURRENT_HIT : HIT;
		const shown = sliceByColumn(line, start, end - start, true).replace(/\x1b\[[0-9;]*m/g, (code) => `${code}${on}`);
		result[row] = `${sliceByColumn(line, 0, start, true)}${on}${shown}${off}${sliceByColumn(line, end, Math.max(0, total - end), true)}`;
	});
	return result;
}

export function transcriptText(lines: readonly string[]): string {
	return lines.map((line) => plain(line).trimEnd()).join("\n");
}

function keyName(data: string): string | undefined {
	return NAMED_KEYS.find((name) => matchesKey(data, name as never));
}

function typed(data: string): string | undefined {
	return decodeKittyPrintable(data) ?? (/^[^\x00-\x1f\x7f]+$/.test(data) ? data : undefined);
}

export default function (pi: ExtensionAPI) {
	const globals = globalThis as unknown as {
		__claudeTranscript?: boolean;
		__claudeViewport?: { transcript: ScrollView };
		__claudeTranscriptPaint?: unknown;
		__claudeTranscriptView?: unknown;
		__claudeTranscriptKeys?: unknown;
		__claudeStickyPrompt?: unknown;
		__claudeScrollPill?: unknown;
	};
	let exitTranscript = () => {};
	let on = false;
	let saved: Record<string, unknown> | undefined;
	let chrome: { sticky: unknown; pill: unknown } | undefined;
	let help = false;
	let bar: Bar | undefined;
	let search: Search | undefined;
	let committed = "";
	let status: string | undefined;
	let statusTimer: ReturnType<typeof setTimeout> | undefined;
	let lines: readonly string[] = [];
	let shownWidth = 0;
	let lastLanding = -1;
	let jumped: { scrollTop: number; message: number } | undefined;
	let paint: Paint = (_role, text) => text;

	const view = () => globals.__claudeViewport?.transcript;
	const redraw = () => view()?.requestRenderCallback?.();
	const pageRows = (scroll: ScrollView) => Math.max(1, scroll.viewportHeight - CHROME_ROWS);
	const anchorOf = (scroll: ScrollView) => (scroll.isFollowingEnd ? Math.max(0, scroll.contentHeight - scroll.viewportHeight) : scroll.scrollTop);

	function reset() {
		help = false;
		bar = undefined;
		search = undefined;
		committed = "";
		status = undefined;
		clearTimeout(statusTimer);
	}

	function restartSearch() {
		bar = undefined;
		search = undefined;
		committed = "";
	}

	function sync() {
		const now = globals.__claudeTranscript === true;
		if (now === on) return;
		on = now;
		view()?.scrollToEnd();
		const keybindings = getKeybindings();
		if (on) {
			saved = keybindings.getUserBindings();
			keybindings.setUserBindings({ ...saved, ...Object.fromEntries(ALT_SCREEN_KEYS.map((key) => [key, []])) });
			chrome = { sticky: globals.__claudeStickyPrompt, pill: globals.__claudeScrollPill };
			globals.__claudeStickyPrompt = (screen: string[]) => screen;
			globals.__claudeScrollPill = () => "";
			return;
		}
		if (saved) keybindings.setUserBindings(saved);
		saved = undefined;
		if (chrome) {
			globals.__claudeStickyPrompt = chrome.sticky;
			globals.__claudeScrollPill = chrome.pill;
		}
		chrome = undefined;
		reset();
	}

	function reveal(scroll: ScrollView, messageChanged: boolean) {
		if (!search) return;
		const group = search.groups[search.ptr];
		const hit = search.hits[currentIndex(search)];
		if (!group || !hit) return;
		if (messageChanged) scroll.scrollTo(Math.max(0, group.top - JUMP_ROWS));
		if (hit.row < scroll.scrollTop || hit.row >= scroll.scrollTop + pageRows(scroll)) scroll.scrollTo(Math.max(0, hit.row - JUMP_ROWS));
	}

	function runSearch(query: string, anchor: number) {
		const scroll = view();
		search = query ? newSearch(lines, query, anchor) : undefined;
		if (scroll && search) reveal(scroll, true);
		lastLanding = scroll?.scrollTop ?? -1;
		redraw();
	}

	function setStatus(text: string) {
		status = text;
		clearTimeout(statusTimer);
		statusTimer = setTimeout(() => {
			status = undefined;
			redraw();
		}, STATUS_MS);
		redraw();
	}

	function openEditor() {
		const dir = join(tmpdir(), "claude");
		mkdirSync(dir, { recursive: true });
		const path = join(dir, `cc-transcript-${randomBytes(8).toString("hex")}.txt`);
		writeFileSync(path, transcriptText(lines));
		const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === "win32" ? "notepad" : "");
		if (!editor) return setStatus(`wrote ${path} · no $VISUAL/$EDITOR set`);
		spawn(`${editor} "${path}"`, { shell: true, detached: true, stdio: "ignore" }).on("error", () => {}).unref();
		setStatus(`opening ${path}`);
	}

	function repeated(text: string, key: string): number {
		return text.length > 0 && text === key.repeat(text.length) ? text.length : 0;
	}

	function jump(scroll: ScrollView, direction: 1 | -1, count: number) {
		for (let step = 0; step < count; step++) {
			const focus = jumped && jumped.scrollTop === scroll.scrollTop ? jumped.message : undefined;
			const target = jumpPrompt(lines, scroll.scrollTop, direction, focus);
			if (!target) continue;
			scroll.scrollTo(target.scrollTop);
			jumped = { scrollTop: scroll.scrollTop, message: target.message };
		}
		if (search) search.armed = false;
	}

	function navigate(scroll: ScrollView, direction: 1 | -1, count: number) {
		if (!search || search.hits.length === 0) return;
		if (search.armed && scroll.scrollTop !== lastLanding) search.armed = false;
		for (let step = 0; step < count; step++) reveal(scroll, stepSearch(search, direction));
		lastLanding = scroll.scrollTop;
	}

	function barKey(name: string | undefined, text: string | undefined) {
		if (!bar) return;
		if (name === "escape" || (name === "backspace" && bar.text === "")) {
			const anchor = bar.anchor;
			bar = undefined;
			runSearch(committed, anchor);
			return;
		}
		if (name === "enter") {
			const found = (search?.hits.length ?? 0) > 0;
			committed = found ? bar.text : "";
			if (!found) search = undefined;
			bar = undefined;
			redraw();
			return;
		}
		if (name === "backspace") bar.text = [...bar.text].slice(0, -1).join("");
		else if (text) bar.text += text;
		else return;
		runSearch(bar.text, bar.anchor);
	}

	function viewKey(name: string | undefined, text: string | undefined): boolean {
		const scroll = view();
		if (!scroll) return false;
		const half = Math.max(1, Math.floor(pageRows(scroll) / 2));
		const full = pageRows(scroll);
		const edge = (action: () => void) => {
			if (search) search.armed = false;
			action();
		};
		const move = (delta: number) => {
			if (search) search.armed = false;
			scroll.scrollBy(delta);
		};
		if (name === "escape" || text === "q") {
			exitTranscript();
			return true;
		}
		if (name === "up" || name === "ctrl+p" || text === "k") move(-1);
		else if (name === "down" || name === "ctrl+n" || text === "j") move(1);
		else if (name === "ctrl+u" || name === "pageUp") move(-half);
		else if (name === "ctrl+d" || name === "pageDown") move(half);
		else if (name === "ctrl+b" || text === "b") move(-full);
		else if (name === "ctrl+f" || text === " ") move(full);
		else if (name === "home" || name === "ctrl+home" || text === "g") edge(() => scroll.scrollToStart());
		else if (name === "end" || name === "ctrl+end" || text === "G") edge(() => scroll.scrollToEnd());
		else if (text && repeated(text, "{")) jump(scroll, -1, text.length);
		else if (text && repeated(text, "}")) jump(scroll, 1, text.length);
		else if (text && (repeated(text, "n") || repeated(text, "N"))) navigate(scroll, text[0] === "n" ? 1 : -1, text.length);
		else if (text === "?") help = !help;
		else if (text === "/") {
			help = false;
			bar = { text: "", anchor: anchorOf(scroll) };
			search = undefined;
		} else if (text === "[") help = false;
		else if (text === "v") {
			help = false;
			openEditor();
		} else return name !== undefined || text !== undefined;
		redraw();
		return true;
	}

	function handle(data: string): { consume: true } | undefined {
		sync();
		if (!on) return undefined;
		if (isKeyRelease(data)) return { consume: true };
		const name = keyName(data);
		const text = name ? undefined : typed(data);
		if (bar) {
			barKey(name, text);
			return name === undefined && text === undefined ? undefined : { consume: true };
		}
		return viewKey(name, text) ? { consume: true } : undefined;
	}

	globals.__claudeTranscriptKeys = handle;
	globals.__claudeTranscriptView = (width: number): TranscriptView | undefined => {
		if (bar) {
			const current = search ? currentIndex(search) + 1 : 0;
			return { rows: [barRow(width, bar.text, current, search?.hits.length ?? 0, paint)] };
		}
		if (help) return { rows: helpCard(width, editorName(), paint) };
		const kept = search && committed && search.hits.length > 0 ? `${currentIndex(search) + 1} of ${search.hits.length} ` : undefined;
		const right = status ? `${status} ` : kept;
		return { tail: kept ? "n/N to navigate" : undefined, right, plainRight: Boolean(status) };
	};

	globals.__claudeTranscriptPaint = (screen: string[], _scrollView: unknown, box: Box | undefined) => {
		sync();
		if (!on || !box?.scrollContentLines) return screen;
		if (shownWidth && shownWidth !== box.rect.width) restartSearch();
		shownWidth = box.rect.width;
		lines = box.scrollContentLines;
		const scroll = view();
		if (!search || !scroll) return screen;
		return paintHits(screen, search.hits, search.armed && !help ? currentIndex(search) : -1, scroll.scrollTop, box);
	};

	pi.on("session_start", (_event, ctx) => {
		if (!ctx.hasUI) return;
		const theme = ctx.ui.theme as unknown as { fg(role: never, text: string): string };
		paint = (role, text) => theme.fg(role as never, text);
		exitTranscript = () => ctx.ui.setToolsExpanded(false);
	});
}

if (process.env.CLAUDE_TRANSCRIPT_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const same: Paint = (_role, text) => text;
	const A = "\x1b]133;A\x07";
	const B = "\x1b]133;B\x07\x1b]133;C\x07";
	const content = [
		"",
		`${A}❯ one`,
		`${B}`,
		"",
		`${A}● reply needle`,
		"  needle again",
		"",
		`${A}❯ two`,
		`${B}`,
		"",
		`${A}● reply needle`,
	];
	check(helpHints("notepad").length === 11 && helpHints("notepad")[10] === "v to open in notepad", "eleven hints, the editor named in the last (Claude 2.1.332 Uge)");
	const widths = (width: number) => helpCard(width, "notepad", same).map((row) => row.trimEnd());
	check(widths(132).length === 3 && widths(132)[0] === "  q/ctrl+o to exit     ctrl+u/d to move half a page    {/} to jump between prompts    [ to print to scrollback", "132 columns: four columns of 3, 3, 3, 2 hints (measured m15a)");
	check(widths(112).length === 3 && widths(111).length === 4 && widths(111)[3] === "  ctrl+u/d to move half a page    / to search", "112 and up: four columns; 111 down to 91: three columns of 4, 4, 3");
	check(widths(90).length === 5 && widths(86).length === 6 && widths(85)[0] === "  q/ctrl+o to exit                {/} to jump between prompts", "90: three columns of 5, 5, 1; 86 and below: two columns");
	check(widths(60).length > 6 && widths(40).length === 11, "narrow terminals fall back to one column of all eleven");
	check(barStatus(132, "nee", 7, 7) === "7 of 7 · enter to keep · esc to cancel" && barStatus(69, "nee", 7, 7) === "7 of 7 · esc to cancel" && barStatus(49, "nee", 7, 7) === "7 of 7", "the bar's hints by width: enter to keep from 70, esc to cancel from 50");
	check(barStatus(132, "zzz", 0, 0) === "no matches · esc to cancel" && barStatus(132, "", 0, 0) === "esc to cancel", "no matches is plain dim text; an empty bar offers only esc");
	const row = barRow(132, "needle", 7, 7, same);
	check(visibleWidth(row) === 132 && row.startsWith("  ⌕ needle") && row.endsWith("7 of 7 · enter to keep · esc to cancel  "), "the bar row: glyph, query, the status flush right with two columns of padding");
	check(plain(barRow(132, "", 0, 0, same)).startsWith("  ⌕ Search transcript…"), "an empty bar shows the placeholder after the glyph");
	check(findHits(["Needle needle", "none"], "needle").map((hit) => `${hit.row}:${hit.col}`).join() === "0:0,0:7", "every occurrence counts, case-insensitively");
	check(messageStarts(content).join() === "1,4,7,10" && promptTops(content).map((prompt) => prompt.top).join() === "1,7", "a message starts at its zone mark; only ❯ rows are prompts");
	const found = newSearch(content, "needle", 100);
	check(found.hits.length === 3 && found.groups.length === 2 && found.groups[0].count === 2 && currentIndex(found) === 2, "typing picks the nearest message to the anchor and its last hit");
	check(newSearch(content, "needle", 0).ptr === 0 && currentIndex(newSearch(content, "needle", 0)) === 1, "from the top anchor the first message's last hit");
	const search = newSearch(content, "needle", 100);
	check(stepSearch(search, 1) === true && currentIndex(search) === 0, "n from the last hit wraps to the first message");
	check(stepSearch(search, 1) === false && currentIndex(search) === 1 && stepSearch(search, 1) === true && currentIndex(search) === 2, "n walks the hits of a message, then moves to the next message");
	search.armed = false;
	check(stepSearch(search, -1) === true && currentIndex(search) === 1, "after a scroll N jumps to the previous message's last hit (disarmSearch)");
	const to = (scrollTop: number, direction: 1 | -1, focus?: number) => jumpPrompt(content, scrollTop, direction, focus)?.scrollTop;
	check(to(10, -1) === 6 && to(8, -1) === 0 && to(0, 1) === 6, "{ goes to the prompt above the viewport's top row, } to the first prompt after the message holding it, so from the very top it skips the first prompt (m15a, Claude 2.1.332)");
	check(to(6, 1, 2) === undefined && to(6, -1, 2) === 0, "right after a jump the prompt just landed on is the current message, so } and { move on from it");
	const screen = ["abc needle", "other"];
	const painted = paintHits(screen, [{ row: 0, col: 4, width: 6 }], 0, 0, { rect: { x: 0, y: 0, width: 20, height: 2 }, clip: { y: 0, height: 2 } });
	check(painted[0] === "abc \x1b[7;1;4;33mneedle\x1b[27;22;24;39m" && painted[1] === "other", "the current hit is inverse, bold, underlined, yellow");
	check(editorName({ EDITOR: "C:/tools/code.cmd -w" } as NodeJS.ProcessEnv, "win32") === "code" && editorName({} as NodeJS.ProcessEnv, "win32") === "notepad" && editorName({} as NodeJS.ProcessEnv, "linux") === "editor", "the editor name in the hint");
	check(transcriptText(["  a  ", "\x1b[1mb\x1b[0m"]) === "  a\nb", "the file v writes is the plain rows");
	console.log("\nAll claude-transcript checks passed.");
}
