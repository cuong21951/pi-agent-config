import { dirname, isAbsolute, join, resolve } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { Markdown, type MarkdownTheme, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { isAbort, isRejected, thoughtText } from "./rows.ts";

export type Paint = (role: string, text: string) => string;
export interface Roots {
	home: string;
	cwd: string;
}
export interface Style extends Roots {
	fg: Paint;
	bold: (text: string) => string;
	code?: (text: string, path: string) => string;
}

export interface ToolOutcome {
	text: string;
	isError: boolean;
	details: unknown;
}

export interface ResultView {
	expanded: boolean;
	isPartial: boolean;
	hint: string;
}

export type RowKind = "plain" | "muted" | "thought" | "context" | "code" | "added" | "removed";
export type Span = [number, number];
export type Tint = [number, number, string];
export type Highlight = (code: string) => string;
export interface Row {
	kind: RowKind;
	text: string;
	hi?: Span[];
	fg?: Tint[];
	dim?: boolean;
}

const LABEL: Record<string, string> = { write: "Write", edit: "Update" };
const PAST: Record<string, string> = { read: "Read", grep: "Searched", find: "Searched", ls: "Listed" };
export const WRITE_TOOLS = new Set(["write", "edit"]);
const ELBOW = "  ⎿  ";
const RESULT_ELBOW = "  ⎿ \u00a0";
const WRITE_PREVIEW_LINES = 10;

const SEP = /[\\/]/g;
const asKey = (path: string) => path.replace(SEP, "/").toLowerCase();

// ponytail: Claude names a file relative to the working directory when it sits inside it and ~-prefixed
// otherwise, with the platform's own separator — measured: "Update(~\.pi\agent\extensions\...)". pi hands
// us forward slashes even on Windows, so comparing raw against os.homedir() never matched and every row
// showed the whole absolute path.
function shortPath(value: unknown, s: Roots): string {
	const raw = (typeof value === "string" ? value : "").replace(/^(?:\.[\\/])+/, "");
	if (raw === "") return "";
	const sep = s.home.includes("\\") ? "\\" : "/";
	const native = (text: string) => text.replace(SEP, sep);
	for (const [base, prefix] of [
		[s.cwd, ""],
		[s.home, `~${sep}`],
	] as const) {
		const root = asKey(base).replace(/\/$/, "");
		if (root !== "" && asKey(raw).startsWith(`${root}/`)) return prefix + native(raw.slice(root.length + 1));
	}
	return native(raw);
}

export function fullPath(value: unknown, s: Roots): string {
	const raw = typeof value === "string" ? value : "";
	if (raw === "") return "";
	const sep = s.home.includes("\\") ? "\\" : "/";
	return (isAbsolute(raw) ? raw : join(s.cwd, raw)).replace(SEP, sep);
}

// ponytail: Claude names the thing, not the tool: "Reading a.txt", "Searched "foo"".
export function target(tool: string, args: Record<string, unknown>, s: Roots): string {
	switch (tool) {
		case "grep":
		case "find":
			return `"${String(args.pattern ?? "")}"`;
		default:
			return shortPath(args.path, s) || ".";
	}
}

export function doneLine(tool: string, args: Record<string, unknown>, s: Style): string {
	return s.fg("muted", `${PAST[tool] ?? "Ran"} ${target(tool, args, s)}`);
}

const PLAN_FILE = /[\\/]\.pi[\\/]agent[\\/]plans[\\/][^\\/]+\.md$/;

const sameFolder = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase();

export function isPlanFile(path: unknown, plansDir: string = join(getAgentDir(), "plans")): boolean {
	return typeof path === "string" && path.endsWith(".md") && (PLAN_FILE.test(path) || sameFolder(dirname(path), plansDir));
}

export function editCreation(args: Record<string, unknown>): { path: string; content: string } | undefined {
	const edits = Array.isArray(args.edits) ? (args.edits as Array<{ oldText?: unknown; newText?: unknown }>) : [];
	if (edits.length !== 1 || edits[0]?.oldText !== "" || typeof args.path !== "string") return undefined;
	return { path: args.path, content: String(edits[0].newText ?? "") };
}

function callLabel(tool: string, args: Record<string, unknown>): string {
	return tool === "edit" && editCreation(args) ? "Create" : (LABEL[tool] ?? tool);
}

export function writeCallLine(tool: string, args: Record<string, unknown>, s: Style, failed = false, verbose = false, pending = false): string {
	const dot = s.fg(failed ? "error" : pending ? "muted" : "borderAccent", "● ");
	if (isPlanFile(args.path)) return dot + s.bold("Updated plan");
	return dot + s.bold(callLabel(tool, args)) + `(${verbose ? fullPath(args.path, s) : shortPath(args.path, s)})`;
}

const STAMP_TIME = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h12" });
const MODEL_TAIL = 1;

export function stampRow(timestamp: number, model: string, width: number, s: Style): string {
	const text = `${STAMP_TIME.format(new Date(timestamp))} ${model}${" ".repeat(MODEL_TAIL)}`;
	return " ".repeat(Math.max(0, width - visibleWidth(text))) + s.fg("muted", text.trimEnd()) + " ".repeat(MODEL_TAIL);
}

function thinkingTheme(s: Style): MarkdownTheme {
	const plain = (text: string) => text;
	return {
		heading: plain,
		link: (text) => `\x1b[94m${text}\x1b[39m`,
		linkUrl: plain,
		code: (text) => `\x1b[38;2;153;204;255m${text}\x1b[39m`,
		codeBlock: plain,
		codeBlockBorder: plain,
		quote: plain,
		quoteBorder: plain,
		hr: plain,
		listBullet: (text) => UNDIM + s.fg("muted", text) + DIM,
		bold: plain,
		italic: (text) => `\x1b[3m${text}\x1b[23m`,
		strikethrough: plain,
		underline: plain,
		highlightCode: (code, lang) => globalThis.__claudeFenceHighlight?.(code, lang) ?? code.split("\n"),
		codeBlockIndent: "",
	};
}

export function thinkingRows(content: ReadonlyArray<{ type: string; thinking?: string }>, width: number, s: Style): string[] {
	const text = content
		.filter((block) => block.type === "thinking" && (block.thinking ?? "").trim() !== "")
		.map((block) => (block.thinking ?? "").trim())
		.join("\n\n");
	if (text === "") return [];
	const dim = (line: string) => (line === "" ? "" : DIM + line + UNDIM);
	return new Markdown(text, 0, 0, thinkingTheme(s))
		.render(Math.max(1, width - 2))
		.map((line, i) => (i === 0 ? s.fg("muted", "∴ ") : "  ") + dim(line.trimEnd()));
}

function searchInput(args: Record<string, unknown>): string {
	const path = typeof args.path === "string" && args.path !== "" ? `, path: "${args.path}"` : "";
	return `pattern: "${String(args.pattern ?? "")}"${path}`;
}

export function verboseCallLine(tool: string, args: Record<string, unknown>, s: Style, failed = false): string {
	const dot = s.fg(failed ? "error" : "borderAccent", "● ");
	switch (tool) {
		case "read":
			return dot + s.bold("Read") + `(${fullPath(args.path, s)})`;
		case "grep":
		case "find":
			return dot + s.bold("Search") + `(${searchInput(args)})`;
		case "ls":
			return dot + s.bold("Bash") + `(ls ${typeof args.path === "string" && args.path !== "" ? args.path : "."})`;
		default:
			return dot + s.bold(tool);
	}
}

function rejectedLine(tool: string, args: Record<string, unknown>, s: Style): string {
	const operation = tool === "edit" && !editCreation(args) ? "update" : "write";
	return s.fg("muted", `Rejected ${operation} to `) + s.fg("muted", s.bold(shortPath(args.path, s)));
}

function editErrorText(text: string): string {
	return /Error code: ENOENT/.test(text) ? "File not found" : "Couldn't edit file";
}

function lineCount(text: string): number {
	const body = text.replace(/\n$/, "");
	return body === "" || /^(No |\(empty)/.test(body) ? 0 : body.split("\n").length;
}

function plural(n: number, one: string, many = `${one}s`, bold: (t: string) => string = (t) => t): string {
	return `${bold(String(n))} ${n === 1 ? one : many}`;
}

function diffLines(details: unknown): string[] {
	const diff = (details as { diff?: unknown } | undefined)?.diff;
	return typeof diff === "string" && diff !== "" ? diff.split("\n") : [];
}

const READ_CONTINUATION_NOTE = /\n\n\[Showing lines \d+-\d+ of \d+(?: \([^)]*\))?\. Use offset=\d+ to continue\.\]$/;

function readDisplayText(text: string): string {
	return text.replace(READ_CONTINUATION_NOTE, "");
}

function grepDisplayText(outcome: ToolOutcome): string {
	const limit = (outcome.details as { matchLimitReached?: number } | undefined)?.matchLimitReached;
	if (typeof limit !== "number") return outcome.text;
	const notice = `[${limit} matches limit reached. Use limit=${limit * 2} for more, or refine pattern]`;
	return outcome.text.includes(notice) ? outcome.text.replace(notice, "(Results are truncated. Consider using a more specific path or pattern.)") : outcome.text;
}

export function summary(tool: string, args: Record<string, unknown>, outcome: ToolOutcome, s: Style, verbose = false): string {
	const named = (value: unknown) => (verbose ? fullPath(value, s) : shortPath(value, s));
	switch (tool) {
		case "read":
			return `Read ${plural(lineCount(readDisplayText(outcome.text)), "line", undefined, s.bold)}`;
		case "write":
			return `Wrote ${plural(lineCount(String(args.content ?? "")), "line", undefined, s.bold)} to ${s.bold(named(args.path))}`;
		case "edit": {
			const lines = diffLines(outcome.details);
			const added = lines.filter((line) => line.startsWith("+")).length;
			const removed = lines.filter((line) => line.startsWith("-")).length;
			// ponytail: a missing diff is not a zero-change edit; saying so would misreport the tool.
			if (added === 0 && removed === 0) return `Updated ${s.bold(named(args.path))}`;
			const counts = [
				[added, "added"],
				[removed, "removed"],
			] as const;
			return counts
				.filter(([n]) => n > 0)
				.map(([n, verb]) => `${verb} ${plural(n, "line", undefined, s.bold)}`)
				.join(", ")
				.replace(/^./, (first) => first.toUpperCase());
		}
		case "grep":
			return lineCount(outcome.text) === 0 ? "No matches found" : `Found ${plural(lineCount(outcome.text), "line", undefined, s.bold)}`;
		case "find":
			return lineCount(outcome.text) === 0 ? "No files found" : `Found ${plural(lineCount(outcome.text), "file", undefined, s.bold)}`;
		default:
			return `Listed ${plural(lineCount(outcome.text), "entry", "entries")}`;
	}
}

const DIFF_LINE = /^([ +-])\s*(\d+) (.*)$/;
const WORD_DIFF_LIMIT = 0.4;

function words(text: string): string[] {
	const tokens: string[] = [];
	let i = 0;
	while (i < text.length) {
		const ch = text[i];
		if (/[\p{L}\p{N}_]/u.test(ch)) {
			let j = i + 1;
			while (j < text.length && /[\p{L}\p{N}_]/u.test(text[j])) j++;
			tokens.push(text.slice(i, j));
			i = j;
		} else if (/\s/.test(ch)) {
			let j = i + 1;
			while (j < text.length && /\s/.test(text[j])) j++;
			tokens.push(text.slice(i, j));
			i = j;
		} else {
			const size = (text.codePointAt(i) ?? 0) > 0xffff ? 2 : 1;
			tokens.push(text.slice(i, i + size));
			i += size;
		}
	}
	return tokens;
}

interface Part {
	text: string;
	from: boolean;
	to: boolean;
}

// ponytail: the word diff Claude runs over a removed/added pair. A word is kept when it survives in both
// lines, so a change scattered across the line yields several separate runs rather than one wide one.
function wordDiff(a: string[], b: string[]): Part[] {
	const common: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
		}
	}
	const parts: Part[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) parts.push({ text: a[i++], from: true, to: (j++, true) });
		else if (common[i + 1][j] >= common[i][j + 1]) parts.push({ text: a[i++], from: true, to: false });
		else parts.push({ text: b[j++], from: false, to: true });
	}
	while (i < a.length) parts.push({ text: a[i++], from: true, to: false });
	while (j < b.length) parts.push({ text: b[j++], from: false, to: true });
	return parts;
}

// ponytail: spans of `side` that the other line does not have, in that line's own coordinates, merged
// where they touch so a run of changed words is one background instead of several abutting ones.
function changedSpans(parts: Part[], side: "from" | "to"): Span[] {
	const spans: Span[] = [];
	let at = 0;
	for (const part of parts) {
		if (!part[side]) continue;
		const end = at + part.text.length;
		if (!(part.from && part.to)) {
			const last = spans[spans.length - 1];
			if (last && last[1] === at) last[1] = end;
			else spans.push([at, end]);
		}
		at = end;
	}
	return spans;
}

// ponytail: Claude drops the word diff and colours the whole pair when more than 40% of it changed —
// past that the highlight stops telling you anything. The ratio is its own, measured from the bundle.
function markPair(removed: Row, added: Row, gutter: number): void {
	const from = removed.text.slice(gutter);
	const to = added.text.slice(gutter);
	const parts = wordDiff(words(from), words(to));
	const changed = parts.filter((part) => !(part.from && part.to)).reduce((total, part) => total + part.text.length, 0);
	if (from.length + to.length === 0 || changed / (from.length + to.length) > WORD_DIFF_LIMIT) return;
	const shift = (spans: Span[]) => spans.map(([start, end]) => [gutter + start, gutter + end] as Span);
	const fromSpans = shift(changedSpans(parts, "from"));
	const toSpans = shift(changedSpans(parts, "to"));
	if (fromSpans.length > 0) removed.hi = fromSpans;
	if (toSpans.length > 0) added.hi = toSpans;
}

const ANSI = /\x1b\[[0-9;]*m/g;
const CLEARS_FG = new Set(["\x1b[39m", "\x1b[0m", "\x1b[m"]);

// ponytail: Claude splits highlight.js's one "keyword" scope in two — these sixteen words take a cyan of
// their own, everything else keyword stays pink. Its rule is `scope === "keyword" && de.has(text.trim())`
// with this exact word list, both read out of the 2.1.261 bundle. pi's highlighter has no such bucket, so
// the swap happens here, on an exact token match: a run reading `"const"` with its quotes is a string and
// keeps the string colour.
export const STORAGE = new Set([
	"const", "let", "var", "function", "class", "type", "interface", "enum",
	"namespace", "module", "def", "fn", "func", "struct", "trait", "impl",
]);
const STORAGE_FG = "\x1b[38;2;102;217;239m";

// ponytail: a syntax highlighter writes foreground escapes and clears them with 39m/0m — and 0m would
// drop the diff background with them. So its output is read back into plain-text colour runs and the row
// is re-emitted from scratch, background and all. Runs are the only thing that survives wrapping, since
// a wrapped piece keeps character offsets rather than escape sequences.
export function tints(highlighted: string, offset: number): Tint[] {
	const runs: Tint[] = [];
	let plain = 0;
	let at = 0;
	let colour = "";
	for (const match of highlighted.matchAll(ANSI)) {
		const text = highlighted.slice(at, match.index);
		if (text !== "") {
			if (colour !== "") runs.push([offset + plain, offset + plain + text.length, colour]);
			plain += text.length;
		}
		colour = CLEARS_FG.has(match[0]) ? "" : match[0];
		at = (match.index ?? 0) + match[0].length;
	}
	const tail = highlighted.slice(at);
	if (tail !== "" && colour !== "") runs.push([offset + plain, offset + plain + tail.length, colour]);
	return runs;
}

// ponytail: a highlighter that changes the text is a highlighter we cannot map back onto the row, so the
// colours are dropped rather than shifted onto the wrong characters.
function tintsFor(code: string, offset: number, highlight?: Highlight): Tint[] | undefined {
	if (!highlight || code === "") return undefined;
	let painted: string;
	try {
		painted = highlight(code);
	} catch {
		return undefined;
	}
	if (painted.replace(ANSI, "") !== code) return undefined;
	const withStorage = tints(painted, offset).map(([start, end, colour]) =>
		STORAGE.has(code.slice(start - offset, end - offset)) ? ([start, end, STORAGE_FG] as Tint) : ([start, end, colour] as Tint),
	);
	const runs = withStorage.filter(([start, end, colour], i) => {
		if (code.slice(start - offset, end - offset) !== "(") return true;
		const prev = withStorage[i - 1];
		return !(prev && prev[1] === start && prev[2] === colour);
	});
	return runs.length > 0 ? runs : undefined;
}

const DIFF_CONTEXT_LINES = 3;

export function trimDiffContext(lines: string[], contextLines = DIFF_CONTEXT_LINES): string[] {
	const parsed = lines.map((line) => line.match(DIFF_LINE));
	const width = Math.max(1, ...parsed.map((m) => (m ? m[2].length : 0)));
	const gap = ` ${"".padStart(width)} ...`;
	const isChange = (i: number) => parsed[i]?.[1] === "+" || parsed[i]?.[1] === "-";
	const changes = parsed.map((_, i) => i).filter(isChange);
	const between = (i: number) => changes.length > 0 && changes[0] < i && i < changes[changes.length - 1];
	const out: string[] = [];
	let i = 0;
	while (i < lines.length) {
		if (isChange(i) || !parsed[i]) {
			if (lines[i].trim() !== "..." || between(i)) out.push(lines[i]);
			i++;
			continue;
		}
		const run: number[] = [];
		let j = i;
		while (j < lines.length && !isChange(j)) {
			if (parsed[j]) run.push(j);
			j++;
		}
		const hasLeading = i > 0 && isChange(i - 1);
		const hasTrailing = j < lines.length && isChange(j);
		if (hasLeading && hasTrailing) {
			if (run.length <= contextLines * 2) {
				for (const k of run) out.push(lines[k]);
			} else {
				for (const k of run.slice(0, contextLines)) out.push(lines[k]);
				out.push(gap);
				for (const k of run.slice(run.length - contextLines)) out.push(lines[k]);
			}
		} else if (hasLeading) {
			for (const k of run.slice(0, contextLines)) out.push(lines[k]);
		} else if (hasTrailing) {
			for (const k of run.slice(Math.max(0, run.length - contextLines))) out.push(lines[k]);
		}
		i = j;
	}
	return out;
}

// ponytail: Claude's diff row is the line number right-aligned in (widest digits + 1) columns, a space,
// the sign, then the code with nothing between: " 12 -two". pi's diff string puts the sign first, so it
// is re-shaped here. Lines that are not diff rows (the "..." gap) pass through muted.
export function diffRows(lines: string[], highlight?: Highlight): Row[] {
	const parsed = lines.map((line) => line.match(DIFF_LINE));
	const width = Math.max(1, ...parsed.map((m) => (m ? m[2].length : 0)));
	const gutter = width + 3;
	const rows: Row[] = lines.map((line, i) => {
		const m = parsed[i];
		if (!m) return { kind: "muted", text: line };
		const [, sign, num, rawText] = m;
		const text = convertLeadingTabs(rawText);
		const kind: RowKind = sign === "+" ? "added" : sign === "-" ? "removed" : "context";
		// ponytail: a removed line is never syntax-highlighted — it renders in the plain foreground while
		// added and context lines keep their tokens. Measured three ways: the 2.1.261 bundle branches on the
		// marker before it tokenises, and both published reconstructions carry the same branch.
		return { kind, text: ` ${num.padStart(width)} ${sign}${text}`, fg: kind === "removed" ? undefined : tintsFor(text, gutter, highlight) };
	});
	for (let i = 0; i < rows.length; ) {
		if (rows[i].kind !== "removed") {
			i++;
			continue;
		}
		let mid = i;
		while (mid < rows.length && rows[mid].kind === "removed") mid++;
		let end = mid;
		while (end < rows.length && rows[end].kind === "added") end++;
		for (let n = 0; n < Math.min(mid - i, end - mid); n++) markPair(rows[i + n], rows[mid + n], gutter);
		i = Math.max(end, mid);
	}
	return rows;
}

// ponytail: sampled from a screenshot of Claude and of pi side by side in the same terminal. Claude does
// NOT emit its palette value for a diff background: dark-daltonized says diffRemoved 660000 / diffAdded
// 004466, but what lands on screen is 3d0100 / 001b29, and the word colours b30000 / 0077b3 land as
// 5c0200 / 003047. pi emitted the palette values verbatim in that same terminal, so the attenuation is
// Claude-side, not the terminal. The measured values win — the point is to look identical.
const CODE = "\x1b[38;2;248;248;242m";
const DEFAULT_FG = "\x1b[39m";
const DIM = "\x1b[2m";
const UNDIM = "\x1b[22m";
const RESET = "\x1b[0m";
const LINE_BG: Partial<Record<RowKind, string>> = { removed: "\x1b[48;2;61;1;0m", added: "\x1b[48;2;0;27;41m" };
const WORD_BG: Partial<Record<RowKind, string>> = { removed: "\x1b[48;2;92;2;0m", added: "\x1b[48;2;0;48;71m" };
const GUTTER_FG: Partial<Record<RowKind, string>> = { removed: "\x1b[38;2;220;90;90m", added: "\x1b[38;2;81;160;200m" };
const SIGN_GUTTER = /^ *\d* ?[-+ ]/;
const CODE_GUTTER = /^ *\d+ /;

// ponytail: three layers land on one row — the line background, the brighter background on the words that
// changed, and the syntax colour per token. Cutting the row at every boundary of all three and emitting
// each piece with only the escapes that changed is the one composition that survives all three at once.
export function paint(row: Row, text: string, pad: number): string {
	if (row.kind === "plain") return text;
	if (row.kind === "thought") return thoughtText(text);
	if (row.kind === "muted") return DIM + text + RESET;
	const bg = LINE_BG[row.kind] ?? "";
	const word = WORD_BG[row.kind] ?? "";
	const gutterEnd = Math.min(text.length, text.match(row.kind === "code" ? CODE_GUTTER : SIGN_GUTTER)?.[0].length ?? 0);
	const dimEnd = row.kind === "code" ? gutterEnd : row.kind === "context" ? Math.max(0, gutterEnd - 1) : 0;
	const clamp = (n: number) => Math.max(0, Math.min(n, text.length));
	const cuts = new Set<number>([0, gutterEnd, dimEnd, text.length]);
	for (const [start, end] of row.hi ?? []) cuts.add(clamp(start)), cuts.add(clamp(end));
	for (const [start, end] of row.fg ?? []) cuts.add(clamp(start)), cuts.add(clamp(end));
	const marks = [...cuts].sort((a, b) => a - b);
	const changed = (at: number) => (row.hi ?? []).some(([start, end]) => at >= start && at < end);
	const plain = bg === "" ? DEFAULT_FG : CODE;
	const tint = (at: number) =>
		at < gutterEnd ? (GUTTER_FG[row.kind] ?? plain) : (row.fg?.find(([start, end]) => at >= start && at < end)?.[2] ?? plain);
	let out = "";
	let shownBg = "";
	let shownFg = "";
	let shownDim = false;
	for (let i = 0; i < marks.length - 1; i++) {
		const from = marks[i];
		const to = marks[i + 1];
		if (from >= to) continue;
		const nextBg = bg === "" ? "" : changed(from) ? word : bg;
		const nextFg = tint(from);
		const nextDim = row.dim === true || from < dimEnd;
		if (nextBg !== shownBg) out += (shownBg = nextBg);
		if (nextFg !== shownFg) out += (shownFg = nextFg);
		if (nextDim !== shownDim) out += (shownDim = nextDim) ? DIM : UNDIM;
		out += text.slice(from, to);
	}
	if (bg !== "") out += (shownBg === bg ? "" : bg) + " ".repeat(pad);
	return out + RESET;
}

const ROW_GUTTER = /^( *\d+ [-+ ])/;
const MUTED_INDENT = /^ {4}/;

// ponytail: break at the last space that still fits, keeping that space at the end of the piece so no
// character is lost and every offset after it stays where the word diff put it. A token wider than the
// room is cut, which is what Claude's own wrap does with an unbroken path or string.
function wrapPoints(code: string, room: number): Span[] {
	const pieces: Span[] = [];
	let at = 0;
	while (at < code.length) {
		if (code.length - at <= room) {
			pieces.push([at, code.length]);
			break;
		}
		const gap = code.slice(at, at + room).lastIndexOf(" ");
		const end = gap > 0 ? at + gap + 1 : at + room;
		pieces.push([at, end]);
		at = end;
	}
	return pieces;
}

// ponytail: Claude wraps a diff line that outruns the terminal instead of cutting it: the line number
// column goes blank on the continuation rows but the sign is repeated, and the background still runs to
// the right edge. Measuring in characters rather than display width is the shortcut here — a row of
// double-width text would overhang by a column.
export function wrapRow(row: Row, width: number): Row[] {
	if (row.kind === "muted") {
		if (row.text.trim() === "...") return [row];
		const indent = row.text.match(MUTED_INDENT)?.[0] ?? "";
		const body = row.text.slice(indent.length);
		const room = width - indent.length;
		if (room < 1 || visibleWidth(body) <= room) return [row];
		return wrapTextWithAnsi(body, room).map((text) => ({ kind: "muted", text: indent + text }));
	}
	const m = row.kind === "code" ? row.text.match(CODE_GUTTER) : LINE_BG[row.kind] || row.kind === "context" ? row.text.match(ROW_GUTTER) : null;
	if (!m) return [row];
	const gutter = m[0];
	const code = row.text.slice(gutter.length);
	const room = width - gutter.length;
	if (room < 1 || code.length <= room) return [row];
	const blank = " ".repeat(gutter.length - 1) + gutter.slice(-1);
	const carry = <T extends Span | Tint>(list: T[] | undefined, from: number, to: number): T[] =>
		(list ?? [])
			.map((run) => [Math.max(run[0] - gutter.length, from), Math.min(run[1] - gutter.length, to), run[2]] as unknown as T)
			.filter((run) => run[0] < run[1])
			.map((run) => [gutter.length + run[0] - from, gutter.length + run[1] - from, run[2]] as unknown as T);
	return wrapPoints(code, room).map(([from, to], index) => {
		const spans = carry(row.hi, from, to).map(([start, end]) => [start, end] as Span);
		const paints = carry(row.fg, from, to);
		return {
			kind: row.kind,
			text: (index === 0 ? gutter : blank) + code.slice(from, to),
			...(spans.length > 0 ? { hi: spans } : {}),
			...(paints.length > 0 ? { fg: paints } : {}),
		};
	});
}

export function convertLeadingTabs(text: string): string {
	return text.includes("\t") ? text.replace(/^\t+/gm, (m) => "  ".repeat(m.length)) : text;
}

export function contentRows(content: string, highlight?: Highlight): Row[] {
	const lines = convertLeadingTabs(content).replace(/\n$/, "").split("\n");
	const width = String(lines.length).length;
	return lines.map((text, i) => ({
		kind: "code",
		text: ` ${String(i + 1).padStart(width)} ${text}`,
		fg: tintsFor(text, width + 2, highlight),
	}));
}

function more(hidden: number, hint?: string): Row[] {
	return hidden > 0 ? [{ kind: "muted", text: `… +${hidden} ${hidden === 1 ? "line" : "lines"}${hint ? ` (${hint})` : ""}` }] : [];
}

export function previewEdits(content: string, edits: ReadonlyArray<{ oldText: string; newText: string }>): string {
	for (const edit of edits) {
		const index = content.indexOf(edit.oldText);
		if (index === -1) continue;
		content = content.slice(0, index) + edit.newText + content.slice(index + edit.oldText.length);
	}
	return content;
}

function highlighter(args: Record<string, unknown>, s: Style): Highlight | undefined {
	// ponytail: Claude syntax-highlights the code inside a diff row, so the file's own path picks the
	// language; a tool without one just renders plain.
	const path = String(args.path ?? "");
	return s.code && path !== "" ? (code: string) => s.code!(code, path) : undefined;
}

function rejectedBody(tool: string, args: Record<string, unknown>, outcome: ToolOutcome, s: Style): Row[] {
	if (tool !== "edit" || editCreation(args)) return [];
	return diffRows(trimDiffContext(diffLines(outcome.details)), highlighter(args, s)).map(({ hi: _changed, ...row }) => ({ ...row, dim: true }));
}

function writeBody(tool: string, args: Record<string, unknown>, outcome: ToolOutcome, view: ResultView, s: Style): Row[] {
	const highlight = highlighter(args, s);
	// ponytail: an edit shows its whole diff, however long - only a write truncates its preview. pi already
	// cuts the diff down to the changed lines plus context, with a "..." row where it skipped a stretch.
	if (tool === "edit") return diffRows(trimDiffContext(diffLines(outcome.details)), highlight);
	const all = contentRows(String(args.content ?? ""), highlight);
	const shown = view.expanded ? all : all.slice(0, WRITE_PREVIEW_LINES);
	return [...shown, ...more(all.length - shown.length)];
}

function outputRows(text: string): Row[] {
	return text
		.replace(/\n$/, "")
		.split("\n")
		.map((line) => ({ kind: "muted" as RowKind, text: `     ${line}` }));
}

export interface Result {
	head: string;
	rows: Row[];
	indent: number;
}

// ponytail: null means the row draws nothing. A finished read-only tool is only its grey call line, like
// Claude's collapsed "Read 1 file"; ctrl+o brings the elbow and the output back.
export function resultRows(tool: string, args: Record<string, unknown>, outcome: ToolOutcome, view: ResultView, s: Style): Result | null {
	const write = WRITE_TOOLS.has(tool);
	if (view.isPartial) return write ? { head: s.fg("muted", ELBOW) + s.fg("muted", "…"), rows: [], indent: 0 } : null;
	const elbow = s.fg("muted", RESULT_ELBOW);
	if (outcome.isError && isAbort(outcome.text)) return null;
	if (write && outcome.isError && isRejected(outcome.text)) return { head: elbow + rejectedLine(tool, args, s), rows: rejectedBody(tool, args, outcome, s), indent: RESULT_ELBOW.length };
	if (!write && !view.expanded) return null;
	if (outcome.isError && tool === "edit" && !view.expanded) return { head: elbow + s.fg("error", editErrorText(outcome.text)), rows: [], indent: 0 };
	if (outcome.isError) {
		const [first, ...rest] = outcome.text.split("\n");
		const rows = view.expanded ? rest.map((line) => ({ kind: "muted" as RowKind, text: `    ${s.fg("error", line)}` })) : [];
		// ponytail: no ✗. Claude puts the error text straight under the elbow in the error colour — the only
		// ✗ in the 2.1.261 bundle belongs to the session picker's one-line preview, not to a tool row.
		return { head: elbow + s.fg("error", first), rows, indent: 0 };
	}
	if (write && isPlanFile(args.path)) return { head: s.fg("muted", `${RESULT_ELBOW}/plan to preview`), rows: [], indent: 0 };
	if (write) return { head: elbow + summary(tool, args, outcome, s, view.expanded), rows: writeBody(tool, args, outcome, view, s), indent: RESULT_ELBOW.length };
	if (tool === "read" || ((tool === "grep" || tool === "find") && lineCount(outcome.text) === 0)) return { head: elbow + summary(tool, args, outcome, s), rows: [], indent: 0 };
	return { head: elbow + summary(tool, args, outcome, s), rows: outputRows(tool === "grep" ? grepDisplayText(outcome) : outcome.text), indent: 0 };
}

if (process.env.CLAUDE_TOOLS_SELFTEST) {
	const plain: Style = { fg: (_role, text) => text, bold: (text) => text, home: "/home/me", cwd: "/home/me/proj" };
	const tagged: Style = { fg: (role, text) => `<${role}>${text}</${role}>`, bold: (text) => `<b>${text}</b>`, home: "/home/me", cwd: "/home/me/proj" };
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const view = (expanded = false): ResultView => ({ expanded, isPartial: false, hint: "ctrl+o to expand" });
	const ok = (text: string, details?: unknown): ToolOutcome => ({ text, isError: false, details });

	check(target("read", { path: "/home/me/a.ts" }, tagged) === "~/a.ts" && target("grep", { pattern: "foo" }, plain) === '"foo"', "a call names the thing: the path, or the quoted pattern");
	check(doneLine("read", { path: "/home/me/a.ts" }, tagged) === "<muted>Read ~/a.ts</muted>", "finished read is one grey line without a dot");
	check(doneLine("ls", {}, plain) === "Listed .", "ls defaults to cwd");
	check(doneLine("find", { pattern: "**/*.ts" }, plain) === 'Searched "**/*.ts"', "find is a search");
	const foundFiles = resultRows("find", { pattern: "*.ts" }, ok("a.ts\nb.ts"), view(true), plain)!;
	check(foundFiles.head === "  ⎿  Found 2 files", "an expanded Glob with matches gets Claude's \"Found N files\" header, which pi's own text never carries");
	const noFiles = resultRows("find", { pattern: "*.xyz" }, ok("No files found matching pattern"), view(true), plain)!;
	check(noFiles.head === "  ⎿  No files found" && noFiles.rows.length === 0, "an empty Glob drops pi's \"matching pattern\" extra words and shows no body, matching Claude's plain single line");
	const foundLines = resultRows("grep", { pattern: "x" }, ok("a.ts:1: x\nb.ts:2: x"), view(true), plain)!;
	check(foundLines.head === "  ⎿  Found 2 lines", "an expanded Grep with matches gets Claude's \"Found N lines\" header");
	const noMatches = resultRows("grep", { pattern: "x" }, ok("No matches found"), view(true), plain)!;
	check(noMatches.head === "  ⎿  No matches found" && noMatches.rows.length === 0, "an empty Grep shows no body under its already-matching \"No matches found\" line");
	const truncated = resultRows("grep", { pattern: "x" }, ok("a.ts:1: x\n\n[20 matches limit reached. Use limit=40 for more, or refine pattern]", { matchLimitReached: 20 }), view(true), plain)!;
	check(
		truncated.rows.at(-1)?.text === "     (Results are truncated. Consider using a more specific path or pattern.)",
		"pi's own \"N matches limit reached\" notice is swapped for Claude's unknown-total wording, the only variant pi's core can support since it never learns the true total",
	);
	const readNote = "line 1\nline 2\n\n[Showing lines 1-2 of 5000. Use offset=2 to continue.]";
	const readCapped = resultRows("read", { path: "a" }, ok(readNote), view(true), plain)!;
	check(readCapped.head === "  ⎿  Read 2 lines" && readCapped.rows.length === 0, "a capped Read counts without pi's visible continuation bracket, like Claude's hidden system-reminder the user never sees");
	const readByteNote = "line 1\n\n[Showing lines 1-1 of 5000 (50KB limit). Use offset=1 to continue.]";
	check(readDisplayText(readByteNote) === "line 1", "the byte-limited variant of the continuation bracket is dropped too");

	check(writeCallLine("edit", { path: "/home/me/x.ts" }, tagged) === "<borderAccent>● </borderAccent><b>Update</b>(~/x.ts)", "update call: blue dot, bold label, plain path");
	check(writeCallLine("write", { path: "n.ts" }, plain) === "● Write(n.ts)", "write call");
	check(writeCallLine("edit", { path: "n.ts" }, tagged, false, false, true) === "<muted>● </muted><b>Update</b>(n.ts)", "a write call that has not resolved keeps a steady 999999 dot: Claude 2.1.289 drew it grey in 8 of 8 samples 0.3 s apart while its permission dialog was open, blue once applied (measure-edit-pending; the same on 2.1.283)");
	check(writeCallLine("write", { path: "/home/me/proj/src/a.ts" }, plain) === "● Write(src/a.ts)", "a file inside the working directory is named relative to it");
	const win: Style = { ...plain, home: "C:\\Users\\me", cwd: "C:\\Work" };
	check(writeCallLine("edit", { path: "C:/Users/me/.pi/x.ts" }, win) === "● Update(~\\.pi\\x.ts)", "Windows: pi's forward slashes still match home, and the row uses backslashes");
	check(writeCallLine("edit", { path: "C:/Work/src/b.ts" }, win) === "● Update(src\\b.ts)", "Windows: inside the working directory wins over ~");
	check(writeCallLine("edit", { path: "./src/app.ts" }, win) === "● Update(src\\app.ts)", "a leading ./ is dropped: Claude 2.1.283 drew Update(src\\app.ts) where pi drew Update(.\\src\\app.ts) (live plan capture, 2026-10-04)");

	const declined = { text: "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). STOP what you are doing and wait for the user to tell you how to proceed.", isError: true };
	check(resultRows("edit", { path: "/home/me/proj/src/app.ts", edits: [{ oldText: "a", newText: "b" }] }, declined, view(), tagged)!.head === "<muted>  ⎿ \u00a0</muted><muted>Rejected update to </muted><muted><b>src/app.ts</b></muted>", "a declined Update is Claude 2.1.332's grey \"Rejected update to\" + bold path, both 999999, not an error row");
	const declinedDiff = { ...declined, details: { diff: " 1 a\n-2 b\n+2 c\n 3 d" } };
	const declinedRows = resultRows("edit", { path: "/home/me/proj/src/app.ts", edits: [{ oldText: "b", newText: "c" }] }, declinedDiff, view(), plain)!;
	check(
		declinedRows.indent === 5 && declinedRows.rows.length === 4 && declinedRows.rows.every((row) => row.dim === true && row.hi === undefined) && declinedRows.rows[1].text === " 2 -b",
		"a declined Update draws the edit's diff under the rejected line, every row dim and no word highlight (Claude 2.1.283, m4d-decline-edit)",
	);
	check(paint(declinedRows.rows[0], declinedRows.rows[0].text, 0).startsWith("\x1b[39m\x1b[2m"), "a dim row stays dim past the gutter");
	check(resultRows("write", { path: "/home/me/proj/n.ts", content: "x" }, declined, view(), plain)!.rows.length === 0, "a declined Write keeps no body (not measured)");
	check(previewEdits("a b a", [{ oldText: "a", newText: "x" }, { oldText: "zz", newText: "y" }]) === "x b a", "a preview applies each edit once where its old text first appears and skips one that no longer matches");
	check(resultRows("write", { path: "/home/me/proj/n.ts", content: "x" }, declined, view(), plain)!.head === "  ⎿ \u00a0Rejected write to n.ts" && resultRows("edit", { path: "/home/me/proj/n.ts", edits: [{ oldText: "", newText: "x" }] }, declined, view(), plain)!.head.endsWith("Rejected write to n.ts"), "a declined Write, or an Update that creates a file, says write");
	check(resultRows("read", { path: "a" }, ok("l1\nl2\nl3\n"), view(), plain) === null, "collapsed read result draws nothing");
	check(resultRows("read", { path: "a" }, { text: "Operation aborted", isError: true }, view(), plain) === null, "an aborted tool draws no error row (pi core prints Interrupted)");
	const expanded = resultRows("read", { path: "a" }, ok("l1\nl2"), view(true), tagged)!;
	check(expanded.head === "<muted>  ⎿ \u00a0</muted>Read <b>2</b> lines" && expanded.rows.length === 0, "ctrl+o on a read is Claude's detailed-transcript Read: the bold count under the elbow and no file body (m5a-measure-ctrlo)");
	const grepRows = resultRows("grep", { pattern: "x" }, ok(Array.from({ length: 30 }, (_, i) => `a.ts:${i}: x`).join("\n")), view(true), plain)!;
	check(grepRows.rows.length === 30 && grepRows.rows[0].text === "     a.ts:0: x", "ctrl+o on a search shows every match five columns in, no +N lines cap");
	check(verboseCallLine("read", { path: "src/a.ts" }, tagged) === "<borderAccent>● </borderAccent><b>Read</b>(/home/me/proj/src/a.ts)", "ctrl+o names a read with its absolute path, Claude's verbose Read(file_path)");
	check(verboseCallLine("grep", { pattern: "export function", path: "src" }, plain) === '● Search(pattern: "export function", path: "src")' && verboseCallLine("find", { pattern: "*.ts" }, plain) === '● Search(pattern: "*.ts")', "a search is Claude's n7: pattern, then the path as given when there is one");
	check(verboseCallLine("ls", { path: "src" }, plain) === "● Bash(ls src)" && verboseCallLine("read", { path: "a" }, tagged, true).startsWith("<error>● </error>"), "ls is the Bash(ls …) the harness maps it to; a failed call gets the red dot");
	check(writeCallLine("edit", { path: "src/b.ts" }, { ...plain, home: "C:\\Users\\me", cwd: "C:\\Work" }, false, true) === "● Update(C:\\Work\\src\\b.ts)", "ctrl+o names an edit by its absolute path with the platform separator");
	check(stampRow(Date.UTC(2026, 8, 28, 12, 5), "claude-haiku-4.5", 60, plain).length === 60 && stampRow(Date.UTC(2026, 8, 28, 12, 5), "claude-haiku-4.5", 60, plain).endsWith(" claude-haiku-4.5 "), "the transcript stamp sits flush right with Claude's paddingRight 1 (model + 1 column)");
	check(/^ +\d\d:\d\d [AP]M claude-haiku-4\.5 $/.test(stampRow(Date.UTC(2026, 8, 28, 12, 5), "claude-haiku-4.5", 60, plain)), "and reads hh:mm AM/PM, hour two digits (Claude's dR)");
	const thought = thinkingRows([{ type: "thinking", thinking: "alpha beta gamma" }, { type: "text" }], 12, plain);
	check(thought.join("|") === "∴ \x1b[2malpha beta\x1b[22m|  \x1b[2mgamma\x1b[22m", "ctrl+o shows the thinking: plain ∴, the text dim, continuation rows hang two columns");
	check(thinkingRows([{ type: "text" }], 40, plain).length === 0, "no thinking, no rows");
	check(thinkingRows([{ type: "thinking", thinking: "Plan:\n1. Run it" }], 40, tagged)[1] === "  \x1b[2m\x1b[22m<muted>1. </muted>\x1b[2mRun it\x1b[22m", "a numbered step keeps its number grey and upright, the step itself dim (m4c-long-line)");
	check(thinkingRows([{ type: "thinking", thinking: "First call:\n- command: echo ok" }], 40, tagged)[1] === "  \x1b[2m\x1b[22m<muted>- </muted>\x1b[2mcommand: echo ok\x1b[22m", "a bullet keeps its dash grey, the item dim (m5a-parallel-fail, Claude 2.1.283)");
	check(thinkingRows([{ type: "thinking", thinking: "Plan:\n1. command: `echo ok`" }], 60, tagged)[1] === "  \x1b[2m\x1b[22m<muted>1. </muted>\x1b[2mcommand: \x1b[38;2;153;204;255mecho ok\x1b[39m\x1b[22m", "inline code in ctrl+o thinking drops its backticks and turns 99ccff, still dim (m5a-parallel-fail suite run, Claude 2.1.283)");
	check(thinkingRows([{ type: "thinking", thinking: "Then check **src** with *care*." }], 80, tagged)[0] === "<muted>∴ </muted>\x1b[2mThen check src with \x1b[3mcare\x1b[23m.\x1b[22m", "ctrl+o thinking is rendered as markdown like Claude 2.1.289's: bold markers gone with no bold, emphasis italic, all dim (measure-thinking-md; links, fences and nested lists are locked by the thinking-md replay, where pi's patched renderer runs)");
	check(thinkingRows([{ type: "thinking", thinking: "## A heading" }], 40, tagged)[0] === "<muted>∴ </muted>\x1b[2mA heading\x1b[22m", "a heading in thinking loses its # and is neither bold nor coloured (Claude 2.1.289: one dim run)");
	check(resultRows("read", { path: "a" }, ok(""), { ...view(), isPartial: true }, tagged) === null, "a running read draws no rows of its own: the active group row carries its hint");
	check(resultRows("write", { path: "a" }, ok(""), { ...view(), isPartial: true }, plain)!.head === "  ⎿  …", "a running write keeps its own elbow row");
	check(resultRows("read", {}, { text: "ENOENT\nmore", isError: true, details: undefined }, view(), tagged) === null, "a failed read folds into the group like any other call; its row draws nothing");
	check(resultRows("read", {}, { text: "ENOENT\nmore", isError: true, details: undefined }, view(true), tagged)!.head === "<muted>  ⎿ \u00a0</muted><error>ENOENT</error>", "ctrl+o shows the error red under the elbow, with no glyph of its own");
	check(resultRows("edit", { path: "x.ts" }, { text: "String not found", isError: true, details: undefined }, view(), plain)!.head === "  ⎿ \u00a0Couldn't edit file", "a failed edit keeps its own row with Claude's Edit error text (ie: any tool_use_error that is not a missing file)");
	check(resultRows("edit", { path: "x.ts" }, { text: "Cannot create new file - file already exists.", isError: true }, view(), tagged)!.head === "<muted>  ⎿ \u00a0</muted><error>Couldn't edit file</error>", "Create over a file with content: Claude's red Error editing file (measured, replays/edit-create)");
	check(resultRows("edit", { path: "x.ts" }, { text: "Could not edit file: x.ts. Error code: ENOENT.", isError: true }, view(), plain)!.head === "  ⎿ \u00a0File not found", "a missing file is Claude's File not found");
	check(resultRows("edit", { path: "x.ts" }, { text: "String not found\nmore", isError: true }, view(true), plain)!.head === "  ⎿ \u00a0String not found", "ctrl+o still shows pi's own error text");
	const creation = { path: "todo.md", edits: [{ oldText: "", newText: "# Todo\n" }] };
	check(writeCallLine("edit", creation, plain) === "● Create(todo.md)", "a single edit with an empty old text is Claude's Create (_le)");
	check(writeCallLine("edit", { path: "todo.md", edits: [{ oldText: "", newText: "a" }, { oldText: "b", newText: "c" }] }, plain) === "● Update(todo.md)", "several edits stay Update, like Claude's edits[] form");
	check(editCreation(creation)?.content === "# Todo\n" && editCreation({ path: "a", edits: [{ oldText: "x", newText: "y" }] }) === undefined, "only an empty old text is a creation");
	check(writeCallLine("edit", creation, tagged, true) === "<error>● </error><b>Create</b>(todo.md)", "a failed call paints its dot in the error colour (measured: Claude ff6666 on the refused Create)");

	const wrote = resultRows("write", { path: "/home/me/n.ts", content: "a\nb" }, ok("Successfully wrote"), view(), tagged)!;
	check(wrote.head === "<muted>  ⎿ \u00a0</muted>Wrote <b>2</b> lines to <b>~/n.ts</b>", "write summary bolds the count and the path");
	check(wrote.rows.map((r) => `${r.kind}:${r.text}`).join("|") === "code: 1 a|code: 2 b" && wrote.indent === 5, "write preview numbers the content, the block sits under the elbow's text");
	const long = Array.from({ length: 14 }, (_, i) => `l${i + 1}`).join("\n");
	const preview = resultRows("write", { path: "n.ts", content: long }, ok(""), view(), plain)!.rows;
	check(preview.length === 11 && preview[10].text === "… +4 lines" && preview[9].text === " 10 l10" && preview[0].text === "  1 l1", "write shows ten lines, numbers right-aligned, then a bare count");
	check(resultRows("write", { path: "n.ts", content: long }, ok(""), view(true), plain)!.rows.length === 14, "expanded write shows everything");
	check(convertLeadingTabs("\treturn a + b;") === "  return a + b;", "a leading tab becomes two spaces, Claude's Update-diff measurement");
	check(convertLeadingTabs("\t\tx") === "    x", "two leading tabs become four spaces, one pair each");
	check(convertLeadingTabs("a\tb") === "a\tb", "a tab that is not leading is left alone");
	check(contentRows("\tconst x = 1;")[0].text === " 1   const x = 1;", "the write preview expands a leading tab to two spaces before numbering");

	const diff = " 1 one\n-2 two\n+2 2\n 3 three";
	const updated = resultRows("edit", { path: "x.ts" }, ok("done", { diff }), view(), tagged)!;
	check(updated.head === "<muted>  ⎿ \u00a0</muted>Added <b>1</b> line, removed <b>1</b> line", "update summary matches Claude's wording");
	check(resultRows("edit", { path: "x.ts" }, ok("done", { diff: " 1 one\n+2 two\n+3 three" }), view(), plain)!.head === "  ⎿ \u00a0Added 2 lines", "a pure addition names no removed count");
	check(resultRows("edit", { path: "x.ts" }, ok("done", { diff: "-2 two" }), view(), plain)!.head === "  ⎿ \u00a0Removed 1 line", "a pure removal names no added count");
	check(updated.indent === 5, "the diff sits under the elbow's text");
	check(
		updated.rows.map((r) => `${r.kind}:${r.text}`).join("|") === "context: 1  one|removed: 2 -two|added: 2 +2|context: 3  three",
		"diff rows: number first, sign column, Claude's spacing",
	);
	check(diffRows(["-  9 a", "+ 10 b", "     ..."]).map((r) => r.text).join("|") === "  9 -a| 10 +b|     ...", "numbers right-align to the widest, gaps pass through");
	check(diffRows(["-4 \treturn a + b;", "+4 \treturn a - b;"]).map((r) => r.text).join("|") === " 4 -  return a + b;| 4 +  return a - b;", "a leading tab in a diff line becomes two spaces, like Claude's Update diff");
	check(updated.rows.every((row) => row.hi === undefined), "a line rewritten end to end trips Claude's 40% guard and keeps no word span");
	const swap = diffRows(["-1 const total = a + b;", "+1 const total = a - b;"]);
	check(
		JSON.stringify([swap[0].hi, swap[1].hi]) === "[[[20,21]],[[20,21]]]",
		"one changed token is marked on both rows, shared head and tail trimmed",
	);
	const scattered = diffRows(["-1 the cat sat on the mat", "+1 the dog sat on the rug"]);
	check(
		JSON.stringify(scattered[0].hi) === "[[8,11],[23,26]]" && JSON.stringify(scattered[1].hi) === "[[8,11],[23,26]]",
		"two words changed far apart give two spans, not one block over the middle",
	);
	check(diffRows(["-1 one two", "+1 six ten"]).every((row) => row.hi === undefined), "a pair past the 40% guard keeps no spans at all");
	const importSwap = diffRows(['-1 import { clamp } from "./util";', '+1 import { clamp } from "./helpers";']);
	check(
		JSON.stringify([importSwap[0].hi, importSwap[1].hi]) === "[[[29,33]],[[29,36]]]",
		"punctuation is its own token, so a word change inside a quoted path marks only the word, not the whole \"./path\"; (Claude 2.1.280)",
	);
	check(resultRows("edit", { path: "x.ts" }, ok("done", {}), view(), plain)!.head === "  ⎿ \u00a0Updated x.ts", "edit without diff details omits counts");
	const shown = (row: Row, width: number) => paint(row, row.text, width - row.text.length).replace(/\x1b\[/g, "^");
	check(
		shown(swap[0], 27) === "^48;2;61;1;0m^38;2;220;90;90m 1 -^38;2;248;248;242mconst total = a ^48;2;92;2;0m+^48;2;61;1;0m b;   ^0m",
		"a removed row: red number and sign, line colour to the edge, the changed word brighter (Claude 2.1.280)",
	);
	check(
		shown(swap[1], 26) === "^48;2;0;27;41m^38;2;81;160;200m 1 +^38;2;248;248;242mconst total = a ^48;2;0;48;71m-^48;2;0;27;41m b;  ^0m",
		"an added row: blue number and sign on the added pair of colours",
	);
	check(shown({ kind: "context", text: " 1  one" }, 7) === "^39m^2m 1 ^22m one^0m", "a context row has no background; the gutter number is dim, the sign column and code are not, and none of it takes a foreground colour (Claude 2.1.332)");
	check(shown({ kind: "code", text: " 1 one" }, 6) === "^39m^2m 1 ^22mone^0m", "a Write-preview row dims its whole gutter, number and trailing space alike");
	check(!shown(swap[0], 27).includes("^2m") && !shown(swap[1], 26).includes("^2m"), "a removed or added row's coloured gutter is never dim");
	check(
		JSON.stringify(wrapRow({ kind: "code", text: " 4 aaaa bbbb cccc" }, 10).map((row) => row.text)) === JSON.stringify([" 4 aaaa ", "   bbbb ", "   cccc"]),
		"a written line wraps under its code, like Claude's Write preview",
	);
	check(shown(wrapRow({ kind: "removed", text: " 7 -aaaabbbbcccc" }, 12)[1], 12) === "^48;2;61;1;0m^38;2;220;90;90m   -^38;2;248;248;242mcccc    ^0m", "a wrapped row repeats the sign in the gutter colour");

	const YELLOW = "\x1b[38;2;230;219;116m";
	const paintCode: Highlight = (code) => code.replace(/"[^"]*"/g, (text) => `${YELLOW}${text}\x1b[39m`);
	check(
		JSON.stringify(tints(`a ${YELLOW}"b"\x1b[39m c`, 4)) === JSON.stringify([[6, 9, YELLOW]]),
		"a highlighter's escapes are read back as plain-text colour runs",
	);
	const lit = diffRows(['-1 const s = "old";', '+1 const s = "new";', ' 2 const t = "keep";'], paintCode);
	check(lit[0].fg === undefined, "a removed line is never syntax-highlighted — Claude branches on the marker before tokenising");
	check(JSON.stringify(lit[1].fg) === JSON.stringify([[14, 19, YELLOW]]), "the added line is tinted, offset past the gutter");
	check(JSON.stringify(lit[2].fg) === JSON.stringify([[14, 20, YELLOW]]), "a context line keeps its tokens too");
	const PINK = "\x1b[38;2;249;38;114m";
	const asKeyword: Highlight = (code) => code.replace(/\b(const|for|return)\b/g, (word) => `${PINK}${word}\x1b[39m`);
	const kw = diffRows(["+1 const x = 1;", "+2 for (;;) return;"], asKeyword);
	check(
		JSON.stringify(kw[0].fg) === JSON.stringify([[4, 9, "\x1b[38;2;102;217;239m"]]),
		"const takes Claude's storage cyan, not the keyword pink",
	);
	check(
		JSON.stringify(kw[1].fg) === JSON.stringify([[4, 7, PINK], [13, 19, PINK]]),
		"for and return stay pink — only the sixteen storage words move",
	);
	check(
		JSON.stringify(diffRows(['+1 s = "const";'], (code) => code.replace(/"const"/, (t) => `${PINK}${t}\x1b[39m`))[0].fg) ===
			JSON.stringify([[8, 15, PINK]]),
		"a run reading \"const\" with its quotes is a string and is left alone",
	);
	const asFunctionName: Highlight = (code) =>
		code.replace(/\badd/, (m) => `${YELLOW}${m}\x1b[39m`).replace(/(add\x1b\[39m)\(/, (_m, name) => `${name}${YELLOW}(\x1b[39m`);
	check(
		JSON.stringify(diffRows(["+1 export function add(a) {"], asFunctionName)[0].fg) === JSON.stringify([[20, 23, YELLOW]]),
		"a paren the highlighter coloured as its own run right after the function name loses that colour — Claude paints it plain",
	);
	const openParenOwnColour: Highlight = (code) => code.replace(/\badd/, (m) => `${YELLOW}${m}\x1b[39m`).replace("(", `${PINK}(\x1b[39m`);
	check(
		JSON.stringify(diffRows(["+1 add(a);"], openParenOwnColour)[0].fg) === JSON.stringify([[4, 7, YELLOW], [7, 8, PINK]]),
		"a paren the highlighter coloured differently from the name keeps its own colour",
	);
	const litRow = shown(lit[1], 24);
	check(
		litRow.includes("^38;2;230;219;116m") && litRow.includes("^48;2;0;48;71m") && litRow.startsWith("^48;2;0;27;41m"),
		"one row carries all three: line background, changed-word background and the token colour",
	);
	check(
		diffRows(["-1 a", "+1 b"], () => "different text")[0].fg === undefined,
		"a highlighter that rewrites the text is ignored rather than shifting colours onto the wrong characters",
	);
	const wrappedTint = wrapRow({ kind: "added", text: " 7 +aaaa bbbb", fg: [[6, 12, YELLOW]] }, 9);
	check(
		JSON.stringify(wrappedTint.map((row) => row.fg)) === JSON.stringify([[[6, 9, YELLOW]], [[4, 7, YELLOW]]]),
		"a token colour crossing the wrap is cut and re-based like a changed-word span",
	);

	const wide: Row = { kind: "added", text: " 7 +aaaabbbbccccdddd" };
	const wrapped = wrapRow(wide, 12);
	check(
		wrapped.map((row) => row.text).join("|") === " 7 +aaaabbbb|   +ccccdddd",
		"a long line wraps: the number column blanks out but the sign repeats",
	);
	check(wrapRow({ kind: "added", text: " 7 +short" }, 40).length === 1, "a line that fits is not split");
	check(wrapRow({ kind: "code", text: "3 aaaa bbbb cc" }, 11).every((row) => row.text.length <= 11), "a space right at the edge stays inside the width, so no piece gets cut with an ellipsis");
	check(wrapRow({ kind: "muted", text: "     ..." }, 4).length === 1, "the gap row is never wrapped");
	const longOutput = wrapRow({ kind: "muted", text: `    ${"x".repeat(400)}` }, 132);
	check(
		longOutput.length === 4 &&
			longOutput.every((row) => visibleWidth(row.text) <= 132) &&
			longOutput[0].text === `    ${"x".repeat(128)}` &&
			longOutput.map((row) => row.text.replace(MUTED_INDENT, "")).join("") === "x".repeat(400),
		"a bash/grep/read output line longer than the terminal wraps into several rows instead of pi's old hard cut, like Claude's Bash wrap of print('x'*400) (measured live, m4c-long-line)",
	);
	check(wrapRow({ kind: "muted", text: "short line" }, 132).length === 1, "an output line that already fits is left alone");
	check(
		wrapRow({ kind: "context", text: " 7  const total = a + b;" }, 16).map((row) => row.text).join("|") === " 7  const total |    = a + b;",
		"the break lands on a space and keeps it, so nothing shifts",
	);
	const carried = wrapRow({ kind: "removed", text: " 7 -aaaabbbbcccc", hi: [[6, 14]] }, 12);
	check(
		JSON.stringify(carried.map((row) => row.hi)) === "[[[6,12]],[[4,6]]]",
		"a span crossing the wrap is cut and re-based onto both rows",
	);
	const longDiff = Array.from({ length: 25 }, (_, i) => `+${i} x`).join("\n");
	const rows = resultRows("edit", { path: "x" }, ok("", { diff: longDiff }), view(), plain)!.rows;
	check(rows.length === 25, "an edit shows its whole diff — only a write truncates");
	check(more(1, "ctrl+o to expand")[0].text === "… +1 line (ctrl+o to expand)", "the hint says one line, not one lines");

	check(trimDiffContext(["   ...", " 8   }", " 9 ", "-10 a", "+10 b", " 11 c", "   ..."]).join("|") === " 8   }| 9 |-10 a|+10 b| 11 c", "pi's own \"...\" before the first or after the last change is dropped: Claude 2.1.280's Update of src/shapes.ts line 10 starts at its first context row");
	check(trimDiffContext(["-1 a", "+1 b", "   ...", "-9 c", "+9 d"]).join("|") === "-1 a|+1 b|   ...|-9 c|+9 d", "a gap between two hunks stays");
	const tailContext = [" 1 a", " 2 b", " 3 c", "-4 old", "+4 new", " 5 d", " 6 e", " 7 f", " 8 g", "    ..."];
	check(
		trimDiffContext(tailContext).join("|") === " 1 a| 2 b| 3 c|-4 old|+4 new| 5 d| 6 e| 7 f",
		"3 lines of context after the last hunk, nothing after that — no trailing gap row",
	);
	const farApart = [
		"-4 old",
		"+4 new",
		...Array.from({ length: 10 }, (_, i) => ` ${i + 5} x${i}`),
		"-16 old2",
		"+16 new2",
	];
	check(
		trimDiffContext(farApart).join("|") === "-4 old|+4 new| 5 x0| 6 x1| 7 x2|    ...| 12 x7| 13 x8| 14 x9|-16 old2|+16 new2",
		"two hunks far apart keep 3 lines of context on each side and a gap row between them",
	);
	const plan = "C:\\Users\\me\\.pi\\agent\\plans\\plan-a-b.md";
	check(writeCallLine("write", { path: plan }, tagged) === "<borderAccent>● </borderAccent><b>Updated plan</b>", "a write to the plan file is Claude 2.1.280's \"● Updated plan\" row, no path");
	check(writeCallLine("edit", { path: plan }, plain) === "● Updated plan", "an edit to the plan file too");
	check(resultRows("write", { path: plan, content: "a\nb" }, ok("done"), view(), tagged)!.head === "<muted>  ⎿ \u00a0/plan to preview</muted>", "the plan file result is \"⎿ /plan to preview\", no content");
	check(!isPlanFile("/home/me/plans/a.md") && isPlanFile("/home/me/.pi/agent/plans/a.md"), "only pi's own plans folder counts");
	check(isPlanFile("C:\\sandbox\\agent\\plans\\a.md", "C:/sandbox/agent/plans") && !isPlanFile("C:\\sandbox\\agent\\a.md", "C:/sandbox/agent/plans"), "a PI_CODING_AGENT_DIR elsewhere keeps its own plans folder");
	console.log("\nAll claude-tools checks passed.");
}
