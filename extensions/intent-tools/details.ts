import { duration } from "../claude-tools/rows.ts";
import type { Status } from "./shells.ts";

export type Paint = { bold: (text: string) => string; hex: (color: string, text: string) => string; italic: (text: string) => string };
export type ShellView = { status: Status; exitCode?: number | null; command: string; description?: string; startedAt: number; endedAt?: number; output: string; bytesTotal: number };

export const ACCENT = "99ccff";
const GREY = "999999";
const GREEN = "87af87";
const RED = "ff6666";
const LABEL_WIDTH = 10;
const BOX_LINES = 10;
const COMMAND_CHARS = 280;
const TITLE_CHARS = 200;
export const OUTPUT_READ_BYTES = 8192;

function label(text: string, p: Paint): string {
	return p.bold(text.padEnd(LABEL_WIDTH));
}

function clipTo(text: string, max: number): string {
	return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function tailLines(content: string): string[] {
	return content.split("\n").filter((line) => line !== "").slice(-BOX_LINES);
}

function size(bytes: number): string {
	if (bytes < 1024) return `${bytes} bytes`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

function statusText(view: ShellView, p: Paint): string {
	const code = view.status !== "running" && view.exitCode !== undefined && view.exitCode !== null ? ` (exit code: ${view.exitCode})` : "";
	if (view.status === "running") return view.status;
	return p.hex(view.status === "completed" ? GREEN : RED, `${view.status}${code}`);
}

function outputRows(view: ShellView, width: number, p: Paint): string[] {
	if (view.output === "") return [`  ${p.hex(GREY, view.status === "running" ? "No output yet" : "No output")}`];
	const lines = tailLines(view.output.replace(/\r\n/g, "\n"));
	const box = Math.max(4, width - 4);
	const room = box - 4;
	const body = Array.from({ length: BOX_LINES }, (_, i) => `  │ ${clipTo(lines[i] ?? "", room).padEnd(room)} │`);
	const more = view.bytesTotal > view.output.length ? ` of ${size(view.bytesTotal)}` : "";
	return [`  ╭${"─".repeat(box - 2)}╮`, ...body, `  ╰${"─".repeat(box - 2)}╯`, `  ${p.italic(p.hex(GREY, `Showing ${lines.length} ${lines.length === 1 ? "line" : "lines"}${more}`))}`];
}

export function detailRows(view: ShellView, width: number, now: number, p: Paint): string[] {
	const hint = ["← to go back", ...(view.status === "running" ? ["x to stop"] : []), "Enter/Space to close", "Esc to close"].join(" · ");
	return [
		p.hex(ACCENT, "─".repeat(width)),
		`  ${p.bold(p.hex(ACCENT, clipTo(view.description || view.command, TITLE_CHARS)))}`,
		`  ${p.hex(GREY, "shell")}`,
		"",
		`  ${label("Status:", p)}${statusText(view, p)}`,
		`  ${label("Runtime:", p)}${duration((view.endedAt ?? now) - view.startedAt)}`,
		`  ${label("Command:", p)}${clipTo(view.command, COMMAND_CHARS)}`,
		"",
		`  ${p.bold("Output")}`,
		...outputRows(view, width, p),
		"",
		`  ${p.italic(p.hex(GREY, hint))}`,
	];
}

export function pill(count: number, focused: boolean, agents = 0): string | undefined {
	if (count === 0) return undefined;
	const text = agents > 0 ? `${count + agents} background tasks` : count === 1 ? "1 shell" : `${count} shells`;
	return focused ? `[7m${text}[27m` : text;
}

if (process.env.INTENT_DETAILS_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const plain: Paint = { bold: (t) => t, hex: (_c, t) => t, italic: (t) => t };
	const tagged: Paint = { bold: (t) => `<b>${t}</b>`, hex: (c, t) => `<${c}>${t}</${c}>`, italic: (t) => `<i>${t}</i>` };
	const running: ShellView = { status: "running", command: "python -c x", description: "Print and wait", startedAt: 0, output: "", bytesTotal: 0 };
	const rows = detailRows(running, 132, 6000, plain);
	check(rows.join("\n") === ["─".repeat(132), "  Print and wait", "  shell", "", "  Status:   running", "  Runtime:  6s", "  Command:  python -c x", "", "  Output", "  No output yet", "", "  ← to go back · x to stop · Enter/Space to close · Esc to close"].join("\n"), "a running shell with no output draws Claude 2.1.332's twelve rows: the description as title, `shell` under it, `Output` without a colon, `No output yet`, the stop key before the close keys (m6a-details)");
	const colours = detailRows(running, 10, 6000, tagged);
	check(colours[0] === `<${ACCENT}>${"─".repeat(10)}</${ACCENT}>` && colours[1] === `  <b><${ACCENT}>Print and wait</${ACCENT}></b>` && colours[2] === "  <999999>shell</999999>" && colours[4] === "  <b>Status:   </b>running" && colours.at(-1) === "  <i><999999>← to go back · x to stop · Enter/Space to close · Esc to close</999999></i>", "99ccff rule and bold title, grey subtitle, bold labels, a running status in the default colour, grey italic hint");
	check(detailRows({ ...running, description: undefined }, 40, 0, plain)[1] === "  python -c x" && detailRows({ ...running, status: "completed", exitCode: 0 }, 40, 0, plain)[9] === "  No output", "a shell without a description is titled by its command; a finished one with no output reads `No output`");
	const printed = detailRows({ ...running, output: Array.from({ length: 15 }, (_, i) => `line ${i}\n`).join(""), bytesTotal: 105 }, 132, 4000, plain);
	check(printed[9] === `  ╭${"─".repeat(126)}╮` && printed[10] === `  │ line 5${" ".repeat(118)} │` && printed[19] === `  │ line 14${" ".repeat(117)} │` && printed[20] === `  ╰${"─".repeat(126)}╯` && printed[21] === "  Showing 10 lines", "output: the last ten non-empty lines in a 128-wide round box, Showing 10 lines (m6a-details)");
	check(detailRows({ ...running, status: "completed", exitCode: 0, endedAt: 3000 }, 40, 9000, plain)[4] === "  Status:   completed (exit code: 0)" && !detailRows({ ...running, status: "completed", exitCode: 0 }, 40, 0, plain).at(-1)!.includes("x to stop"), "a finished shell shows its exit code and no stop key");
	check(tailLines("a\nb\n").join("|") === "a|b" && tailLines("a\nb").join("|") === "a|b" && tailLines("a\n\nb").join("|") === "a|b", "tail lines drop every empty slot");
	check(pill(0, false) === undefined && pill(1, false) === "1 shell" && pill(1, true) === "\x1b[7m1 shell\x1b[27m", "the pill counts shells and turns inverse when ↓ focuses it (raw capture: ESC[7m1 shell ESC[27m)");
	check(pill(2, true) === "[7m2 shells[27m" && pill(1, false, 1) === "2 background tasks" && pill(5, false) === "5 shells", "agents count into the pill as background tasks (m15-shells-mixed main; the ← for agents beside it in Claude's capture is other sessions, an accepted exception)");
	check(detailRows({ ...running, output: "boom\n", bytesTotal: 5 }, 132, 0, plain).at(-3) === "  Showing 1 line", "one output line reads Showing 1 line (m15-shells-list details)");
	console.log("All intent-tools details checks passed.");
}
