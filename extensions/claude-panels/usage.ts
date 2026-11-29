import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { generateDiffString } from "@earendil-works/pi-coding-agent";
import type { Component, KeybindingsManager, TUI, Theme } from "@earendil-works/pi-tui";
import { matchesKey } from "@earendil-works/pi-tui";
import { hex } from "./colors.ts";
import { labelRow } from "./status.ts";
import { PANEL_INDENT, TAB_BAR_TABS, openPanel, paneRows, panelHintRow, tabBarRow } from "./tabs.ts";

const SESSION_LABEL_WIDTH = 24;
const INDENT = PANEL_INDENT;

export interface UsageLike {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: { total: number };
}

export interface UsageTotals {
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	costUsd: number;
}

export function emptyUsageTotals(): UsageTotals {
	return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 };
}

export function addUsage(totals: UsageTotals, usage: UsageLike): UsageTotals {
	return {
		inputTokens: totals.inputTokens + usage.input,
		outputTokens: totals.outputTokens + usage.output,
		cacheReadTokens: totals.cacheReadTokens + usage.cacheRead,
		cacheWriteTokens: totals.cacheWriteTokens + usage.cacheWrite,
		costUsd: totals.costUsd + usage.cost.total,
	};
}

export interface ModelBreakdownEntry {
	key: string;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
}

export function canonicalModel(model: string): string {
	return model.replace(/-\d{8}$/, "");
}

export interface UsageEntryLike {
	type: string;
	message?: { role: string; provider?: string; responseModel?: string; model?: string; usage?: UsageLike };
	usage?: UsageLike;
}

export function usageCostBreakdown(entries: UsageEntryLike[]): ModelBreakdownEntry[] {
	const totals = new Map<string, Omit<ModelBreakdownEntry, "key">>();
	const record = (key: string | undefined, usage: UsageLike | undefined) => {
		if (!key || !usage) return;
		const current = totals.get(key) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
		current.input += usage.input;
		current.output += usage.output;
		current.cacheRead += usage.cacheRead;
		current.cacheWrite += usage.cacheWrite;
		current.cost += usage.cost.total;
		totals.set(key, current);
	};
	for (const entry of entries) {
		if (entry.type === "message" && entry.message?.role === "assistant") {
			record(canonicalModel(entry.message.responseModel ?? entry.message.model ?? ""), entry.message.usage);
		} else if (entry.type === "message" && entry.message?.role === "toolResult" && entry.message.usage) {
			record("Tools/summaries", entry.message.usage);
		} else if ((entry.type === "branch_summary" || entry.type === "compaction") && entry.usage) {
			record("Tools/summaries", entry.usage);
		}
	}
	return [...totals.entries()]
		.map(([key, totalsForKey]) => ({ key, ...totalsForKey }))
		.filter((row) => row.cost > 0 || row.input + row.output + row.cacheRead + row.cacheWrite > 0)
		.sort((a, b) => b.cost - a.cost);
}

export function diffLineCounts(diffText: string): { added: number; removed: number } {
	let added = 0;
	let removed = 0;
	for (const line of diffText.split("\n")) {
		if (line.startsWith("+++") || line.startsWith("---")) continue;
		if (line.startsWith("+")) added++;
		else if (line.startsWith("-")) removed++;
	}
	return { added, removed };
}

export function editLineCounts(oldContent: string, newContent: string): { added: number; removed: number } {
	return diffLineCounts(generateDiffString(oldContent, newContent).diff);
}

export function writeLineCounts(content: string): { added: number; removed: number } {
	return { added: content === "" ? 0 : content.split("\n").length, removed: 0 };
}

export interface UsageTracker {
	recordAgentStart(nowMs: number): void;
	recordAgentEnd(nowMs: number): void;
	recordCodeChange(added: number, removed: number): void;
	snapshot(sessionStartMs: number, nowMs: number): { wallMs: number; apiMs: number; linesAdded: number; linesRemoved: number };
}

export function createUsageTracker(): UsageTracker {
	let apiMs = 0;
	let pendingStartMs: number | undefined;
	let linesAdded = 0;
	let linesRemoved = 0;
	return {
		recordAgentStart(nowMs) {
			pendingStartMs = nowMs;
		},
		recordAgentEnd(nowMs) {
			if (pendingStartMs === undefined) return;
			apiMs += Math.max(0, nowMs - pendingStartMs);
			pendingStartMs = undefined;
		},
		recordCodeChange(added, removed) {
			linesAdded += added;
			linesRemoved += removed;
		},
		snapshot(sessionStartMs, nowMs) {
			return { wallMs: Math.max(0, nowMs - sessionStartMs), apiMs, linesAdded, linesRemoved };
		},
	};
}

export function fmtDuration(ms: number): string {
	const totalSeconds = Math.round(ms / 1000);
	if (totalSeconds < 60) return `${totalSeconds}s`;
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor(totalSeconds / 60) % 60;
	const seconds = totalSeconds % 60;
	return hours > 0 ? `${hours}h ${minutes}m ${seconds}s` : `${minutes}m ${seconds}s`;
}

export function fmtCost(usd: number): string {
	return `$${usd > 0.5 ? (Math.round(usd * 100) / 100).toFixed(2) : usd.toFixed(4)}`;
}

export function fmtTokens(tokens: number): string {
	return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1, minimumFractionDigits: tokens >= 1000 ? 1 : 0 }).format(tokens).toLowerCase();
}

export function usageText(usage: { input: number; output: number; cacheRead: number; cacheWrite: number }): string {
	return `${fmtTokens(usage.input)} input, ${fmtTokens(usage.output)} output, ${fmtTokens(usage.cacheRead)} cache read, ${fmtTokens(usage.cacheWrite)} cache write`;
}

export function sessionBlockRows(
	data: { costUsd: number; apiMs: number; wallMs: number; linesAdded: number; linesRemoved: number; totals: UsageTotals },
	breakdown: ModelBreakdownEntry[],
	bold: (text: string) => string,
): string[] {
	const labelWidth = Math.max(SESSION_LABEL_WIDTH, ...breakdown.map((entry) => entry.key.length + 3));
	const field = (label: string, value: string) => labelRow(label, value, labelWidth, bold);
	return [
		bold("Session"),
		field("Estimated cost", fmtCost(data.costUsd)),
		field("Total duration (API)", fmtDuration(data.apiMs)),
		field("Total duration (wall)", fmtDuration(data.wallMs)),
		field("Total code changes", `${data.linesAdded} lines added, ${data.linesRemoved} lines removed`),
		...(breakdown.length === 0
			? [field("Usage", usageText({ input: data.totals.inputTokens, output: data.totals.outputTokens, cacheRead: data.totals.cacheReadTokens, cacheWrite: data.totals.cacheWriteTokens }))]
			: [bold("Usage by model:"), ...breakdown.map((entry) => field(entry.key, `${usageText(entry)} (${fmtCost(entry.cost)})`))]),
	];
}

export interface ProviderBalance {
	provider: string;
	text: string;
}

export function balanceRows(balances: ProviderBalance[], paint: (color: string, text: string) => string, bold: (text: string) => string): string[] {
	if (balances.length === 0) return [bold("Provider balances"), "", paint("999999", "no provider balance sources configured")];
	return [bold("Provider balances"), "", ...balances.map((balance) => paint("999999", balance.text))];
}

export interface UsagePanelData {
	session: { costUsd: number; apiMs: number; wallMs: number; linesAdded: number; linesRemoved: number; totals: UsageTotals };
	balances: ProviderBalance[];
	modelBreakdown: ModelBreakdownEntry[];
}

export function usagePanelRows(data: UsagePanelData, width: number, paint: (color: string, text: string) => string, bold: (text: string) => string): string[] {
	return [
		paint("99ccff", "▔".repeat(width)),
		`${INDENT}${tabBarRow(TAB_BAR_TABS, "Usage", paint, bold)}`,
		"",
		...sessionBlockRows(data.session, data.modelBreakdown, bold).map((row) => `${INDENT}${row}`),
		"",
		...balanceRows(data.balances, paint, bold).map((row) => `${INDENT}${row}`),
		"",
		panelHintRow(),
	];
}

function usageComponent(data: UsagePanelData, theme: Theme, keybindings: KeybindingsManager, done: (result: void) => void, tui: TUI): Component {
	const paint = (color: string, text: string) => hex(color, text);
	const bold = (text: string) => theme.bold(text);
	return {
		render(width: number): string[] {
			return paneRows(usagePanelRows(data, width, paint, bold), tui.terminal.rows - 2);
		},
		invalidate(): void {},
		handleInput(input: string): void {
			if (keybindings.matches(input, "tui.select.cancel") || matchesKey(input, "escape")) done(undefined);
		},
	};
}

async function fetchProviderBalances(getApiKey: (provider: string) => Promise<string | undefined>): Promise<ProviderBalance[]> {
	const fetchers: Record<string, (key: string) => Promise<ProviderBalance>> = {
		deepseek: async (key) => {
			const res = await fetch("https://api.deepseek.com/user/balance", { headers: { Authorization: `Bearer ${key}` } });
			const info = (await res.json()).balance_infos?.[0];
			return { provider: "deepseek", text: `deepseek $${Number(info?.total_balance ?? 0).toFixed(2)}` };
		},
		openrouter: async (key) => {
			const res = await fetch("https://openrouter.ai/api/v1/credits", { headers: { Authorization: `Bearer ${key}` } });
			const info = (await res.json()).data;
			return { provider: "openrouter", text: `openrouter $${(Number(info.total_credits) - Number(info.total_usage)).toFixed(2)}` };
		},
	};
	const balances: ProviderBalance[] = [];
	for (const [provider, fetchBalance] of Object.entries(fetchers)) {
		const key = await getApiKey(provider);
		if (!key) continue;
		try {
			balances.push(await fetchBalance(key));
		} catch {
			balances.push({ provider, text: `${provider} ?` });
		}
	}
	return balances;
}

export function registerUsagePanel(pi: ExtensionAPI, tracker: UsageTracker, getSessionStartMs: () => number): void {
	const handler = async (_args: string, ctx: ExtensionCommandContext) => {
		if (!ctx.hasUI) return;
		const entries = ctx.sessionManager.getEntries() as unknown as UsageEntryLike[];
		const totals = entries.reduce((acc, entry) => {
			const usage = entry.type === "message" && entry.message?.role === "assistant" ? entry.message.usage : entry.type === "message" && entry.message?.role === "toolResult" ? entry.message.usage : (entry.type === "branch_summary" || entry.type === "compaction") ? entry.usage : undefined;
			return usage ? addUsage(acc, usage) : acc;
		}, emptyUsageTotals());
		const { apiMs, wallMs, linesAdded, linesRemoved } = tracker.snapshot(getSessionStartMs(), Date.now());
		const balances = await fetchProviderBalances((provider) => ctx.modelRegistry.getApiKeyForProvider(provider));
		const data: UsagePanelData = {
			session: { costUsd: totals.costUsd, apiMs, wallMs, linesAdded, linesRemoved, totals },
			balances,
			modelBreakdown: usageCostBreakdown(entries),
		};
		await openPanel(pi, ctx, (tui, theme, keybindings, done) => usageComponent(data, theme, keybindings, done, tui));
	};
	pi.registerCommand("usage", { description: "Show session cost, plan usage, and activity stats", handler });
	pi.registerCommand("cost", { description: "Show session cost, plan usage, and activity stats", handler });
	pi.registerCommand("stats", { description: "Show session cost, plan usage, and activity stats", handler });
}

if (process.env.CLAUDE_PANELS_USAGE_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const plain = (_color: string, text: string) => text;
	const bold = (text: string) => text;

	const usage = (input: number, output: number, cacheRead: number, cacheWrite: number, cost: number): UsageLike => ({ input, output, cacheRead, cacheWrite, cost: { total: cost } });

	let totals = emptyUsageTotals();
	totals = addUsage(totals, usage(3, 41_000, 0, 0, 0.0123));
	totals = addUsage(totals, usage(10, 5, 100, 0, 0.0005));
	check(totals.inputTokens === 13 && totals.outputTokens === 41_005 && totals.cacheReadTokens === 100 && totals.costUsd.toFixed(4) === "0.0128", "usage accumulates across every assistant reply, tokens and cost together");

	const breakdown = usageCostBreakdown([
		{ type: "message", message: { role: "assistant", provider: "github-copilot", responseModel: "claude-haiku-4-5-20251001", model: "claude-haiku-4.5", usage: usage(3, 41_000, 5, 7, 0.01) } },
		{ type: "message", message: { role: "assistant", provider: "github-copilot", responseModel: "claude-haiku-4-5-20251001", model: "claude-haiku-4.5", usage: usage(2, 100, 0, 0, 0.001) } },
		{ type: "message", message: { role: "assistant", provider: "deepseek", responseModel: "deepseek-v4", model: "deepseek-v4", usage: usage(1, 50, 0, 0, 0.02) } },
		{ type: "message", message: { role: "user" } },
		{ type: "message", message: { role: "assistant", provider: "x", model: "y", usage: usage(0, 0, 0, 0, 0) } },
	]);
	check(breakdown.length === 2, "user turns and zero-usage replies drop out of the per-model breakdown, like pi's own getUsageCostBreakdown");
	check(breakdown[0]!.key === "deepseek-v4" && breakdown[0]!.cost === 0.02, "sorted by cost descending, most expensive model first");
	check(breakdown[1]!.key === "claude-haiku-4-5" && breakdown[1]!.input === 5 && breakdown[1]!.output === 41_100 && breakdown[1]!.cacheRead === 5 && breakdown[1]!.cacheWrite === 7, "the model is named without its provider and date suffix (2.1.332 `claude-haiku-4-5`), and replies of one model merge into one row with every token kind kept");

	check(diffLineCounts("--- a/f\n+++ b/f\n@@ -1,2 +1,3 @@\n line\n-old\n+new\n+added").added === 2 && diffLineCounts("--- a/f\n+++ b/f\n@@ -1,2 +1,3 @@\n line\n-old\n+new\n+added").removed === 1, "unified diff +/- lines count as added/removed, the --- and +++ file headers excluded");
	check(writeLineCounts("a\nb\nc").added === 3 && writeLineCounts("").added === 0, "a fresh Write counts every line as added, an empty file adds nothing");

	const tracker = createUsageTracker();
	tracker.recordAgentStart(1_000);
	tracker.recordAgentEnd(1_500);
	tracker.recordAgentStart(2_000);
	tracker.recordAgentEnd(2_200);
	tracker.recordCodeChange(5, 2);
	tracker.recordCodeChange(1, 0);
	const snap = tracker.snapshot(500, 3_000);
	check(snap.apiMs === 700, "API duration only counts time actually inside an agent turn (500ms + 200ms across two turns), not the gaps between them");
	check(snap.wallMs === 2_500, "wall duration is the whole session span regardless of how much of it was spent waiting on the model");
	check(snap.linesAdded === 6 && snap.linesRemoved === 2, "code changes accumulate across every edit/write in the session");

	check(fmtDuration(0) === "0s" && fmtDuration(14_000) === "14s", "Claude's exact captured readings for a near-empty session");
	check(fmtDuration(63_000) === "1m 3s", "matches Claude 2.1.310's captured wall row past a minute");
	check(fmtCost(0) === "$0.0000" && fmtCost(0.012345) === "$0.0123" && fmtCost(0.5) === "$0.5000" && fmtCost(1.234) === "$1.23", "four decimal places up to 50 cents, two above, matching Claude's $0.0000 reading on an empty session and its BWo rule");
	check(fmtTokens(20) === "20" && fmtTokens(21_166) === "21.2k" && fmtTokens(19_595) === "19.6k" && fmtTokens(1000) === "1.0k", "token counts use Claude's compact form: raw below a thousand, one decimal above (2.1.332 m6d-panels `21.2k cache read`)");

	const sessionRows = sessionBlockRows({ costUsd: 0, apiMs: 0, wallMs: 14_000, linesAdded: 0, linesRemoved: 0, totals: emptyUsageTotals() }, [], (text) => `[${text}]`);
	check(sessionRows[0] === "[Session]" && sessionRows[1] === `[Estimated cost:]${" ".repeat(9)}$0.0000`, "the Session heading is followed directly by `Estimated cost:` with no blank row, label bold, value in the default colour, value column 24 wide (2.1.332 m6d-panels rows 5-6)");
	check(sessionRows.includes(`[Total duration (wall):]  14s`), "the longest label keeps two spaces before its value, like Claude's captured wall-duration row");
	check(sessionRows.includes(`[Usage:]${" ".repeat(18)}0 input, 0 output, 0 cache read, 0 cache write`), "matches Claude's captured Usage row exactly");

	check(balanceRows([], plain, bold).some((row) => row.includes("no provider balance")), "no configured provider keys shows an honest empty state instead of a blank section");
	check(balanceRows([{ provider: "deepseek", text: "deepseek $11.61" }], plain, bold).includes("deepseek $11.61"), "Claude's plan-limit-bar slot shows pi's own provider balances instead, per Cuong's footer choice");

	const modelRows = sessionBlockRows({ costUsd: 0.0269, apiMs: 2000, wallMs: 68_000, linesAdded: 0, linesRemoved: 0, totals: emptyUsageTotals() }, [{ key: "claude-haiku-4-5", input: 20, output: 48, cacheRead: 21_166, cacheWrite: 19_595, cost: 0.0269 }], (text) => `[${text}]`);
	check(modelRows.slice(-2).join("|") === `[Usage by model:]|[claude-haiku-4-5:]${" ".repeat(7)}20 input, 48 output, 21.2k cache read, 19.6k cache write ($0.0269)`, "once a model has been used the Usage row becomes `Usage by model:` with one row per model, label bold, value column 24 wide (2.1.332 m6d-panels usage rows 10-11)");

	const panel: UsagePanelData = {
		session: { costUsd: 0, apiMs: 0, wallMs: 14_000, linesAdded: 0, linesRemoved: 0, totals: emptyUsageTotals() },
		balances: [{ provider: "deepseek", text: "deepseek $11.61" }],
		modelBreakdown: [],
	};
	const rows = usagePanelRows(panel, 80, plain, bold);
	check(rows[0]!.length === 80, "the top rule spans the full panel width");
	check(rows[1]!.startsWith("  ") && rows[1]!.replace(/\x1b\[[0-9;]*m/g, "").trim() === "Settings  Status   Config   Usage   Stats" && rows[2] === "" && rows[3] === "  Session", "the tab row sits directly under the rule, then one blank row, and every row is two columns in (Claude 2.1.332 m6d-panels rows 2-5)");
	check(rows[rows.length - 1] === panelHintRow(), "the panel ends with Claude's hint row");
	check(rows.some((row) => row.trim() === "Session"), "the Session heading is present");

	console.log("\nAll claude-panels usage checks passed.");
}
