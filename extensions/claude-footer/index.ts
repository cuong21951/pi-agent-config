import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

const ANSI = /\x1b\[[0-9;]*m/g;
const SEPARATOR = " · ";
const MODE_STATUS = "modes";
// ponytail: the permission extension badges yolo with a bare word; the mode row already says it.
const VOICE_STATUS = "voice";
const PONYTAIL_STATUS = "ponytail";
const TASKS_HINT_STATUS = "tasks-hint";
const SHELLS_STATUS = "shells";
const HIDDEN_STATUSES = new Set([MODE_STATUS, VOICE_STATUS, PONYTAIL_STATUS, TASKS_HINT_STATUS, SHELLS_STATUS, "mcp", "pi-permission-system"]);
const CYCLE_HINT = /(?:\x1b\[[0-9;]*m)* \(shift\+tab to cycle\)(?:\x1b\[[0-9;]*m)*/;
const GUTTER = "  ";

function plainWidth(text: string): number {
	return text.replace(ANSI, "").length;
}

export type Paint = (role: string, text: string) => string;

export type FooterFacts = {
	statuses: string[];
	ponytail?: string;
	model: string;
	contextPercent: number | null;
};

const sgr = (code: string, text: string) => `\x1b[${code}m${text}\x1b[0m`;

function contextCode(percent: number): string {
	return percent >= 85 ? "38;5;167" : percent >= 60 ? "38;5;179" : "38;5;108";
}

export function ponytailBadge(status: string | undefined): string | undefined {
	const mode = status?.replace(ANSI, "").match(/ponytail:\s*\S*\s*([a-z]+)\s*$/i)?.[1]?.toUpperCase();
	if (!mode) return undefined;
	return mode === "FULL" ? "[PONYTAIL]" : `[PONYTAIL:${mode}]`;
}

export function displayName(model: string): string {
	return model.replace(/^Claude\s+/, "").replace(/\s*\(latest\)$/, "");
}

export function composeFooter(f: FooterFacts, _paint: Paint, maxWidth?: number): string {
	const parts = f.ponytail ? [sgr("38;5;108", f.ponytail)] : [];
	parts.push(sgr("38;5;110", displayName(f.model)));
	if (f.contextPercent !== null) parts.push(sgr(contextCode(f.contextPercent), `ctx ${Math.round(f.contextPercent)}%`));
	parts.push(...f.statuses);
	const line = parts.join(sgr("38;5;240", SEPARATOR));
	return maxWidth === undefined ? line : truncateToWidth(line, maxWidth, "…");
}

export function withShells(mode: string, shells?: string): string {
	return shells ? `${mode.replace(CYCLE_HINT, "\x1b[0m")}${sgr("38;2;153;153;153", SEPARATOR)}${sgr("38;2;0;204;204", shells)}` : mode;
}

const INTERRUPT_HINT = "esc to interrupt";
const STOP_HINT = "esc to stop";
const MANAGE_HINT = "↓ to manage";
const VIEW_TASKS_HINT = "enter to view tasks";
const FOCUSED_PILL = "\x1b[7m";

const grey = (text: string) => sgr("38;2;153;153;153", text);

export function escapeHint(busy: boolean, viewingLiveAgent: boolean): string | undefined {
	return viewingLiveAgent ? STOP_HINT : busy ? INTERRUPT_HINT : undefined;
}

export function trailingHints(tasksHint: string | undefined, escape: string | undefined, shells: string | undefined, fleetCount: number): string[] {
	const manage = shells?.includes(FOCUSED_PILL) ? VIEW_TASKS_HINT : MANAGE_HINT;
	return [tasksHint, escape ? grey(escape) : undefined, shells || fleetCount > 0 ? grey(manage) : undefined].filter((hint): hint is string => Boolean(hint));
}

export function composeModeRow(mode: string, width: number, voice?: string, hints: string[] = []): string {
	const left = hints.reduce((row, hint) => `${row}${grey(SEPARATOR)}${hint}`, mode);
	if (!voice) return truncateToWidth(left, width, "…");
	const gap = width - plainWidth(left) - plainWidth(voice);
	return gap < 1 ? truncateToWidth(left, width, "…") : `${left}${" ".repeat(gap)}${voice}`;
}

export function visibleStatuses(statuses: Map<string, string>, _paint: Paint): string[] {
	return [...statuses]
		.filter(([key, text]) => !HIDDEN_STATUSES.has(key) && text.replace(ANSI, "").trim() !== "")
		.map(([, text]) => text.trim());
}

type Usage = { input?: number; cacheRead?: number; cacheWrite?: number };
type Message = { role?: string; usage?: Usage };
type Entry = { type?: string; message?: Message };

function promptTokens(usage: Usage | undefined): number {
	return (usage?.input ?? 0) + (usage?.cacheRead ?? 0) + (usage?.cacheWrite ?? 0);
}

function reportedUsage(message: Message | undefined): Usage | undefined {
	return message?.role === "assistant" && promptTokens(message.usage) > 0 ? message.usage : undefined;
}

export function lastUsage(entries: Entry[]): Usage | undefined {
	for (let i = entries.length - 1; i >= 0; i--) {
		const usage = entries[i].type === "message" ? reportedUsage(entries[i].message) : undefined;
		if (usage) return usage;
	}
	return undefined;
}

export function contextPercent(usage: Usage | undefined, contextWindow: number | undefined): number | null {
	if (!usage || !contextWindow) return null;
	return Math.min(100, Math.max(0, Math.round((promptTokens(usage) / contextWindow) * 100)));
}

type FleetRegistry = { fleetLines?: (width: number, theme: unknown) => string[]; fleetHint?: (theme: unknown) => string | undefined; agentView?: () => { running: boolean } | undefined };

export function fleetRegistry(): FleetRegistry | undefined {
	return (globalThis as Record<symbol, unknown>)[Symbol.for("pi-subagents:manager")] as FleetRegistry | undefined;
}

export function footerRows(line: string, modeRow: string | undefined, fleetHint: string | undefined, fleetLines: string[]): string[] {
	const second = fleetHint ?? modeRow;
	return [...(second === undefined ? [line] : [line, second]).map((row) => GUTTER + row), ...fleetLines];
}

const TRANSCRIPT_STATUS = "verbose ";
const TRANSCRIPT_KEYS = "↑/↓ to scroll · v to open in notepad · ? for shortcuts";

export function transcriptOn(): boolean {
	return (globalThis as { __claudeTranscript?: boolean }).__claudeTranscript === true;
}

const BANG_HINT = "! for shell mode";

function bangTyped(): boolean {
	return (globalThis as { __claudeEditor?: { getText(): string } }).__claudeEditor?.getText().startsWith("!") === true;
}

export type TranscriptView = { rows?: string[]; tail?: string; right?: string; plainRight?: boolean; lead?: string };

const LEAD = (text: string) => `[38;2;255;153;51m${text}[39m`;

const BADGE_FLOOR = 7;

export function wrapRight(text: string, width: number): string[] {
	if (visibleWidth(text) <= width) return [text];
	const rows = [""];
	for (const word of text.trimEnd().split(" ")) {
		const last = rows.length - 1;
		const joined = rows[last] === "" ? word : `${rows[last]} ${word}`;
		if (visibleWidth(joined) <= width) {
			rows[last] = joined;
			continue;
		}
		const room = rows[last] === "" ? width : width - visibleWidth(rows[last]) - 1;
		const fill = word.length > width ? word.slice(0, room) : "";
		rows[last] = fill ? `${rows[last]}${rows[last] === "" ? "" : " "}${fill}` : rows[last];
		let rest = fill ? word.slice(fill.length) : word;
		while (rest.length > width) {
			rows.push(rest.slice(0, width));
			rest = rest.slice(width);
		}
		rows.push(rest);
	}
	if (text.endsWith(" ") && visibleWidth(rows[rows.length - 1]) >= width) rows.push("");
	return rows;
}

export function flexRow(left: string, right: string, width: number, paintLeft: (text: string) => string, paintRight: (text: string) => string): string[] {
	const leftWidth = visibleWidth(left);
	const rightWidth = visibleWidth(right);
	const overflow = GUTTER.length + leftWidth + rightWidth - width;
	if (overflow <= 0) return [GUTTER + paintLeft(left) + " ".repeat(-overflow) + paintRight(right)];
	const leftEdge = Math.round(GUTTER.length + leftWidth - (overflow * leftWidth) / (leftWidth + rightWidth));
	const longestWord = Math.max(...right.split(" ").map((word) => word.length));
	const rightRoom = Math.max(width - leftEdge, Math.min(BADGE_FLOOR, longestWord));
	const leftRoom = width - GUTTER.length - rightRoom;
	const shown = leftWidth > leftRoom ? `${stripTerminalSequences(truncateToWidth(left, leftRoom - 1, ""))}…` : left;
	const wrapped = wrapRight(right, rightRoom);
	return wrapped.map((line, index) => (index === 0 ? GUTTER + paintLeft(shown) : " ".repeat(GUTTER.length + leftRoom)) + paintRight(line));
}

export function transcriptRows(width: number, paint: Paint, view: TranscriptView = {}): string[] {
	const rule = `[2m${"─".repeat(width)}[22m`;
	if (view.rows) return [rule, ...view.rows];
	const right = view.right ?? TRANSCRIPT_STATUS;
	const parts = [...(view.lead ? [view.lead] : []), "Showing detailed transcript", "ctrl+o to toggle"];
	const full = [...parts, TRANSCRIPT_KEYS].join(SEPARATOR);
	const keys = GUTTER.length + visibleWidth(full) + visibleWidth(right) < width ? TRANSCRIPT_KEYS : "? for shortcuts";
	const hint = [...parts, view.tail ?? keys].join(SEPARATOR);
	const paintHint = (text: string) => (view.lead && text.startsWith(view.lead) ? LEAD(view.lead) + paint("muted", text.slice(view.lead.length)) : paint("muted", text));
	return [rule, ...flexRow(hint, right, width, paintHint, (text) => (view.plainRight ? text : paint("muted", text)))];
}

export default function (pi: ExtensionAPI) {
	let usage: Usage | undefined;
	let dialogOpen = false;
	let busy = false;
	let requestRender = () => {};
	const transcriptView = (width: number): TranscriptView => {
		const view = { ...(globalThis as { __claudeTranscriptView?: (width: number) => TranscriptView }).__claudeTranscriptView?.(width) };
		return busy && !view.rows ? { ...view, lead: "working", right: view.right ?? "" } : view;
	};
	pi.on("agent_start", () => {
		busy = true;
		requestRender();
	});
	pi.on("agent_settled", () => {
		busy = false;
		requestRender();
	});
	pi.on("ui_prompt_start", (event) => {
		if (event.kind === "custom") dialogOpen = true;
	});
	pi.on("ui_prompt_end", (event) => {
		if (event.kind === "custom") dialogOpen = false;
	});
	pi.on("message_update", (event) => {
		usage = reportedUsage(event.message as Message) ?? usage;
	});
	pi.on("message_end", (event) => {
		usage = reportedUsage(event.message as Message) ?? usage;
	});
	pi.on("session_compact", () => {
		usage = { input: 0 };
		requestRender();
	});
	pi.on("session_start", (_event, ctx) => {
		usage = lastUsage(ctx.sessionManager.getBranch() as Entry[]);
		if (!ctx.hasUI) return;
		ctx.ui.onTerminalInput((data: string) => (globalThis as { __claudeTranscriptKeys?: (data: string) => { consume: true } | undefined }).__claudeTranscriptKeys?.(data));
		ctx.ui.setFooter((tui, theme, footerData) => {
			const paint: Paint = (role, text) => theme.fg(role as never, text);
			requestRender = () => tui.requestRender();
			return {
				render(fullWidth: number) {
					if (dialogOpen) return [];
					if (transcriptOn()) return transcriptRows(fullWidth, paint, transcriptView(fullWidth));
					const width = Math.max(1, fullWidth - GUTTER.length);
					const statuses = footerData.getExtensionStatuses();
					const line = composeFooter(
						{
							statuses: visibleStatuses(statuses, paint),
							ponytail: ponytailBadge(statuses.get(PONYTAIL_STATUS)),
							model: ctx.model?.name ?? ctx.model?.id ?? "no model",
							contextPercent: contextPercent(usage, ctx.model?.contextWindow),
						},
						paint,
						width,
					);
					if (bangTyped()) return footerRows(line, paint("bashMode", BANG_HINT), undefined, []);
					const mode = statuses.get(MODE_STATUS);
					const shells = statuses.get(SHELLS_STATUS);
					const fleet = fleetRegistry();
					const fleetLines = fleet?.fleetLines?.(fullWidth, theme) ?? [];
					const hints = trailingHints(fleetLines.length === 0 ? statuses.get(TASKS_HINT_STATUS) : undefined, escapeHint(busy, fleet?.agentView?.()?.running === true), shells, fleetLines.length);
					const modeRow = mode ? composeModeRow(withShells(mode, shells), width, statuses.get(VOICE_STATUS), hints) : undefined;
					return footerRows(line, modeRow, fleet?.fleetHint?.(theme), fleetLines);
				},
				invalidate() {},
			};
		});
	});
}

if (process.env.CLAUDE_FOOTER_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const plain: Paint = (_role, text) => text;
	const bare = (text: string) => text.replace(ANSI, "");
	const base: FooterFacts = { statuses: [], ponytail: "[PONYTAIL]", model: "Claude Haiku 4.5 (latest)", contextPercent: 22.4 };
	check(bare(composeFooter(base, plain)) === "[PONYTAIL] · Haiku 4.5 · ctx 22%", "line one is Cuong's Claude status line: badge, display name, context");
	check(bare(composeFooter({ ...base, ponytail: undefined, contextPercent: null }, plain)) === "Haiku 4.5", "no badge while ponytail is off; no ctx before the first reply, like Claude");
	check(displayName("Claude Opus 5.5") === "Opus 5.5" && displayName("GLM 5.3 Flash (OpenRouter)") === "GLM 5.3 Flash (OpenRouter)", "Claude's display name drops the vendor and (latest)");
	const coloured = composeFooter({ ...base, statuses: ["deepseek $24.57"] }, plain);
	check(coloured.startsWith("\x1b[38;5;108m[PONYTAIL]\x1b[0m\x1b[38;5;240m · \x1b[0m\x1b[38;5;110mHaiku 4.5\x1b[0m"), "statusline.ps1 colours: badge 108, separator 240, model 110");
	check(coloured.includes("\x1b[38;5;108mctx 22%") && composeFooter({ ...base, contextPercent: 60 }, plain).includes("\x1b[38;5;179mctx 60%") && composeFooter({ ...base, contextPercent: 85 }, plain).includes("\x1b[38;5;167mctx 85%"), "ctx turns 179 at 60% and 167 at 85%");
	check(bare(coloured).endsWith(" · deepseek $24.57"), "pi's balances take the slot of Claude's usage meters");
	check(ponytailBadge("\x1b[32m● 🐴 ponytail: ⚡ FULL\x1b[0m") === "[PONYTAIL]" && ponytailBadge("○ 🐴 ponytail: 🌿 LITE") === "[PONYTAIL:LITE]" && ponytailBadge(undefined) === undefined, "badge from the ponytail status, like the flag file statusline.ps1 reads");
	check(composeFooter(base, plain) === composeFooter(base, plain, 1000), "no overflow = unchanged");
	const crowded = { ...base, statuses: ["deepseek $24.57", "openrouter $20.38"], model: "DeepSeek V4 Flash Vision Exp" };
	const at60 = bare(composeFooter(crowded, plain, 60));
	check(at60.includes("ctx 22%") && !at60.includes("openrouter") && at60.length === 60 && at60.endsWith("…"), "overflow hard-truncates the tail (Claude's Ink wrap=\"truncate\"), which happens to cut the trailing balance off first here");
	const at25 = composeFooter(base, plain, 25);
	check(bare(at25).endsWith("…") && plainWidth(at25) === 25, "overflow truncates character by character with a trailing …, not by dropping whole parts");
	check(!/\x1b\[[0-9;]*$/.test(composeFooter(base, plain, 20)), "no cut escape sequence at line end");
	const at40 = composeFooter({ ...base, statuses: ["x".repeat(60)] }, plain, 40);
	check(bare(at40).endsWith("…") && plainWidth(at40) === 40, "a status too wide to fit is truncated with …, not dropped whole");
	const statuses = new Map([
		["modes", "⏵⏵ accept edits on"],
		["pi-permission-system", "yolo"],
		["ponytail", "● 🐴 ponytail: ⚡ FULL"],
		["mcp", "MCP 1/12"],
		["cheap", ""],
		["api-balance", "deepseek $1.00"],
	]);
	check(visibleStatuses(statuses, plain).join("|") === "deepseek $1.00", "mode row, yolo word, ponytail, MCP count and empty statuses stay out of the balance slot");
	check(composeModeRow("⏵⏵ accept edits on (shift+tab to cycle)", 80) === "⏵⏵ accept edits on (shift+tab to cycle)", "mode row is the mode alone, no shortcuts hint, like Claude 2.1.280");
	const voiceRow = composeModeRow("⏵⏵ accept edits on (shift+tab to cycle)", 80, "\x1b[2mlistening…\x1b[0m");
	check(voiceRow.endsWith("listening…\x1b[0m") && plainWidth(voiceRow) === 80, "voice slot sits on the right at the same width");
	check(composeModeRow("⏵⏵ accept edits on (shift+tab to cycle)", 40, "listening…") === "⏵⏵ accept edits on (shift+tab to cycle)", "too narrow for the voice slot = mode only");
	check(visibleStatuses(new Map([["voice", "listening…"], ["api-balance", "x $1"]]), plain).join("|") === "x $1", "voice status stays out of line one");
	const hintRow = composeModeRow("⏵⏵ bypass permissions on (shift+tab to cycle)", 80, undefined, ["\x1b[38;2;153;153;153m/tasks to see subagents\x1b[0m"]);
	check(bare(hintRow) === "⏵⏵ bypass permissions on (shift+tab to cycle) · /tasks to see subagents", "the tasks-to-see-subagents hint joins the mode with Claude's separator");
	check(hintRow.includes("\x1b[38;2;153;153;153m \xB7 \x1b[0m"), "the separator before the hint is grey 999999, like the rest of that trailing segment in Claude 2.1.280");
	check(composeModeRow("⏵⏵ bypass permissions on (shift+tab to cycle)", 80) === "⏵⏵ bypass permissions on (shift+tab to cycle)", "no tasks-hint status = mode row unchanged");
	const shellRow = withShells("\x1b[38;2;255;102;102m⏵⏵ bypass permissions on\x1b[39m\x1b[38;2;153;153;153m (shift+tab to cycle)\x1b[39m", "1 shell");
	check(bare(shellRow) === "⏵⏵ bypass permissions on · 1 shell" && shellRow.includes("\x1b[38;2;0;204;204m1 shell"), "a running background shell swaps the cycle hint for Claude's cyan 1 shell pill (m6a-measure-bg: · 1 shell in 00cccc)");
	check(withShells("⏵⏵ bypass permissions on (shift+tab to cycle)") === "⏵⏵ bypass permissions on (shift+tab to cycle)", "no shell = mode row unchanged");
	const cycle = "⏵⏵ bypass permissions on (shift+tab to cycle)";
	const interruptRow = composeModeRow(cycle, 132, undefined, trailingHints("/tasks to see subagents", escapeHint(true, false), undefined, 0));
	check(bare(interruptRow) === `${cycle} · /tasks to see subagents · esc to interrupt` && interruptRow.includes("\x1b[38;2;153;153;153mesc to interrupt\x1b[0m"), "while a turn runs the mode row ends in a grey esc to interrupt, after the tasks hint (m4a spinner states: every captured spinner has it, none without)");
	check(escapeHint(true, true) === "esc to stop" && escapeHint(false, true) === "esc to stop" && escapeHint(false, false) === undefined, "while a running agent is viewed Esc stops that agent (m6f-view view-nosel)");
	check(trailingHints(undefined, undefined, undefined, 0).length === 0, "no turn, no shell, no agent list = no trailing hint");
	check(bare(composeModeRow(withShells(cycle, "1 shell"), 132, undefined, trailingHints(undefined, undefined, "1 shell", 0))) === "⏵⏵ bypass permissions on · 1 shell · ↓ to manage", "a running shell adds ↓ to manage after its pill (m6a-ctrlb backgrounded)");
	check(bare(composeModeRow(withShells(cycle, "\x1b[7m1 shell\x1b[27m"), 132, undefined, trailingHints(undefined, undefined, "\x1b[7m1 shell\x1b[27m", 0))).endsWith(" · 1 shell · enter to view tasks"), "with the pill focused the hint turns to enter to view tasks (m6a-details focus)");
	check(bare(composeModeRow(cycle, 132, undefined, trailingHints(undefined, undefined, undefined, 2))) === `${cycle} · ↓ to manage`, "a visible agent list adds ↓ to manage without a shell (agent waiting)");
	check(bare(composeModeRow(withShells(cycle, "1 shell"), 132, undefined, trailingHints(undefined, escapeHint(true, false), "1 shell", 0))) === "⏵⏵ bypass permissions on · 1 shell · esc to interrupt · ↓ to manage", "esc to interrupt comes before ↓ to manage, like Claude's footer list order");
	const hintAndVoiceRow = composeModeRow("mode", 40, "voice", ["hint"]);
	check(bare(hintAndVoiceRow).startsWith("mode \xB7 hint") && bare(hintAndVoiceRow).endsWith("voice") && plainWidth(hintAndVoiceRow) === 40, "the hint sits left of the mode, voice still flush right at the same width");
	check(visibleStatuses(new Map([["tasks-hint", "/tasks to see subagents"], ["api-balance", "x $1"]]), plain).join("|") === "x $1", "tasks-hint stays out of line one, like modes and voice");
	const prompt = { type: "message", message: { role: "user" } };
	const reply = { type: "message", message: { role: "assistant", usage: { input: 3, cacheRead: 41_000 } } };
	const failed = { type: "message", message: { role: "assistant", usage: { input: 0, cacheRead: 0 } } };
	check(lastUsage([prompt]) === undefined && lastUsage([prompt, failed]) === undefined && lastUsage([prompt, reply, failed]) === reply.message.usage, "a submitted prompt alone shows no ctx: Claude 2.1.280 printed \"[PONYTAIL] · Haiku 4.5\" until its first response, then \"ctx 20%\"");
	check(contextPercent({ input: 3, cacheRead: 40_000, cacheWrite: 1_000 }, 200_000) === 21 && contextPercent({ input: 40_500 }, 200_000) === 20 && contextPercent(undefined, 200_000) === null, "Claude's used_percentage: round((input + cache_creation + cache_read) / window * 100), output tokens left out");
	check(contextPercent({ input: 900_000 }, 200_000) === 100, "clamped to 100 like Claude's");
	check(footerRows("L", "M", undefined, []).join("|") === "  L|  M" && footerRows("L", undefined, undefined, []).join("|") === "  L", "no agents: the footer is the status line and the mode row, unchanged");
	const list = ["", "  ● main", "  ◯ general-purpose  Say ok   0s"];
	check(footerRows("L", "M", undefined, list).join("|") === `  L|  M|${list.join("|")}`, "the agents list sits under the mode row, after a blank row, at column 0 (Claude 2.1.280: \"  ● main\" on row 98 under the mode row on 96)");
	check(footerRows("L", "M", "↑/↓ to select · Enter to view", list)[1] === "  ↑/↓ to select · Enter to view", "with the list focused the key hint replaces the mode row, like Claude's footer tasks selection");
	check(fleetRegistry() === undefined, "no pi-subagents registry = no list and no hint, not a throw");
	(globalThis as Record<symbol, unknown>)[Symbol.for("pi-subagents:manager")] = { fleetLines: (width: number) => [`w${width}`], fleetHint: () => "hint" };
	check(fleetRegistry()?.fleetLines?.(132, {})[0] === "w132" && fleetRegistry()?.fleetHint?.({}) === "hint", "the list and the hint come off the pi-subagents cross-package registry");
	delete (globalThis as Record<symbol, unknown>)[Symbol.for("pi-subagents:manager")];
	const bar = transcriptRows(132, plain);
	check(bar.length === 2 && bar[0] === `\x1b[2m${"─".repeat(132)}\x1b[22m`, "ctrl+o: a dim rule edge to edge where the prompt box was, after the one blank row the transcript already ends with (an overflowing view in m4d-bash-rows: Claude's done line, one blank, the rule)");
	check(bar[1] === `  Showing detailed transcript · ctrl+o to toggle · ↑/↓ to scroll · v to open in notepad · ? for shortcuts${" ".repeat(19)}verbose `, "the hint row is Claude 2.1.283's, with verbose flush right one column in (measured m5a-measure-ctrlo)");
	check(transcriptRows(90, plain)[1].startsWith("  Showing detailed transcript · ctrl+o to toggle · ? for shortcuts ") && visibleWidth(transcriptRows(90, plain)[1]) === 90, "too narrow for the scroll keys: Claude's mN keeps only ? for shortcuts");
	const rowsAt = (width: number, view?: TranscriptView) => transcriptRows(width, plain, view).slice(1).map((row) => bare(row).trimEnd());
	check(rowsAt(70).join("|") === "  Showing detailed transcript · ctrl+o to toggle · ? for shor…verbose", "70 columns: the hint shrinks in proportion to the badge and keeps one row (measured m15a, Claude 2.1.332)");
	check(rowsAt(69).join("|") === "  Showing detailed transcript · ctrl+o to toggle · ? for shor…verbose|", "69 columns: the badge loses its trailing space's column, so the space wraps onto a blank second row");
	check(rowsAt(60).join("|") === "  Showing detailed transcript · ctrl+o to toggle · ?…verbose|" && rowsAt(50).join("|") === "  Showing detailed transcript · ctrl+o to …verbose|", "narrower: the badge keeps its 7 letters and the hint gives up the rest");
	check(rowsAt(60, { right: "7 of 7 ", tail: "n/N to navigate" }).join("|") === "  Showing detailed transcript · ctrl+o to toggle · n/…7 of 7|", "a kept search: n/N to navigate on the left, the count flush right, same wrapping");
	const opening = "opening C:\\Users\\cuong\\AppData\\Local\\Temp\\claude\\cc-transcript-accca0e89b529623.txt ";
	const status = rowsAt(132, { right: opening, plainRight: true });
	check(status.length === 2 && status[0].startsWith("  Showing detailed transcript · ctrl+o to toggle · ? for …opening C:\\Users") && status[1] === `${" ".repeat(58)}29623.txt`, "a long status wraps inside its own column under the clipped hint (measured: v, Claude 2.1.332)");
	check(rowsAt(132, { lead: "working", right: "" }).join("|") === "  working · Showing detailed transcript · ctrl+o to toggle · ↑/↓ to scroll · v to open in notepad · ? for shortcuts", "a running turn puts working first and leaves the right side empty (measured m15a-working, Claude 2.1.332)");
	check(transcriptRows(40, plain, { rows: ["card"] }).join("|") === `[2m${"─".repeat(40)}[22m|card`, "a search bar or a help card replaces the hint row under the rule");
	console.log("\nAll claude-footer checks passed.");
}
