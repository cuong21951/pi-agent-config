import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext, SourceInfo } from "@earendil-works/pi-coding-agent";
import { SettingsManager, formatSkillsForPrompt, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { windowEnforced } from "../claude-context/index.ts";
import { viewingRows } from "../claude-tasks/index.ts";
import { hex } from "./colors.ts";
import { mcpServerCounts, type McpStatusSnapshotLike } from "./status.ts";

export const ENTRY_TYPE = "claude-panels-context";
const GRID_ROWS = 10;
const GRID_COLS = 10;
const GRID_CELLS = GRID_ROWS * GRID_COLS;
const FULL_GLYPH = "⛁";
const SLIVER_GLYPH = "⛀";
const FREE_GLYPH = "⛶";
const AUTOCOMPACT_GLYPH = "⛝";
const FREE_COLOR = "999999";
const BUFFER_COLOR = "999999";
const DISABLED_BUFFER_TOKENS = 3000;
const INDENT = "     ";
const CHARS_PER_TOKEN = 4;

export type CategoryKey = "systemPrompt" | "mcpTools" | "memoryFiles" | "skills" | "messages";

export const CATEGORY_ORDER: CategoryKey[] = ["systemPrompt", "mcpTools", "memoryFiles", "skills", "messages"];

export const CATEGORY_LABEL: Record<CategoryKey, string> = {
	systemPrompt: "System prompt",
	mcpTools: "MCP tools",
	memoryFiles: "Memory files",
	skills: "Skills",
	messages: "Messages",
};

export const CATEGORY_COLOR: Record<CategoryKey, string> = {
	systemPrompt: "888888",
	mcpTools: "66cccc",
	memoryFiles: "ff9933",
	skills: "ffcc00",
	messages: "b266ff",
};

export function fmtK(tokens: number): string {
	if (tokens < 1000) return String(Math.round(tokens));
	const rounded = Math.round((tokens / 1000) * 10) / 10;
	return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}k`;
}

export function fmtPercent(percent: number): string {
	if (percent > 0 && percent < 0.05) return "<0.1%";
	return `${percent < 0.95 ? Number(percent.toFixed(1)) : Math.round(percent)}%`;
}

export function distributeUsedTokens(usedTokens: number, weights: Record<CategoryKey, number>): Record<CategoryKey, number> {
	const weighted = CATEGORY_ORDER.filter((key) => key !== "messages");
	const totalWeight = weighted.reduce((sum, key) => sum + weights[key], 0);
	const result = {} as Record<CategoryKey, number>;
	if (totalWeight <= 0 || usedTokens <= 0) {
		for (const key of weighted) result[key] = 0;
		result.messages = Math.max(0, usedTokens);
		return result;
	}
	const exact: Record<string, number> = {};
	let assigned = 0;
	for (const key of weighted) {
		const share = (weights[key] / totalWeight) * usedTokens;
		exact[key] = share;
		result[key] = Math.floor(share);
		assigned += result[key];
	}
	let remainder = usedTokens - assigned;
	const byRemainder = [...weighted].sort((a, b) => (exact[b]! % 1) - (exact[a]! % 1));
	for (const key of byRemainder) {
		if (remainder <= 0) break;
		result[key] += 1;
		remainder -= 1;
	}
	result.messages = Math.max(0, usedTokens - weighted.reduce((sum, key) => sum + result[key], 0));
	return result;
}

export function cellsForCategory(tokens: number, tokensPerCell: number): { count: number; sliver: boolean } {
	if (tokens <= 0 || tokensPerCell <= 0) return { count: 0, sliver: false };
	const exact = tokens / tokensPerCell;
	if (exact < 1) return { count: 1, sliver: true };
	return { count: Math.max(1, Math.round(exact)), sliver: false };
}

export interface GridCell {
	glyph: string;
	color: string;
}

export function buildGridCells(
	categories: Array<{ key: CategoryKey; tokens: number }>,
	bufferTokens: number,
	contextWindow: number,
	totalCells: number = GRID_CELLS,
): GridCell[] {
	const tokensPerCell = contextWindow / totalCells;
	const cells: GridCell[] = [];
	for (const category of categories) {
		const { count, sliver } = cellsForCategory(category.tokens, tokensPerCell);
		for (let i = 0; i < count; i++) cells.push({ glyph: sliver ? SLIVER_GLYPH : FULL_GLYPH, color: CATEGORY_COLOR[category.key] });
	}
	const bufferCount = bufferTokens > 0 ? Math.max(1, Math.round(bufferTokens / tokensPerCell)) : 0;
	const freeCount = Math.max(0, totalCells - Math.min(cells.length, totalCells) - bufferCount);
	for (let i = 0; i < freeCount; i++) cells.push({ glyph: FREE_GLYPH, color: FREE_COLOR });
	for (let i = 0; i < bufferCount; i++) cells.push({ glyph: AUTOCOMPACT_GLYPH, color: BUFFER_COLOR });
	return cells.slice(0, totalCells);
}

export function gridRows(cells: GridCell[], cols: number, paint: (color: string, text: string) => string): string[] {
	const rows: string[] = [];
	for (let start = 0; start < cells.length; start += cols) {
		rows.push(cells.slice(start, start + cols).map((cell) => paint(cell.color, cell.glyph)).join(" "));
	}
	return rows;
}

export function categoryLegendLine(
	label: string,
	color: string,
	tokens: number,
	percent: number,
	paint: (color: string, text: string) => string,
	glyph: string = FULL_GLYPH,
): string {
	return `${paint(color, glyph)} ${label}: ${paint("999999", `${fmtK(tokens)} (${fmtPercent(percent)})`)}`;
}

export interface ContextPanelData {
	modelLabel: string;
	modelId: string;
	usedTokens: number;
	contextWindow: number;
	categories: Record<CategoryKey, number>;
	freeTokens: number;
	buffer: { name: string; tokens: number } | undefined;
	windowRow: string | undefined;
	expanded: boolean;
	mcpToolCount: number;
	customAgentCount: number;
	skillCount: number;
	memoryFileCount: number;
}

export function contextPanelLines(data: ContextPanelData, paint: (color: string, text: string) => string): { grid: string[]; right: string[] } {
	const categories = CATEGORY_ORDER.map((key) => ({ key, tokens: data.categories[key] }));
	const cells = buildGridCells(categories, data.buffer?.tokens ?? 0, data.contextWindow);
	const grid = gridRows(cells, GRID_COLS, paint);

	const percentOf = (tokens: number) => (data.contextWindow > 0 ? (tokens / data.contextWindow) * 100 : 0);
	const usedPercent = percentOf(data.usedTokens);
	const right: string[] = [
		data.modelLabel,
		paint("999999", data.modelId),
		paint("999999", `${fmtK(data.usedTokens)}/${fmtK(data.contextWindow)} tokens (${fmtPercent(usedPercent)})`),
		"",
		paint("999999", "Estimated tokens by category"),
		...CATEGORY_ORDER.filter((key) => data.categories[key] > 0).map((key) => categoryLegendLine(CATEGORY_LABEL[key], CATEGORY_COLOR[key], data.categories[key], percentOf(data.categories[key]), paint)),
		...(data.freeTokens > 0 ? [categoryLegendLine("Free space", FREE_COLOR, data.freeTokens, percentOf(data.freeTokens), paint, FREE_GLYPH)] : []),
		...(data.buffer ? [paint(BUFFER_COLOR, `${AUTOCOMPACT_GLYPH} ${data.buffer.name}: ${fmtK(data.buffer.tokens)} (${fmtPercent(percentOf(data.buffer.tokens))})`)] : []),
	];
	return { grid, right };
}

function plural(count: number, noun: string): string {
	return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

export function contextEntryRows(data: ContextPanelData, paint: (color: string, text: string) => string, bold: (text: string) => string): string[] {
	const { grid, right } = contextPanelLines(data, paint);
	const rowCount = Math.max(grid.length, right.length);
	const body: string[] = [];
	for (let i = 0; i < rowCount; i++) {
		const left = grid[i];
		const label = right[i] ?? "";
		body.push(left === undefined ? `${" ".repeat(22)}${label}` : `${left}   ${label}`);
	}
	if (data.windowRow) {
		body.push("");
		body.push(`${bold("Auto-compact window:")} ${paint("999999", data.windowRow)}`);
	}
	const sections = [
		{ show: data.mcpToolCount > 0, title: "MCP tools", summary: plural(data.mcpToolCount, "MCP tool"), hint: " · /mcp (loaded on-demand)", tree: `${plural(data.mcpToolCount, "tool")} · ${fmtK(data.categories.mcpTools)} tokens` },
		{ show: data.customAgentCount > 0, title: "Custom agents", summary: plural(data.customAgentCount, "agent"), hint: " · .claude/agents/", tree: plural(data.customAgentCount, "agent") },
		{ show: data.memoryFileCount > 0, title: "Memory files", summary: plural(data.memoryFileCount, "memory file"), hint: " · /memory", tree: `${plural(data.memoryFileCount, "file")} · ${fmtK(data.categories.memoryFiles)} tokens` },
		{ show: data.categories.skills > 0, title: "Skills", summary: plural(data.skillCount, "skill"), hint: " · /skills", tree: `${plural(data.skillCount, "skill")} · ${fmtK(data.categories.skills)} tokens` },
	].filter((section) => section.show);
	if (data.expanded) {
		for (const section of sections) {
			body.push("");
			body.push(`${bold(section.title)}${paint("999999", section.hint)}`);
			body.push(paint("999999", `└ ${section.tree}`));
		}
	} else if (sections.length > 0) {
		body.push("");
		body.push(paint("999999", sections.map((section) => section.summary).join(" · ")));
		body.push(paint("999999", "/context all to expand"));
	}
	return [viewingRows("/context")[0]!, `${paint("999999", "  ⎿ \u00a0")}${bold("Context usage")}`, ...body.map((row) => (row === "" ? "" : `${INDENT}${row}`))];
}

function customAgentCount(cwd: string): number {
	const dirs = [join(getAgentDir(), "agents"), join(cwd, ".agents", "agents"), join(cwd, ".pi", "agents"), join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "agents"), join(cwd, ".claude", "agents")];
	const names = new Set<string>();
	for (const dir of dirs) {
		if (!existsSync(dir)) continue;
		for (const file of readdirSync(dir)) if (file.endsWith(".md")) names.add(file.slice(0, -3));
	}
	return names.size;
}

export function estimateMessageTokens(texts: readonly string[]): number {
	return Math.ceil(texts.reduce((sum, text) => sum + text.length, 0) / CHARS_PER_TOKEN);
}

export function bufferFor(enabled: boolean, enforced: boolean, reserveTokens: number): { name: string; tokens: number } | undefined {
	if (!enabled) return { name: "Compact buffer", tokens: DISABLED_BUFFER_TOKENS };
	return enforced ? { name: "Autocompact buffer", tokens: reserveTokens } : undefined;
}

export function windowRowText(enforced: boolean, recognized: boolean, contextWindow: number): string | undefined {
	if (!enforced) return undefined;
	return `${fmtK(contextWindow)} tokens${recognized ? "" : " (default for an unrecognized model)"}`;
}

function messageTexts(ctx: ExtensionCommandContext): string[] {
	const texts: string[] = [];
	for (const entry of ctx.sessionManager.getBranch() as unknown as Array<{ type: string; message?: { content?: unknown } }>) {
		const content = entry.type === "message" ? entry.message?.content : undefined;
		if (typeof content === "string") texts.push(content);
		else if (Array.isArray(content)) for (const block of content as Array<{ text?: string; arguments?: unknown }>) texts.push(block.text ?? JSON.stringify(block.arguments ?? ""));
	}
	return texts;
}

function isMcpSourceInfo(sourceInfo: SourceInfo | undefined): boolean {
	return sourceInfo !== undefined && sourceInfo.origin === "package" && /mcp/i.test(sourceInfo.source);
}

export function gatherContextData(ctx: ExtensionCommandContext, pi: ExtensionAPI, args: string, mcpSnapshot: McpStatusSnapshotLike | undefined): ContextPanelData | undefined {
	const usage = ctx.getContextUsage();
	if (!usage || usage.tokens === null || !usage.contextWindow) return undefined;

	const promptOptions = ctx.getSystemPromptOptions();
	const memoryFilesText = (promptOptions.contextFiles ?? []).map((file) => file.content).join("");
	const skills = promptOptions.skills ?? [];
	const skillsText = skills.length > 0 ? formatSkillsForPrompt(skills) : "";
	const fullPrompt = ctx.getSystemPrompt();
	const promptBytes = Math.max(0, fullPrompt.length - memoryFilesText.length - skillsText.length);

	let mcpToolBytes = 0;
	let systemToolBytes = 0;
	let mcpToolCount = 0;
	for (const tool of pi.getAllTools()) {
		const bytes = JSON.stringify({ name: tool.name, description: tool.description, parameters: tool.parameters }).length;
		if (isMcpSourceInfo(tool.sourceInfo)) {
			mcpToolBytes += bytes;
			mcpToolCount++;
		} else {
			systemToolBytes += bytes;
		}
	}

	const weights: Record<CategoryKey, number> = {
		systemPrompt: promptBytes + systemToolBytes,
		mcpTools: mcpToolBytes,
		memoryFiles: memoryFilesText.length,
		skills: skillsText.length,
		messages: 0,
	};
	const staticEstimate = Math.ceil((promptBytes + systemToolBytes + mcpToolBytes + memoryFilesText.length + skillsText.length) / CHARS_PER_TOKEN);
	const usedTokens = Math.max(usage.tokens, staticEstimate);
	const messageTokens = Math.min(estimateMessageTokens(messageTexts(ctx)), usedTokens);
	const categories = distributeUsedTokens(usedTokens - messageTokens, weights);
	categories.messages += messageTokens;
	const compaction = SettingsManager.create(ctx.cwd, process.env.PI_CODING_AGENT_DIR).getCompactionSettings();
	const enforced = windowEnforced(ctx.model?.id);
	const buffer = bufferFor(compaction.enabled, enforced, compaction.reserveTokens);
	const freeTokens = Math.max(0, usage.contextWindow - usedTokens - (buffer?.tokens ?? 0));

	return {
		modelLabel: ctx.model?.name ?? ctx.model?.id ?? "model",
		modelId: ctx.model?.id ?? "",
		usedTokens,
		contextWindow: usage.contextWindow,
		categories,
		freeTokens,
		buffer,
		windowRow: windowRowText(enforced, /^claude/i.test(ctx.model?.id ?? ""), usage.contextWindow),
		expanded: args.trim().toLowerCase() === "all",
		mcpToolCount: (mcpServerCounts(mcpSnapshot)?.connected ?? 0) > 0 ? mcpToolCount : 0,
		customAgentCount: customAgentCount(ctx.cwd),
		skillCount: skills.length,
		memoryFileCount: (promptOptions.contextFiles ?? []).length,
	};
}

const prompted = ((globalThis as { __claudeInputPrompted?: { submitted: boolean } }).__claudeInputPrompted ??= { submitted: false });

function view(render: (width: number) => string[]): Component {
	return { render, invalidate() {} };
}

export function registerContextPanel(pi: ExtensionAPI, getMcpSnapshot: () => McpStatusSnapshotLike | undefined): void {
	pi.registerEntryRenderer<ContextPanelData>(ENTRY_TYPE, (entry, _options, theme) => {
		const paint = (color: string, text: string) => hex(color, text);
		const bold = (text: string) => theme.bold(text);
		return view(() => contextEntryRows(entry.data, paint, bold));
	});

	pi.registerCommand("context", {
		description: "Show what fills the context",
		handler: async (args, ctx) => {
			if (!ctx.hasUI) return;
			const data = gatherContextData(ctx, pi, args, getMcpSnapshot());
			if (!data) {
				ctx.ui.notify("Context usage isn't available yet", "info");
				return;
			}
			prompted.submitted = true;
			pi.appendEntry(ENTRY_TYPE, data);
		},
	});
}

if (process.env.CLAUDE_PANELS_CONTEXT_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const plain = (_color: string, text: string) => text;

	check(fmtK(8) === "8", "sub-1000 counts print raw, like Claude's Messages: 8 tokens");
	check(fmtK(496) === "496", "496 stays raw, like Claude's MCP tools count");
	check(fmtK(2000) === "2k", "a round thousand drops the decimal, like Claude's Skills: 2k tokens");
	check(fmtK(7500) === "7.5k", "Claude's exact System prompt reading, 7500 tokens");
	check(fmtK(24300) === "24.3k", "Claude's exact System tools reading");
	check(fmtK(129500) === "129.5k", "Claude's exact Free space reading");
	check(fmtPercent(8) === "8%" && fmtPercent(0.5) === "0.5%" && fmtPercent(0.3) === "0.3%", "a whole percent drops the decimal, below 0.95 one decimal stays (2.1.332 m6d-panels: 8%, 0.5%, 0.3%)");
	check(fmtPercent(1.05) === "1%" && fmtPercent(89.7) === "90%" && fmtPercent(10.3) === "10%", "from 0.95 up the percent rounds to a whole number (Skills 1%, Free space 90%, headline 10%)");
	check(fmtPercent(0.01) === "<0.1%" && fmtPercent(0) === "0%", "a sliver under 0.05% reads <0.1% (bundle U9t)");

	const claudeWeights: Record<CategoryKey, number> = { systemPrompt: 31800, mcpTools: 496, memoryFiles: 2200, skills: 2000, messages: 0 };
	const distributed = distributeUsedTokens(36496, claudeWeights);
	check(distributed.systemPrompt === 31800 && distributed.mcpTools === 496 && distributed.memoryFiles === 2200 && distributed.skills === 2000, "exact category weights pass through unchanged when they already sum to the used total");
	check(distributed.messages === 0, "nothing left over for Messages once the named categories account for the whole used total");
	const scaled = distributeUsedTokens(36504, claudeWeights);
	const scaledSum = CATEGORY_ORDER.reduce((sum, key) => sum + scaled[key], 0);
	check(scaledSum === 36504, "a used-token total that doesn't match the raw byte weights still gets split so every category (plus Messages) sums back to it exactly");
	const empty = distributeUsedTokens(500, { systemPrompt: 0, mcpTools: 0, memoryFiles: 0, skills: 0, messages: 0 });
	check(empty.messages === 500 && empty.systemPrompt === 0, "no prompt pieces at all (a bare session) puts every used token in Messages instead of dividing by zero");

	const tokensPerCell = 200_000 / 100;
	check(cellsForCategory(7500, tokensPerCell).count === 4 && !cellsForCategory(7500, tokensPerCell).sliver, "Claude's System prompt (7.5k/200k, 100 cells) filled exactly 4 grey cells");
	check(cellsForCategory(16000, tokensPerCell).count === 8, "Claude 2.1.332's System prompt (16k) filled exactly 8 cells");
	const mcpCell = cellsForCategory(496, tokensPerCell);
	check(mcpCell.count === 1 && mcpCell.sliver, "Claude drew a single half-glyph sliver for MCP tools' 0.25-cell share, not zero cells");
	check(cellsForCategory(2200, tokensPerCell).count === 1 && !cellsForCategory(2200, tokensPerCell).sliver, "Memory files' 1.1-cell share rounds to one full cell");
	check(cellsForCategory(0, tokensPerCell).count === 0, "a category with no tokens draws no cell at all");

	const categories: Array<{ key: CategoryKey; tokens: number }> = [
		{ key: "systemPrompt", tokens: 16000 },
		{ key: "mcpTools", tokens: 496 },
		{ key: "memoryFiles", tokens: 1000 },
		{ key: "skills", tokens: 2100 },
		{ key: "messages", tokens: 1000 },
	];
	const cells = buildGridCells(categories, 0, 200_000);
	check(cells.length === 100, "the grid is always a fixed 10x10=100 cells, like Claude's");
	check(cells.slice(0, 8).every((c) => c.color === "888888" && c.glyph === "⛁"), "the first 8 cells are System prompt's grey");
	check(cells[8]!.color === "66cccc" && cells[8]!.glyph === "⛀" && cells[11]!.color === "b266ff" && cells[11]!.glyph === "⛀", "MCP tools' and Messages' small shares draw slivers in their colours (2.1.332 m6d-panels row 8-9)");
	check(cells.slice(12).every((c) => c.glyph === "⛶"), "with no buffer (window source auto) everything after the used cells is free space");
	const buffered = buildGridCells(categories, 33_000, 200_000);
	check(buffered.length === 100 && buffered.slice(-17).every((c) => c.glyph === "⛝") && buffered[82]!.glyph === "⛶", "an enforced window ends the grid with round(33000/2000)=17 ⛝ cells after the free ones (bundle: the buffer category gets max(1, round) squares)");

	const rows = gridRows(cells, 10, plain);
	check(rows.length === 10 && rows[0]!.split(" ").length === 10, "10 rows of 10 space-separated glyphs, like Claude's grid");

	check(categoryLegendLine("System prompt", "888888", 16000, 8, plain) === "⛁ System prompt: 16k (8%)", "legend line is `⛁ System prompt: 16k (8%)`: no `tokens`, percent by Claude's rule (2.1.332)");
	check(categoryLegendLine("Free space", "999999", 179_400, 89.7, plain, "⛶") === "⛶ Free space: 179.4k (90%)", "Free space draws the free glyph and the same shape");
	check(categoryLegendLine("MCP tools", "66cccc", 500, 0.25, (color, text) => `<${color}>${text}`) === "<66cccc>⛁ MCP tools: <999999>500 (0.3%)", "only the glyph carries the category colour, the label is default and the amounts are dim (Claude m6d-panels rows 13-19)");

	const data: ContextPanelData = {
		modelLabel: "Haiku 4.5",
		modelId: "claude-haiku-4-5-20251001",
		usedTokens: 20_600,
		contextWindow: 200_000,
		categories: { systemPrompt: 16000, mcpTools: 500, memoryFiles: 1000, skills: 2100, messages: 1000 },
		freeTokens: 179_400,
		buffer: undefined,
		windowRow: undefined,
		expanded: false,
		mcpToolCount: 0,
		customAgentCount: 0,
		skillCount: 24,
		memoryFileCount: 1,
	};
	const bold = (text: string) => `[${text}]`;
	const { grid, right } = contextPanelLines(data, plain);
	check(grid.length === 10, "one grid row per 10 cells, matching Claude's 10-row panel");
	check(right[0] === "Haiku 4.5" && right[1] === "claude-haiku-4-5-20251001", "the model name (plain) and its id head the right column, like Claude 2.1.289 (2.1.283 bolded the name and had no id row)");
	check(right[2] === "20.6k/200k tokens (10%)", "the headline usage line matches Claude's exact reading");
	check(right[3] === "" && right[4] === "Estimated tokens by category", "a blank row and the plain heading follow (2.1.332: `Estimated tokens by category`, not italic)");
	check(right.length === 5 + 5 + 1, "five head rows, the five categories with tokens and Free space, no buffer row");
	check(contextPanelLines({ ...data, categories: { ...data.categories, messages: 0 }, freeTokens: 0 }, plain).right.length === 5 + 4, "a category or Free space with no tokens draws no legend row (Claude's `tokens>0` filters)");
	check(right[right.length - 1] === "⛶ Free space: 179.4k (90%)", "with no buffer Free space ends the legend");
	const enforcedData: ContextPanelData = { ...data, freeTokens: 146_400, buffer: { name: "Autocompact buffer", tokens: 33_000 }, windowRow: "200k tokens" };
	const enforcedRight = contextPanelLines(enforcedData, plain).right;
	check(enforcedRight[enforcedRight.length - 1] === "⛝ Autocompact buffer: 33k (17%)", "an enforced window ends the legend with `⛝ Autocompact buffer: 33k (17%)` (bundle 391158983: tokens>0, name dimmed, percent by U9t)");
	check(contextPanelLines({ ...enforcedData, buffer: { name: "Compact buffer", tokens: 3000 } }, plain).right.at(-1) === "⛝ Compact buffer: 3k (2%)", "with auto-compact off the buffer is the 3000-token `Compact buffer` (bundle Pfo, Z1e)");
	check(contextPanelLines(enforcedData, (color, text) => `<${color}>${text}`).right.at(-1) === "<999999>⛝ Autocompact buffer: 33k (17%)", "the whole buffer row is one dim run");
	check(contextEntryRows(enforcedData, plain, bold).some((row) => row === "     [Auto-compact window:] 200k tokens"), "an enforced window adds `Auto-compact window: 200k tokens`, only the label bold (bundle: shown when the source is not auto)");
	check(windowRowText(true, true, 200_000) === "200k tokens" && windowRowText(true, false, 200_000) === "200k tokens (default for an unrecognized model)" && windowRowText(false, true, 200_000) === undefined, "model-default reads `200k tokens`, an unrecognized model adds `(default for an unrecognized model)`, source auto draws no row");
	check(bufferFor(true, true, 33_000)?.name === "Autocompact buffer" && bufferFor(true, true, 33_000)?.tokens === 33_000 && bufferFor(true, false, 33_000) === undefined, "buffer: enabled and enforced gives the Autocompact buffer, a source-auto window gives none");
	check(bufferFor(false, false, 33_000)?.name === "Compact buffer" && bufferFor(false, false, 33_000)?.tokens === 3000 && bufferFor(false, true, 33_000)?.tokens === 3000, "buffer: with auto-compact off the 3000-token Compact buffer shows whatever the window source");
	check(estimateMessageTokens(["abcd", "abcdefgh"]) === 3 && estimateMessageTokens([]) === 0, "the conversation is estimated at four characters a token");

	const entryRows = contextEntryRows(data, plain, bold);
	check(entryRows[0]!.includes("❯ ") && entryRows[0]!.includes("/context") && entryRows[1] === "  ⎿ \u00a0[Context usage]", "the entry opens with the typed command row and the `  ⎿  Context usage` header, like Claude 2.1.332 (the grid is the tool result)");
	check(entryRows[2]!.startsWith("     ⛁") && entryRows.some((row) => row.startsWith(`${" ".repeat(27)}⛶ Free space`)), "the grid is five columns in, and legend rows past the grid align under its right column (27 columns, Claude 2.1.289 m6d-panels rows 18-20)");
	check(!entryRows.some((row) => row.includes("Auto-compact window")), "no `Auto-compact window` row under the default auto setting (bundle: only drawn when the source is not `auto`)");
	check(contextEntryRows({ ...data, customAgentCount: 2 }, plain, bold).some((row) => row === "     2 agents · 1 memory file · 24 skills"), "custom agents sit between MCP tools and memory files in the summary (bundle order: MCP tool, agent, memory file, skill)");
	check(entryRows.slice(-3).join("|") === "|     1 memory file · 24 skills|     /context all to expand", "the collapsed footer is one dim count line and the expand hint (2.1.332 m6d-panels rows 19-21)");
	check(contextEntryRows({ ...data, mcpToolCount: 1 }, plain, bold).some((row) => row === "     1 MCP tool · 1 memory file · 24 skills"), "a single MCP tool is singular and leads the count line");
	const expanded = contextEntryRows({ ...data, expanded: true, mcpToolCount: 0 }, plain, bold);
	check(expanded.some((row) => row === "     └ 1 file · 1k tokens") && expanded.some((row) => row === "     └ 24 skills · 2.1k tokens") && !expanded.some((row) => row.includes("expand")), "`/context all` lists the Memory files and Skills sections and no expand hint");

	console.log("\nAll claude-panels context checks passed.");
}
