import { clip, isAbort, isRejected } from "../claude-tools/rows.ts";
import { RUNNING_IN_BACKGROUND } from "./shells.ts";

export type Style = { fg: (role: string, text: string) => string; bold: (text: string) => string };

const RESULT_ELBOW = "  ⎿  ";
const INDENT = "     ";

export const DEFAULT_TIMEOUT_SECONDS = 120;

export function withDefaultTimeout<T extends { timeout?: number }>(params: T): T {
	return params.timeout === undefined ? { ...params, timeout: DEFAULT_TIMEOUT_SECONDS } : params;
}

const SHELL_WRAPPER = /^\s*(?:rtk\s+)?(?:(?:powershell|pwsh)(?:\.exe)?(?:\s+-(?!c(?:ommand)?\s)\S+)*\s+-c(?:ommand)?|(?:ba|z)?sh(?:\s+-l)?\s+-l?c)\s+/i;

export function commandBody(raw: string): string {
	const unwrapped = raw.replace(SHELL_WRAPPER, "");
	const inner = unwrapped === raw ? raw : unwrapped.trim().replace(/^(["'])([\s\S]*?)\1?\s*$/, "$2");
	return inner.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? raw.trim();
}

export function describeBash(args: Record<string, unknown>): { activity: string; hint: string } {
	const command = String(args.command ?? "");
	return { activity: `Running ${clip(command)}`, hint: `$ ${commandBody(command)}` };
}

export function doneLine(intent: string, s: Style): string {
	return s.fg("muted", `Ran ${intent}`);
}

export function verboseCallLine(command: string, failed: boolean, s: Style): string {
	return s.fg(failed ? "error" : "borderAccent", "● ") + s.bold("Bash") + `(${command})`;
}

export function backgroundLines(command: string, s: Style): string[] {
	return [verboseCallLine(command, false, s), s.fg("muted", `${RESULT_ELBOW}${RUNNING_IN_BACKGROUND}`)];
}

export function stopCallLine(failed: boolean, s: Style): string {
	return s.fg(failed ? "error" : "borderAccent", "● ") + s.bold("Stop Task");
}

export function stopResultLine(command: string | undefined, error: string | undefined, s: Style): string {
	return s.fg("muted", RESULT_ELBOW) + (error !== undefined ? s.fg("error", `Error: ${error}`) : `${command ?? ""} · stopped`);
}

const TIMED_OUT = /(?:\n\n)?Command timed out after (\d+) seconds$/;
const LEADING_EXIT = /^Exit code (\d+)\n/;

export function timedOutError(error: Error): Error {
	const found = error?.message?.match(TIMED_OUT);
	if (!found) return error;
	const output = error.message.slice(0, found.index);
	return new Error(`Exit code 143\n${output ? `${output}\n` : ""}Command timed out after ${found[1]}s`);
}

export function exitCodeOf(output: string): number | null {
	const found = output.match(LEADING_EXIT) ?? output.match(/exit(?:ed with)? code:? (\d+)/);
	return found ? parseInt(found[1], 10) : null;
}

const EXIT_STATUS = /(?:^\(no output\))?\s*Command exited with code \d+$/;
const FULL_OUTPUT_NOTE = /\s*\[Showing [^\]\n]*Full output: ([^\]\n]+)\]$/;
export const CLAUDE_BASH_MAX_CHARS = 30000;

export function displayOutput(output: string, readHead: (path: string) => string | undefined): string {
	const body = output.replace(LEADING_EXIT, "").replace(EXIT_STATUS, "");
	const note = body.match(FULL_OUTPUT_NOTE);
	if (!note) return body === "(no output)" ? "(No output)" : body;
	return (readHead(note[1]) ?? body.slice(0, note.index)).slice(0, CLAUDE_BASH_MAX_CHARS);
}

export function moreOutputNote(output: string, sizeOf: (path: string) => number | undefined, shortPath: (path: string) => string): string | undefined {
	const note = output.replace(EXIT_STATUS, "").match(FULL_OUTPUT_NOTE);
	const size = note ? sizeOf(note[1]) : undefined;
	if (!note || size === undefined || size <= CLAUDE_BASH_MAX_CHARS) return undefined;
	return `… more output (${(size / 1024).toFixed(1).replace(/\.0$/, "")}KB in all) saved to ${shortPath(note[1])}`;
}

export function resultLines(output: string, exitCode: number | null, expanded: boolean, s: Style): string[] | null {
	if (!expanded || isAbort(output)) return null;
	const failed = exitCode !== 0 && exitCode !== null;
	const body = output.replace(/\s+$/, "");
	const paint = (text: string) => (failed ? s.fg("error", text) : body === "(No output)" ? s.fg("muted", text) : text);
	const lines = [...(failed ? [`Error: Exit code ${exitCode}`] : []), ...(body === "" ? [] : body.split(/\r?\n/))];
	return lines.map((line, i) => (i === 0 ? s.fg("muted", RESULT_ELBOW) : INDENT) + paint(line));
}

export function rejectedLines(output: string, s: Style): string[] | null {
	return isRejected(output) ? [s.fg("muted", `${RESULT_ELBOW}Interrupted · What should Claude do instead?`)] : null;
}

if (process.env.INTENT_TOOLS_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const plain: Style = { fg: (_r, t) => t, bold: (t) => t };
	const tagged: Style = { fg: (r, t) => `<${r}>${t}</${r}>`, bold: (t) => t };
	check(commandBody('powershell -NoProfile -Command "\n  $q = Get-MsmqQueue -QueueType Private\n  $q | Select Name\n"') === "$q = Get-MsmqQueue -QueueType Private", "a multi-line powershell -Command names its first real line, not the wrapper");
	check(commandBody('pwsh -NoProfile -c "Get-Date"') === "Get-Date", "a one-line pwsh -c loses its wrapper and quotes");
	check(commandBody("bash -lc 'ls -la /tmp'") === "ls -la /tmp", "bash -lc is unwrapped too");
	check(commandBody("git status") === "git status" && commandBody('echo "a"') === 'echo "a"', "a plain command is left alone, quotes and all");
	check(describeBash({ command: "git status\nmore" }).hint === "$ git status", "the active group's hint is the command under a $, like Claude's bash display hint");
	check(describeBash({ command: "sleep 3 && echo ok" }).activity === "Running sleep 3 && echo ok" && describeBash({ command: "y".repeat(60) }).activity === `Running ${"y".repeat(49)}…`, "a call with no description is summarised as Claude's \"Running <command>\", cut at 50 columns");
	check(withDefaultTimeout({ command: "grep -r x ." }).timeout === 120, "a command without a timeout gets Claude Code's two minutes instead of running forever");
	check(withDefaultTimeout({ command: "dotnet test", timeout: 900 }).timeout === 900, "an explicit timeout is kept");
	check(doneLine("Check git status", tagged) === "<muted>Ran Check git status</muted>", "finished command is one grey line");
	check(verboseCallLine("echo hi", false, tagged) === "<borderAccent>● </borderAccent>Bash(echo hi)" && verboseCallLine("exit 3", true, tagged).startsWith("<error>● </error>"), "ctrl+o names the call Claude's way, ● Bash(command), with a red dot when it failed");
	check(resultLines("only\n", 0, false, plain) === null, "successful collapsed result draws nothing");
	check(resultLines("boom", 1, false, plain) === null, "a failed command draws no red row; it folds into the grey group line");
	check(resultLines("Command aborted", 1, true, plain) === null, "an aborted command draws no error row (pi core prints Interrupted)");
	check(resultLines("partial", 3, true, tagged)!.join("|") === `<muted>${RESULT_ELBOW}</muted><error>Error: Exit code 3</error>|     <error>partial</error>`, "ctrl+o on a failed command: Claude's red \"Error: Exit code N\" under the elbow, then the output in red, no ✗");
	check(resultLines("", 7, true, plain)!.join("|") === `${RESULT_ELBOW}Error: Exit code 7`, "a failed command with no output is the one error line");
	check(resultLines("a\r\nb\r\n", 0, true, tagged)!.join("|") === `<muted>${RESULT_ELBOW}</muted>a|     b`, "ctrl+o on a good command: the first line sits on the elbow row, the rest five columns in, default colour");
	check(rejectedLines("The user doesn't want to proceed with this tool use. The tool use was rejected.", tagged)!.join("|") === `<muted>${RESULT_ELBOW}Interrupted · What should Claude do instead?</muted>` && rejectedLines("ok", plain) === null, "a declined bash ask is Claude's grey Interrupted row, collapsed or not");
	const many = Array.from({ length: 25 }, (_, i) => `l${i}`).join("\n");
	check(resultLines(many, 0, true, plain)!.length === 25 && resultLines(many, 0, true, plain)!.at(-1) === "     l24", "ctrl+o shows every line, like Claude's detailed transcript (m4d-bash-rows: lines 0-5184 on screen)");
	check(displayOutput("partial\n\n\nCommand exited with code 3", () => undefined) === "partial" && displayOutput("(no output)\n\nCommand exited with code 7", () => undefined) === "", "pi's own exit-status line and empty-output placeholder leave the display; Claude's Error line replaces them");
	check(displayOutput("(no output)", () => undefined) === "(No output)", "a good command with no output says Claude's \"(No output)\"");
	check(resultLines("(No output)", 0, true, tagged)!.join("|") === `<muted>${RESULT_ELBOW}</muted><muted>(No output)</muted>`, "and draws it grey, like Claude's detailed transcript (m4c-long-line)");
	const tail = "8000\r\n9999\r\n\n[Showing lines 8001-10000 of 10000. Full output: C:\\Temp\\pi-bash-x.log]";
	check(displayOutput(tail, (path) => (path === "C:\\Temp\\pi-bash-x.log" ? "0\r\n1\r\n" : undefined)) === "0\r\n1\r\n", "a cut output shows the head of the full output file, like Claude's display, with no truncation marker");
	check(displayOutput(tail, () => undefined) === "8000\r\n9999","a missing full output file falls back to pi's kept tail without its bracket");
	check(displayOutput("x\n\n[Showing lines 1-1 of 1. Full output: f]", () => "y".repeat(40000)).length === CLAUDE_BASH_MAX_CHARS, "the head stops at Claude's 30000-character bash cut");
	check(displayOutput("a\n\n[Showing lines 2-3 of 3. Full output: f]\n\nCommand exited with code 1", () => "z\n").startsWith("z"), "a failed cut output reads the head too");
	const home = (path: string) => path.replace("C:\\Temp", "~");
	check(moreOutputNote(tail, () => 58_880, home) === "… more output (57.5KB in all) saved to ~\\pi-bash-x.log", "a cut output names its full size and file (Claude 2.1.332, m4d-bash-rows)");
	check(moreOutputNote(tail, () => 20_000, home) === undefined && moreOutputNote(tail, () => undefined, home) === undefined && moreOutputNote("short", () => 58_880, home) === undefined, "no note when the head shows everything, the file is gone or nothing was cut");
	const timedOut = timedOutError(new Error("Command timed out after 2 seconds")).message;
	check(timedOut === "Exit code 143\nCommand timed out after 2s", "a killed timeout tells the model Claude's words (m6a-measure-timeout request dump: Exit code 143 / Command timed out after 2s)");
	check(timedOutError(new Error("part\n\nCommand timed out after 5 seconds")).message === "Exit code 143\npart\nCommand timed out after 5s" && timedOutError(new Error("boom")).message === "boom", "output before the timeout stays; other errors pass through");
	check(exitCodeOf(timedOut) === 143 && resultLines(displayOutput(timedOut, () => undefined), 143, true, tagged)!.join("|") === `<muted>${RESULT_ELBOW}</muted><error>Error: Exit code 143</error>|     <error>Command timed out after 2s</error>`, "ctrl+o draws it as Claude does: red Error: Exit code 143, then the timeout line");
	check(backgroundLines("sleep 9", tagged).join("|") === `<borderAccent>● </borderAccent>Bash(sleep 9)|<muted>${RESULT_ELBOW}Running in the background (↓ to manage)</muted>`, "ctrl+o on a backgrounded call: blue dot, then Claude's grey Running in the background (↓ to manage)");
	check(stopCallLine(false, tagged) === "<borderAccent>● </borderAccent>Stop Task" && stopResultLine("python x", undefined, tagged) === `<muted>${RESULT_ELBOW}</muted>python x · stopped`, "TaskStop draws Claude's Stop Task block, command · stopped under the elbow (m6a-measure-stop)");
	check(stopCallLine(true, tagged) === "<error>● </error>Stop Task" && stopResultLine(undefined, "No task found with ID: b1", tagged) === `<muted>${RESULT_ELBOW}</muted><error>Error: No task found with ID: b1</error>`, "a refused TaskStop: Claude 2.1.283's red dot and red `Error: <message>` under the elbow (live m6a-stop capture 2026-10-04)");
}
