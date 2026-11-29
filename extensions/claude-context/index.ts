import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { SettingsManager, shouldCompact } from "@earendil-works/pi-coding-agent";
import { contextPercent } from "../claude-footer/index.ts";
import { viewportMargin } from "../claude-input/index.ts";

const NOTICE_MARGIN = 2;
export const WARN_AT_PERCENT = 20;
export const OUTPUT_RESERVE_TOKENS = 20_000;
export const COMPACT_BUFFER_TOKENS = 13_000;
export const WARN_BUFFER_TOKENS = 20_000;
export const COMPACT_HINT = "Run /compact to compact & continue";
const CAPPED_AT_200K = /^claude-(?:3-5-haiku|3-5-sonnet|3-7-sonnet|haiku-4-5|opus-4-[015]|sonnet-4-[05])(?!\d)/;

export type ContextLowState = "none" | "warning" | "critical";

export function windowEnforced(modelId: string | undefined): boolean {
	return !CAPPED_AT_200K.test((modelId ?? "").toLowerCase().replaceAll(".", "-"));
}

export function effectiveWindow(contextWindow: number, maxOutputTokens: number | undefined): number {
	return contextWindow - Math.min(maxOutputTokens ?? OUTPUT_RESERVE_TOKENS, OUTPUT_RESERVE_TOKENS);
}

export function contextUsedPercent(tokens: number, effective: number): number {
	return 100 - Math.max(0, Math.round(((effective - tokens) / effective) * 100));
}

export function contextUsedState(tokens: number, effective: number, compactionEnabled: boolean): ContextLowState {
	const limit = compactionEnabled ? effective - COMPACT_BUFFER_TOKENS : effective;
	if (tokens < limit - WARN_BUFFER_TOKENS) return "none";
	return compactionEnabled ? "warning" : "critical";
}

export function untilAutoCompactPercent(tokens: number | null, contextWindow: number | undefined, reserveTokens: number): number | null {
	if (tokens === null || !contextWindow) return null;
	const effectiveWindow = Math.max(1, contextWindow - reserveTokens);
	const usedOfEffective = contextPercent({ input: tokens }, effectiveWindow);
	return usedOfEffective === null ? null : Math.max(0, 100 - usedOfEffective);
}

export function contextLowState(untilPercent: number | null, compactionEnabled: boolean): ContextLowState {
	if (untilPercent === null || untilPercent > WARN_AT_PERCENT) return "none";
	return compactionEnabled ? "warning" : "critical";
}

export function contextLowText(state: ContextLowState, untilPercent: number): string {
	if (state === "warning") return `${untilPercent}% until auto-compact`;
	if (state === "critical") return `Context low (${untilPercent}% remaining) \xB7 ${COMPACT_HINT}`;
	return "";
}

export function contextUsedText(state: ContextLowState, usedPercent: number): string {
	return state === "warning" ? `${usedPercent}% context used` : contextLowText(state, 100 - usedPercent);
}

type Usage = { tokens: number | null; contextWindow?: number };
type Compaction = { enabled: boolean; reserveTokens: number };

export function contextLow(usage: Usage | undefined, model: { id?: string; maxTokens?: number } | undefined, settings: Compaction): { state: ContextLowState; text: string } | null {
	if (!usage || usage.tokens === null || !usage.contextWindow) return null;
	if (windowEnforced(model?.id)) {
		const until = untilAutoCompactPercent(usage.tokens, usage.contextWindow, settings.reserveTokens);
		const state = contextLowState(until, settings.enabled);
		return until === null || state === "none" ? null : { state, text: contextLowText(state, until) };
	}
	const effective = effectiveWindow(usage.contextWindow, model?.maxTokens);
	const state = contextUsedState(usage.tokens, effective, settings.enabled);
	return state === "none" ? null : { state, text: contextUsedText(state, contextUsedPercent(usage.tokens, effective)) };
}

export function noticeRow(text: string, width: number, paint: (text: string) => string): string {
	return " ".repeat(Math.max(0, width - text.length - NOTICE_MARGIN)) + paint(text);
}

export function marginWithNotice(margin: readonly string[], notice: readonly string[]): string[] {
	return notice.length > 0 && margin.every((row) => row.trim() === "") ? [...notice] : [...margin, ...notice];
}

export default function (pi: ExtensionAPI) {
	let requestRender = () => {};
	const hooks = globalThis as { __claudeContextNotice?: (width: number) => string[] };
	const noticeInMargin = () => {
		const margin: { render: (width: number) => string[]; noticed?: boolean } | undefined = viewportMargin();
		if (!margin || margin.noticed) return;
		const base = margin.render.bind(margin);
		margin.noticed = true;
		margin.render = (width) => marginWithNotice(base(width), hooks.__claudeContextNotice?.(width) ?? []);
	};
	pi.on("message_end", () => requestRender());
	pi.on("session_start", (_event, ctx) => {
		if (!ctx.hasUI) return;
		const settingsManager = SettingsManager.create(ctx.cwd, process.env.PI_CODING_AGENT_DIR);
		ctx.ui.setWidget("claude-context", (tui, theme) => {
			requestRender = () => tui.requestRender();
			const notice = (width: number) => {
				if ((globalThis as { __claudeTranscript?: boolean }).__claudeTranscript === true) return [];
				try {
					const low = contextLow(ctx.getContextUsage(), ctx.model, settingsManager.getCompactionSettings());
					if (!low) return [];
					const role = low.state === "critical" ? "error" : "muted";
					return [noticeRow(low.text, width, (text) => theme.fg(role as never, text))];
				} catch {
					return [];
				}
			};
			hooks.__claudeContextNotice = notice;
			return {
				render(width: number) {
					if (tui.mode === "regular") return notice(width);
					noticeInMargin();
					return [];
				},
				invalidate() {},
			};
		});
	});
}

if (process.env.CLAUDE_CONTEXT_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};

	check(untilAutoCompactPercent(null, 200_000, 16_384) === null, "no usage yet = no row, like Claude before the first reply");
	check(untilAutoCompactPercent(100_000, undefined, 16_384) === null, "no model context window = no row");

	const window = 200_000;
	const reserve = 33_334;
	check(untilAutoCompactPercent(100_000, window, reserve) === 40, "40% headroom left of the reserve-adjusted window at half the raw window");
	check(untilAutoCompactPercent(148_000, window, reserve) === 11, "Claude 2.1.283 showed \"11% until auto-compact\" at 148000/200000 tokens with this reserve");
	check(untilAutoCompactPercent(150_000, window, reserve) === 10, "Claude showed \"10% until auto-compact\" at 150000/200000 tokens");
	check(untilAutoCompactPercent(500_000, window, reserve) === 0, "clamped at 0, never negative, once usage passes the effective window");

	const defaultSettings = { enabled: true, reserveTokens: 16_384, keepRecentTokens: 20_000 };
	check(shouldCompact(window - reserve + 1, window, { ...defaultSettings, reserveTokens: reserve }) === true, "pi's real shouldCompact() agrees the trigger has fired exactly where our percent clamps to 0");
	check(shouldCompact(window - reserve - 1, window, { ...defaultSettings, reserveTokens: reserve }) === false, "one token short of the real trigger, shouldCompact still says no");

	check(contextLowState(null, true) === "none", "no usage = none");
	check(contextLowState(25, true) === "none", "above the warning band = none");
	check(contextLowState(20, true) === "warning", "at the warning band, compaction enabled = warning");
	check(contextLowState(0, true) === "warning", "compaction will fire any moment, still enabled = warning, not critical");
	check(contextLowState(20, false) === "critical", "same band with compaction.enabled=false = critical, mirroring Claude's DISABLE_COMPACT capture");

	check(contextLowText("warning", 11) === "11% until auto-compact", "Claude's exact dim wording, measured 2026-09-28");
	check(contextLowText("critical", 0) === "Context low (0% remaining) \xB7 Run /compact to compact & continue", "Claude's DISABLE_COMPACT capture had no hint (the command itself was dead); pi's manual /compact still works with compaction.enabled=false (agent-session.js compact() never checks settings.enabled), so pi keeps the hint");
	check(contextLowText("none", 50) === "", "nothing to draw once the state is none");

	const settings = { enabled: true, reserveTokens: 33_000 };
	const haiku = { id: "claude-haiku-4.5", maxTokens: 64_000 };
	check(contextLow({ tokens: 190_000, contextWindow: window }, haiku, settings)?.text === "100% context used", "Claude 2.1.332 on Haiku 4.5 (no model-default auto-compact window): 190000/200000 tokens reads 100% context used, not 0% until auto-compact (m5b-context-low-replay)");
	check(contextLow({ tokens: 160_000, contextWindow: window }, haiku, settings)?.text === "89% context used", "the used percent is of the window less 20000 reserved for output (180000)");
	check(contextLow({ tokens: 146_999, contextWindow: window }, haiku, settings) === null && contextLow({ tokens: 147_000, contextWindow: window }, haiku, settings) !== null, "the row starts 20000 tokens before the auto-compact point, effective window less 13000 (bundle mwt: warn at k - 20000)");
	check(contextLow({ tokens: 190_000, contextWindow: window }, haiku, { ...settings, enabled: false })?.state === "critical", "compaction off: the red Context low row");
	check(contextLow({ tokens: 150_000, contextWindow: window }, { id: "claude-sonnet-5" }, { ...settings, reserveTokens: reserve })?.text === "10% until auto-compact", "claude-sonnet-5 has a model-default auto-compact window in Claude, so its row keeps the until-auto-compact wording measured on 2.1.289");
	check(["claude-opus-5.5", "claude-opus-5-5", "claude-sonnet-5.5", "claude-fable-5-1", "claude-haiku-5.5", "claude-opus-4.6", "claude-sonnet-4.6", "glm-5.3"].every(windowEnforced), "every model Claude's 2.1.332 registry gives a 1M window or a 1M ceiling (opus-5-5, sonnet-5, fable, haiku-5-5, opus/sonnet 4.6) and any model it does not know is in the enforced branch, whatever window pi's own entry lists");
	check(["claude-haiku-4.5", "claude-haiku-4-5-20251001", "claude-opus-4.5", "claude-sonnet-4.5", "claude-sonnet-4-0"].every((id) => !windowEnforced(id)) && windowEnforced("claude-opus-4.50"), "only the 200000-window registry entries with no 1M ceiling stay in the context-used branch (Haiku 4.5 measured in m5b-context-low-replay)");
	check(contextLow({ tokens: 190_000, contextWindow: window }, { id: "claude-opus-5.5", maxTokens: 64_000 }, { ...settings, reserveTokens: reserve })?.text === "0% until auto-compact", "Opus 5.5 keeps the until-auto-compact wording");
	check(contextLow({ tokens: null, contextWindow: window }, haiku, settings) === null && contextLow(undefined, haiku, settings) === null, "no usage yet = no row");
	check(noticeRow("10% until auto-compact", 132, (t) => t) === " ".repeat(108) + "10% until auto-compact", "right-aligned two columns in, like claude-keys' Esc notice and Claude's own row (measured indent 108 at 132 columns)");
	check(noticeRow("x", 132, (t) => `[${t}]`)[131] === "]", "paint wraps the text without shifting the margin");

	check(marginWithNotice([""], ["n"]).join("|") === "n" && marginWithNotice(["[2m [22m"], []).length === 1 && marginWithNotice(["tip"], ["n"]).join("|") === "tip|n", "the notice takes the blank row above the prompt box (Claude 2.1.332, m15-context-used)");

	console.log("claude-context selftest OK");
}
