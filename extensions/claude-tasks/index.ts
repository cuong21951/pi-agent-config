import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { matchesKey, truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { dynamic } from "../claude-tools/rows.ts";
import { detailRows as shellRows } from "../intent-tools/details.ts";
import { registry as shellRegistry, type Shell, viewOf } from "../intent-tools/shells.ts";

const RULE = "99ccff";
const TITLE = "00cccc";
const GREY = "999999";
const DONE = "3399ff";
const SELECTED = "99ccff";
const MODAL_EVENT = "claude-modes:modal";
const RECENT = 5;
const COMPACT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1, minimumFractionDigits: 1 });

export type Paint = { bold(text: string): string; hex(color: string, text: string): string; italic(text: string): string };

export type Task = {
	id: string;
	type: string;
	label: string;
	status: "running" | "completed" | "failed" | "stopped";
	model: string;
	elapsedMs: number;
	tokens: number;
	tools: number;
	prompt: string;
	activities: string[];
	error?: string;
};

type Registry = {
	taskRecords?: () => Record[];
	viewAgent?: (id: string) => boolean;
	stopAgent?: (id: string) => boolean;
};

type Message = { role: string; content?: unknown; usage?: { input: number; output: number; cacheRead: number; cacheWrite: number } };
type Record = {
	id: string;
	type: string;
	alias?: string;
	description: string;
	status: string;
	toolUses: number;
	startedAt: number;
	completedAt?: number;
	error?: string;
	lifetimeUsage: { output: number };
	session?: { messages: Message[]; model?: { name?: string; id?: string }; sessionManager?: { getCwd?: () => string } };
};

function registry(): Registry | undefined {
	return (globalThis as { [key: symbol]: Registry | undefined })[Symbol.for("pi-subagents:manager")];
}

export function shortModel(name: string): string {
	return name.replace(/^Claude\s+/, "").replace(/\s*\(latest\)$/, "");
}

export function formatElapsed(ms: number): string {
	if (ms < 60000) return `${Math.floor(ms / 1000)}s`;
	const total = Math.round(ms / 1000);
	const [hours, minutes, seconds] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
	return hours > 0 ? `${hours}h ${minutes}m ${seconds}s` : `${minutes}m ${seconds}s`;
}

export function formatTokens(count: number): string {
	return count >= 1000 ? COMPACT.format(count).toLowerCase() : String(count);
}

function underCwd(value: string, cwd: string): string {
	const root = cwd.replace(/[\\/]+$/, "");
	const head = value.slice(0, root.length + 1).replace(/\\/g, "/").toLowerCase();
	return root !== "" && head === `${root.replace(/\\/g, "/").toLowerCase()}/` ? value.slice(root.length + 1) : value;
}

export function activity(name: string, args: { [key: string]: unknown }, cwd = ""): string {
	const arg = (key: string) => (typeof args[key] === "string" ? (key === "path" ? underCwd(args[key] as string, cwd) : (args[key] as string)) : "");
	const title: { [key: string]: [string, string] } = {
		read: ["Read", "path"], bash: ["Bash", "command"], edit: ["Update", "path"], write: ["Write", "path"],
		grep: ["Search", "pattern"], find: ["Search", "pattern"], ls: ["List", "path"], Agent: ["Agent", "description"],
	};
	if (name === "grep" || name === "find") return `Search(pattern: "${arg("pattern")}"${arg("path") ? `, path: "${arg("path")}"` : ""})`;
	const [shown, key] = title[name] ?? [name, ""];
	const value = key ? arg(key).replace(/\s+/g, " ").trim() : "";
	return value ? `${shown}(${value})` : shown;
}

function statusOf(status: string): Task["status"] {
	if (status === "running" || status === "queued") return "running";
	if (status === "completed" || status === "steered") return "completed";
	if (status === "error") return "failed";
	return "stopped";
}

function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	return Array.isArray(content) ? content.filter((c) => c?.type === "text").map((c) => c.text).join("\n") : "";
}

export function taskOf(record: Record, now: number): Task {
	const messages = record.session?.messages ?? [];
	const last = messages.findLast((m) => m.role === "assistant" && m.usage);
	const context = last?.usage ? last.usage.input + last.usage.cacheRead + last.usage.cacheWrite : 0;
	const calls = messages.flatMap((m) => (m.role === "assistant" && Array.isArray(m.content) ? m.content.filter((c) => c?.type === "toolCall") : []));
	const status = statusOf(record.status);
	return {
		id: record.id,
		type: record.alias ?? record.type,
		label: record.description,
		status,
		model: shortModel(record.session?.model?.name ?? record.session?.model?.id ?? ""),
		elapsedMs: Math.max(0, (status === "running" ? now : (record.completedAt ?? now)) - record.startedAt),
		tokens: context + record.lifetimeUsage.output,
		tools: record.toolUses,
		prompt: textOf(messages.find((m) => m.role === "user")?.content).replace(/^(?:<system-reminder>\n[\s\S]*?\n<\/system-reminder>\n)+/, "").trim(),
		activities: calls.slice(-RECENT).map((c) => activity(c.name, c.arguments ?? {}, record.session?.sessionManager?.getCwd?.() ?? process.cwd())),
		...(record.error ? { error: record.error } : {}),
	};
}

export function viewingRows(command: string): string[] {
	return [`\x1b[48;2;55;55;55m\x1b[38;2;153;153;153m❯ \x1b[38;2;255;255;255m${command} \x1b[39m\x1b[49m`, "\x1b[38;2;153;153;153m  ⎿ \u00a0\x1b[39mViewing agent"];
}

const hint = (p: Paint, parts: string[]) => `  ${p.italic(p.hex(GREY, parts.join(" · ")))}`;
const rule = (p: Paint, width: number, glyph = "▔") => p.hex(RULE, glyph.repeat(width));
const LABEL_CAP = 50;
const EARLIER_LABEL = "Earlier in this session (0)";

export type Item = { kind: "shell" | "agent" | "history"; id: string; label: string; status: Task["status"]; model: string };

const clip = (text: string) => {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > LABEL_CAP ? `${flat.slice(0, LABEL_CAP - 1)}…` : flat;
};

export function listHint(selected: Item | undefined): string[] {
	const running = selected?.status === "running";
	return ["↑/↓ to navigate", ...(running ? ["x to stop"] : []), ...(running && selected?.kind === "agent" ? ["f to foreground"] : []), ...(selected && selected.kind !== "history" ? ["Enter to view"] : []), "Esc to close"];
}

function subtitle(items: Item[]): string {
	const shells = items.filter((i) => i.kind === "shell").length;
	const agents = items.filter((i) => i.kind === "agent" && i.status === "running").length;
	if (agents === 0) return shells > 0 ? `${shells} ${shells === 1 ? "shell" : "shells"}` : "";
	return shells === 0 ? `${agents} background ${agents === 1 ? "agent" : "agents"}` : `${shells + agents} background tasks`;
}

function itemRow(item: Item, selected: boolean, labelWidth: number, p: Paint): string {
	const bullet = item.status === "running" ? p.hex(GREY, "●") : item.status === "completed" ? p.hex(DONE, "✔") : p.hex("ff6b80", "✘");
	const word = item.status === "running" ? "running" : item.status === "completed" ? "done" : item.status;
	const label = clip(item.label).padEnd(labelWidth);
	return `  ${selected ? p.hex(SELECTED, "❯") : " "} ${bullet} ${selected ? p.hex(SELECTED, label) : label}   ${p.hex(GREY, `${word}${item.model ? ` · ${item.model}` : ""}`)}`;
}

export function listRows(items: Item[], selected: number, width: number, p: Paint, glyph = "▔"): string[] {
	const tasks = items.filter((i) => i.kind !== "history");
	const head = [rule(p, width, glyph), `  ${p.bold(p.hex(RULE, "Background"))}`, ...(subtitle(items) ? [`  ${p.hex(GREY, subtitle(items))}`] : [])];
	if (tasks.length === 0) return [...head, "", `  ${p.hex(GREY, "No tasks currently running")}`, "", `  ${p.hex(SELECTED, `❯ ${EARLIER_LABEL}`)}`, "", hint(p, ["Esc to close"])].map((line) => truncateToWidth(line, width));
	const labelWidth = Math.max(...tasks.map((i) => clip(i.label).length));
	const groups = [
		["Shells", tasks.filter((i) => i.kind === "shell")],
		["Background agents", tasks.filter((i) => i.kind === "agent" && i.status === "running")],
		["Completed", tasks.filter((i) => i.kind === "agent" && i.status !== "running")],
	].filter(([, members]) => members.length > 0) as Array<[string, Item[]]>;
	const section = ([title, members]: [string, Item[]]) => [
		...(title !== "Shells" || groups.length > 1 ? [`    ${p.bold(title)}`] : []),
		...members.map((i) => itemRow(i, items.indexOf(i) === selected, labelWidth, p)),
	];
	const earlier = items.find((i) => i.kind === "history");
	const earlierRow = earlier ? [`  ${items.indexOf(earlier) === selected ? p.hex(SELECTED, "❯") : " "}   ${items.indexOf(earlier) === selected ? p.hex(SELECTED, earlier.label) : earlier.label}`, ""] : [];
	return [...head, "", ...groups.flatMap((g, i) => (i > 0 ? ["", ...section(g)] : section(g))), "", ...earlierRow, hint(p, listHint(items[selected]))].map((line) => truncateToWidth(line, width));
}

const CARD_INDENT = "  ";
const PROMPT_LIMIT = 300;
const STATE_COLORS: { [status: string]: string } = { completed: DONE, failed: "ff6b80", stopped: "ffcc00" };

export function detailRows(task: Task, width: number, p: Paint, runningCount = 1): string[] {
	const running = task.status === "running";
	const facts = [task.type, formatElapsed(task.elapsedMs), ...(task.tokens > 0 ? [`${formatTokens(task.tokens)} tokens`] : []), ...(task.tools > 0 ? [`${task.tools} ${task.tools === 1 ? "tool" : "tools"}`] : []), ...(task.model ? [task.model] : [])].join(" · ");
	const state = running ? "" : p.hex(STATE_COLORS[task.status], `${task.status === "completed" ? "✔" : "✘"} ${task.status === "completed" ? "Completed" : task.status === "failed" ? "Failed" : "Stopped"}`);
	const subtitle = state ? `${state}${p.hex(GREY, ` · ${facts}`)}` : p.hex(GREY, facts);
	const progress = running && task.activities.length > 0
		? ["", p.bold("Progress"), ...task.activities.map((a, i) => (i === task.activities.length - 1 ? `› ${a}` : p.hex(GREY, `  ${a}`)))]
		: [];
	const prompt = wrapTextWithAnsi(task.prompt.length > PROMPT_LIMIT ? `${task.prompt.slice(0, PROMPT_LIMIT - 3)}…` : task.prompt, Math.max(1, width - CARD_INDENT.length));
	const error = task.status === "failed" && task.error ? ["", p.bold(p.hex("ff6b80", "Error")), p.hex("ff6b80", task.error)] : [];
	const keys = ["← to go back", ...(running ? ["x to stop"] : []), "f to foreground", ...(running && runningCount > 1 ? ["ctrl+x ctrl+k to stop all agents"] : []), "Enter/Space to close", "Esc to close"];
	return [
		rule(p, width),
		p.bold(p.hex(RULE, task.label)),
		subtitle,
		...progress,
		"",
		p.bold("Prompt"),
		...prompt,
		...error,
		"",
		p.italic(p.hex(GREY, keys.join(" · "))),
	].map((line, i) => (i === 0 || line === "" ? line : truncateToWidth(`${CARD_INDENT}${line}`, width)));
}

const ansiPaint = (bold: (text: string) => string): Paint => ({
	bold,
	hex: (color, text) => `\x1b[38;2;${parseInt(color.slice(0, 2), 16)};${parseInt(color.slice(2, 4), 16)};${parseInt(color.slice(4, 6), 16)}m${text}\x1b[39m`,
	italic: (text) => `\x1b[3m${text}\x1b[23m`,
});

const EARLIER: Item = { kind: "history", id: "earlier", label: EARLIER_LABEL, status: "completed", model: "" };

function shellItems(): Shell[] {
	return [...shellRegistry.shells.values()].filter((s) => s.status === "running").reverse();
}

export async function openBackground(pi: ExtensionAPI, ctx: ExtensionContext, glyph: string, overlay = false): Promise<void> {
	const agents = registry();
	if (!ctx.hasUI) return;
	const tasks = () => (agents?.taskRecords?.() ?? []).map((r) => taskOf(r, Date.now()));
	const orderedTasks = () => {
		const all = tasks();
		return [...all.filter((t) => t.status === "running"), ...all.filter((t) => t.status !== "running")];
	};
	const items = (): Item[] => [
		...shellItems().map((s): Item => ({ kind: "shell", id: s.id, label: s.command, status: "running", model: "" })),
		...orderedTasks().map((t): Item => ({ kind: "agent", id: t.id, label: t.label, status: t.status, model: t.model })),
		EARLIER,
	];
	const first = items();
	let selected = 0;
	let detail: string | undefined = first.length === 2 ? first[0].id : undefined;
	const openedOnDetail = detail !== undefined;
	let chord = 0;
	let ghost = false;
	const state = (globalThis as { [key: symbol]: { modal?: boolean } | undefined })[Symbol.for("pi-shells:pill")];
	if (state) state.modal = true;
	pi.events.emit(MODAL_EVENT, true);
	await ctx.ui.custom<void>((tui, theme, _keybindings, done) => {
		const timer = setInterval(() => tui.requestRender(), 1000);
		const paint = ansiPaint((text) => theme.bold(text));
		const close = () => {
			clearInterval(timer);
			done(undefined);
		};
		const detailShell = () => shellRegistry.shells.get(detail ?? "");
		const current = () => orderedTasks().find((t) => t.id === detail);
		const stopAll = () => {
			for (const t of orderedTasks()) if (t.status === "running") agents?.stopAgent?.(t.id);
		};
		const stopShell = (shell: Shell) => {
			shell.stoppedByUser = true;
			shell.stop();
		};
		const foreground = (task: Task | undefined) => {
			if (!task) return;
			close();
			pi.appendEntry("claude-tasks-viewing", {});
			agents?.viewAgent?.(task.id);
		};
		const stopItem = (item: Item | undefined) => {
			if (item?.status !== "running") return;
			const shell = shellRegistry.shells.get(item.id);
			if (shell) {
				stopShell(shell);
				ghost = true;
			} else agents?.stopAgent?.(item.id);
		};
		return {
			render: (width: number) => {
				const shell = detailShell();
				const task = current();
				if (detail !== undefined && !shell && !task && openedOnDetail) close();
				if (shell) return shellRows(viewOf(shell), width, Date.now(), paint);
				if (task) return detailRows(task, width, paint, orderedTasks().filter((t) => t.status === "running").length);
				detail = undefined;
				const list = items();
				selected = Math.min(selected, list.length - 1);
				return listRows(list, selected, width, paint, glyph);
			},
			invalidate() {},
			handleInput(input: string) {
				if (matchesKey(input, "ctrl+x")) {
					chord = Date.now();
					return;
				}
				if (matchesKey(input, "ctrl+k") && Date.now() - chord < 1500) {
					stopAll();
					tui.requestRender();
					return;
				}
				const list = items();
				const shell = detailShell();
				const task = current();
				if (shell || task) {
					if (matchesKey(input, "left")) {
						if (openedOnDetail) close();
						else detail = undefined;
					} else if (matchesKey(input, "escape") || matchesKey(input, "enter") || input === " ") close();
					else if (input === "x" && shell) {
						stopShell(shell);
						detail = undefined;
						ghost = true;
					} else if (input === "x" && task?.status === "running") agents?.stopAgent?.(task.id);
					else if (input === "f" && task) foreground(task);
					tui.requestRender();
					return;
				}
				if (matchesKey(input, "escape")) close();
				else if (matchesKey(input, "up")) selected = Math.max(0, selected - 1);
				else if (matchesKey(input, "down")) selected = Math.min(list.length - 1, selected + 1);
				else if (matchesKey(input, "enter") && list[selected]?.kind !== "history") detail = list[selected]?.id;
				else if (input === "f" && list[selected]?.kind === "agent") foreground(orderedTasks().find((t) => t.id === list[selected].id));
				else if (input === "x" && ghost) ghost = false;
				else if (input === "x") stopItem(list[selected]);
				tui.requestRender();
			},
		};
	}, overlay ? { overlay: true, overlayOptions: { anchor: "bottom-left", width: "100%", margin: 0 } } : undefined);
	if (state) state.modal = false;
	pi.events.emit(MODAL_EVENT, false);
}

export default function (pi: ExtensionAPI) {
	pi.registerEntryRenderer("claude-tasks-viewing", () => dynamic(() => viewingRows("/tasks")));
	(globalThis as { [key: symbol]: unknown })[Symbol.for("pi-tasks:dialog")] = (ctx: ExtensionContext, glyph: string) => openBackground(pi, ctx, glyph, true);
	pi.registerCommand("tasks", {
		description: "List and manage background tasks",
		handler: async (_args, ctx) => openBackground(pi, ctx, "▔"),
	});
}

if (process.env.CLAUDE_TASKS_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const plain: Paint = { bold: (t) => t, hex: (_c, t) => t, italic: (t) => t };
	const tagged: Paint = { bold: (t) => `<b>${t}</b>`, hex: (c, t) => `<${c}>${t}</${c}>`, italic: (t) => `<i>${t}</i>` };
	const base: Task = { id: "a", type: "general-purpose", label: "Plan review", status: "running", model: "Haiku 4.5", elapsedMs: 6000, tokens: 1000, tools: 2, prompt: "Spawn a helper agent that runs sleep 30, then report.", activities: ["Agent(Helper sleep)", 'Bash(python -c "import time; time.sleep(35)")'] };
	const shell = (id: string, label: string): Item => ({ kind: "shell", id, label, status: "running", model: "" });
	const agent = (id: string, label: string, status: Task["status"] = "running"): Item => ({ kind: "agent", id, label, status, model: "Haiku 4.5" });
	const earlier: Item = { kind: "history", id: "earlier", label: "Earlier in this session (0)", status: "completed", model: "" };
	const long = `python -c "import time; [print('line', i, flush=True) for i in range(15)]; time.sleep(300)"`;
	const shells = [shell("e", 'python -c "import time; time.sleep(301)"'), shell("a", long), earlier];
	check(listRows(shells, 0, 132, plain, "─").join("\n") === ["─".repeat(132), "  Background", "  2 shells", "", `  ❯ ● python -c "import time; time.sleep(301)"             running`, `    ● python -c "import time; [print('line', i, flush=T…   running`, "", "      Earlier in this session (0)", "", "  ↑/↓ to navigate · x to stop · Enter to view · Esc to close"].join("\n"), "two shells draw Claude 2.1.332's Background list: no Shells heading, labels cut at 50 with …, status column three spaces after the longest label, the Earlier row last (m15-shells-list list)");
	check(listRows(shells, 2, 132, plain).at(-1) === "  ↑/↓ to navigate · Esc to close" && listRows(shells, 2, 132, plain).at(-3) === "  ❯   Earlier in this session (0)" && listRows([shells[0], earlier], 0, 132, plain)[2] === "  1 shell", "the Earlier row selects with no x and no Enter hint; one shell reads 1 shell (m15-shells-list bottom)");
	const mixed = [shell("a", "python -c x"), agent("g", "Sleep briefly"), earlier];
	check(listRows(mixed, 1, 132, plain).slice(1).join("\n") === ["  Background", "  2 background tasks", "", "    Shells", "    ● python -c x     running", "", "    Background agents", "  ❯ ● Sleep briefly   running · Haiku 4.5", "", "      Earlier in this session (0)", "", "  ↑/↓ to navigate · x to stop · f to foreground · Enter to view · Esc to close"].join("\n"), "shells and agents list under Shells and Background agents, the count reads N background tasks, the agent row adds f to foreground (m15-shells-mixed)");
	const finished = [agent("l", "Long sleeper"), agent("q", "Quick check", "completed"), earlier];
	check(listRows(finished, 1, 132, plain).slice(1).join("\n") === ["  Background", "  1 background agent", "", "    Background agents", "    ● Long sleeper   running · Haiku 4.5", "", "    Completed", "  ❯ ✔ Quick check    done · Haiku 4.5", "", "      Earlier in this session (0)", "", "  ↑/↓ to navigate · Enter to view · Esc to close"].join("\n"), "agents list under Background agents and Completed with no Local agents or counts in the headings, a finished agent offers only Enter (m15 agents probe, /tasks)");
	const tags = listRows(mixed, 1, 200, tagged);
	check(tags[0].startsWith("<99ccff>▔") && tags[1] === "  <b><99ccff>Background</99ccff></b>" && tags[2] === "  <999999>2 background tasks</999999>" && tags[4] === "    <b>Shells</b>" && tags[8].startsWith("  <99ccff>❯</99ccff> <999999>●</999999> <99ccff>Sleep briefly"), "blue rule, bold blue title, grey subtitle, bold group headings, the selected row's marker and label 99ccff");
	check(listRows([earlier], 0, 132, plain).slice(1).join("\n") === ["  Background", "", "  No tasks currently running", "", "  ❯ Earlier in this session (0)", "", "  Esc to close"].join("\n"), "an empty dialog says No tasks currently running above the selected Earlier row and an Esc-only hint (m15-shells-list emptied2)");
	check(detailRows(base, 132, plain, 3).join("\n") === ["▔".repeat(132), "  Plan review", "  general-purpose · 6s · 1.0k tokens · 2 tools · Haiku 4.5", "", "  Progress", "    Agent(Helper sleep)", '  › Bash(python -c "import time; time.sleep(35)")', "", "  Prompt", "  Spawn a helper agent that runs sleep 30, then report.", "", "  ← to go back · x to stop · f to foreground · ctrl+x ctrl+k to stop all agents · Enter/Space to close · Esc to close"].join("\n"), "a running agent's detail draws Claude 2.1.332's Progress/Prompt card: bold 99ccff title, type first in the facts, two-column indent, x/f/stop-all then Enter/Space and Esc hints (m6f-view tasks)");
	check(detailRows({ ...base, status: "completed" }, 132, plain).slice(1, 4).join("\n") === ["  Plan review", "  ✔ Completed · general-purpose · 6s · 1.0k tokens · 2 tools · Haiku 4.5", ""].join("\n") && detailRows({ ...base, status: "completed" }, 132, plain).at(-1) === "  ← to go back · f to foreground · Enter/Space to close · Esc to close", "a finished agent's card leads with its state and drops Progress and the stop key (m6f-view tasks, measured on a completed agent)");
	check(activity("read", { path: "TASK.md" }) === "Read(TASK.md)" && activity("bash", { command: "sleep 6" }) === "Bash(sleep 6)" && activity("Agent", { description: "Helper sleep" }) === "Agent(Helper sleep)" && activity("grep", { pattern: "export", path: "src" }) === 'Search(pattern: "export", path: "src")', "activities read like Claude's Progress rows");
	check(activity("read", { path: "C:\\W\\work\\notes.txt" }, "C:\\W\\work") === "Read(notes.txt)" && activity("grep", { pattern: "export", path: "C:/W/work/src" }, "C:\\W\\work") === 'Search(pattern: "export", path: "src")' && activity("read", { path: "D:\\x.txt" }, "C:\\W") === "Read(D:\\x.txt)", "a path under the agent's cwd reads relative, as Claude's Progress rows do (m6f-view suite run, the model passed absolute paths)");
	check(shortModel("Claude Haiku 4.5 (latest)") === "Haiku 4.5" && formatTokens(1000) === "1.0k" && formatElapsed(53000) === "53s", "model, tokens and elapsed use Claude's short forms");
}
