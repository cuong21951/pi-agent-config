import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { buildSessionContext, convertToLlm, type ExtensionAPI, type ExtensionContext, serializeConversation, type SessionEntry } from "@earendil-works/pi-coding-agent";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { viewingRows } from "../claude-tasks/index.ts";
import { dynamic } from "../claude-tools/rows.ts";
import { backgroundAgentCount } from "../claude-working/index.ts";
const PROMPT =
	"The user stepped away and is coming back. Recap in under 40 words, 1-2 plain sentences, no markdown. Lead with the overall goal and current task, then the one next action. Skip root-cause narrative, fix internals, secondary to-dos, and em-dash tangents.";
const LANGUAGE = "Write in the language the user writes in.";
const IDLE_MS = 180_000;
const BLUR_MS = 2000;
const MIN_USER_TURNS = 3;
const MIN_USER_TURNS_SINCE_RECAP = 2;
const MAX_FAILURES = 3;
const HINTED_RECAPS = 3;
const MAX_CHARS = 400;
const HINT = " (turn off recaps with /recap off)";
const ENTRY = "claude-recap";
const NOTHING_YET = "Nothing to recap yet — send a message first.";
const FAILED = "Couldn't generate a recap.";
const GOAL_CHARS = 2000;
const TAIL_CHARS = 24_000;
const MAX_TOKENS = 1000;

const FOCUS_EVENT = /\x1b\[([IO])/g;

type ModelLike = { provider: string; id: string; cost?: { input?: number } };
type Focus = "unknown" | "focused" | "blurred";
export type Gate = { focus: Focus; idle: boolean; draft: string; pendingAgents: number; failures: number; entries: Pick<SessionEntry, "type">[] };

export function focusAfter(chunk: string, focus: Focus): Focus {
	const last = [...chunk.matchAll(FOCUS_EVENT)].at(-1);
	if (!last) return focus;
	return last[1] === "I" ? "focused" : "blurred";
}

export function waitMs(now: number, turnEndedAt: number, blurredAt: number): number {
	return Math.max(0, IDLE_MS - (now - turnEndedAt), BLUR_MS - (now - blurredAt));
}

function isUser(entry: any): boolean {
	return entry.type === "message" && entry.message.role === "user";
}

function isRecap(entry: any): boolean {
	return entry.type === "custom" && entry.customType === ENTRY;
}

export function enoughTurns(entries: Pick<SessionEntry, "type">[]): boolean {
	if (entries.filter(isUser).length < MIN_USER_TURNS) return false;
	const lastRecap = entries.findLastIndex(isRecap);
	return lastRecap === -1 || entries.slice(lastRecap + 1).filter(isUser).length >= MIN_USER_TURNS_SINCE_RECAP;
}

export function allowed(gate: Gate): boolean {
	return gate.focus === "blurred" && gate.idle && gate.draft === "" && gate.pendingAgents === 0 && gate.failures < MAX_FAILURES && enoughTurns(gate.entries);
}
export function recapModel<M extends ModelLike>(current: M, scoped: readonly M[]): M {
	const price = (model: M) => model.cost?.input ?? Number.POSITIVE_INFINITY;
	return scoped.filter((model) => model.provider === current.provider).reduce((best, model) => (price(model) < price(best) ? model : best), current);
}

export function excerpt(conversation: string): string {
	if (conversation.length <= GOAL_CHARS + TAIL_CHARS) return conversation;
	return `${conversation.slice(0, GOAL_CHARS)}\n\n[…]\n\n${conversation.slice(-TAIL_CHARS)}`;
}

export function cap(text: string): string {
	const oneLine = text.replace(/\s+/g, " ").trim();
	return oneLine.length <= MAX_CHARS ? oneLine : `${oneLine.slice(0, MAX_CHARS - 1)}…`;
}

export function recapRows(text: string, width: number, paint: (text: string) => string): string[] {
	const styled = `\x1b[1mrecap: \x1b[22m\x1b[3m${text}\x1b[23m`;
	return wrapTextWithAnsi(styled, Math.max(1, width - 2)).map((row, i) => paint(`${i === 0 ? "※ " : "  "}${row}`));
}

export function commandRows(text: string, width: number, paint: (text: string) => string): string[] {
	return [viewingRows("/recap")[0]!, ...wrapTextWithAnsi(text, Math.max(1, width - 5)).map((row, i) => `${i === 0 ? paint("  ⎿ \u00a0") : "     "}${row}`)];
}

function configFile(): string {
	return path.join(process.env.PI_CODING_AGENT_DIR ?? path.join(os.homedir(), ".pi", "agent"), "recap.json");
}

function loadEnabled(): boolean {
	try {
		return JSON.parse(fs.readFileSync(configFile(), "utf-8")).enabled !== false;
	} catch {
		return true;
	}
}

async function generate(ctx: ExtensionContext, entries: SessionEntry[], signal: AbortSignal): Promise<string> {
	const { messages } = buildSessionContext(entries);
	const conversation = excerpt(serializeConversation(convertToLlm(messages)));
	const model = recapModel(ctx.model!, ctx.scopedModels.map((scoped) => scoped.model));
	const content = [{ type: "text" as const, text: `<conversation>\n${conversation}\n</conversation>\n\n${PROMPT} ${LANGUAGE}` }];
	const reply = await ctx.modelRegistry.complete(model, { messages: [{ role: "user", content, timestamp: Date.now() }] }, { signal, maxTokens: MAX_TOKENS, cacheRetention: "none" });
	if (reply.stopReason === "error" || reply.stopReason === "aborted") throw new Error(reply.errorMessage ?? reply.stopReason);
	return cap(reply.content.map((part) => (part.type === "text" ? part.text : "")).join(""));
}

export default function (pi: ExtensionAPI) {
	let ctx: ExtensionContext | undefined;
	let enabled = loadEnabled();
	let focus: Focus = "unknown";
	let blurredAt = 0;
	let turnEndedAt: number | null = null;
	let failures = 0;
	let shown = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let inFlight: AbortController | undefined;

	const cancel = () => {
		clearTimeout(timer);
		inFlight?.abort();
		inFlight = undefined;
	};

	const recapNow = async (current: ExtensionContext, suffix: string, typed: boolean): Promise<"ok" | "failed" | "aborted"> => {
		cancel();
		const controller = new AbortController();
		inFlight = controller;
		try {
			const text = await generate(current, current.sessionManager.getBranch(), controller.signal);
			if (controller.signal.aborted) return "aborted";
			if (text === "") return "failed";
			pi.appendEntry(ENTRY, { text: text + suffix, typed });
			return "ok";
		} catch {
			return controller.signal.aborted ? "aborted" : "failed";
		} finally {
			if (inFlight === controller) inFlight = undefined;
		}
	};

	const fire = async () => {
		if (!ctx?.model) return;
		const gate: Gate = {
			focus,
			idle: ctx.isIdle(),
			draft: ctx.ui.getEditorText(),
			pendingAgents: backgroundAgentCount(),
			failures,
			entries: ctx.sessionManager.getBranch(),
		};
		if (!allowed(gate)) return;
		const outcome = await recapNow(ctx, shown < HINTED_RECAPS ? HINT : "", false);
		if (outcome === "ok") shown++;
		if (outcome === "failed") failures++;
	};

	const schedule = () => {
		clearTimeout(timer);
		if (!enabled || focus !== "blurred" || turnEndedAt === null) return;
		timer = setTimeout(fire, waitMs(Date.now(), turnEndedAt, blurredAt));
		timer.unref?.();
	};
	const onStdin = (chunk: Buffer | string) => {
		const next = focusAfter(chunk.toString(), focus);
		if (next === focus) return;
		focus = next;
		if (focus === "focused") return cancel();
		blurredAt = Date.now();
		schedule();
	};

	pi.registerEntryRenderer(ENTRY, (entry, _options, theme) => {
		const { text, typed } = entry.data as { text: string; typed?: boolean };
		const rows = typed ? commandRows : recapRows;
		return dynamic((width) => rows(text, width, (row) => theme.fg("muted", row)));
	});

	pi.registerCommand("recap", {
		description: "Generate a one-line session recap now",
		handler: async (args, commandCtx) => {
			const choice = args.trim();
			if (choice === "on" || choice === "off") {
				enabled = choice === "on";
				fs.writeFileSync(configFile(), `${JSON.stringify({ enabled })}\n`);
				if (enabled) schedule();
				else cancel();
				return commandCtx.ui.notify(`Automatic recaps ${choice}`, "info");
			}
			if (!commandCtx.model || !commandCtx.sessionManager.getBranch().some(isUser)) return commandCtx.ui.notify(NOTHING_YET, "info");
			if ((await recapNow(commandCtx, "", true)) === "failed") commandCtx.ui.notify(FAILED, "error");
		},
	});

	pi.on("session_start", (_event, startCtx) => {
		if (startCtx.mode !== "tui") return;
		ctx = startCtx;
		turnEndedAt = null;
		process.stdin.off("data", onStdin);
		process.stdin.on("data", onStdin);
	});

	pi.on("agent_start", () => {
		cancel();
		turnEndedAt = null;
		failures = 0;
	});

	pi.on("agent_settled", () => {
		turnEndedAt = Date.now();
		schedule();
	});

	pi.on("session_shutdown", () => {
		cancel();
		ctx = undefined;
		process.stdin.off("data", onStdin);
	});
}

if (process.env.CLAUDE_RECAP_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const user = { type: "message", message: { role: "user" } } as any;
	const reply = { type: "message", message: { role: "assistant" } } as any;
	const recap = { type: "custom", customType: ENTRY } as any;
	const three = [user, reply, user, reply, user, reply];
	check(focusAfter("\x1b[O", "unknown") === "blurred" && focusAfter("\x1b[I", "blurred") === "focused", "focus follows the terminal's reports");
	check(focusAfter("x\x1b[O\x1b[I", "blurred") === "focused" && focusAfter("\x1bOA\x1b[A", "focused") === "focused", "last report in a chunk wins, arrow keys are not reports");
	check(waitMs(200_000, 0, 199_500) === 1500 && waitMs(60_000, 0, 10_000) === 120_000 && waitMs(900_000, 0, 10_000) === 0, "waits 3 min after the turn and 2 s after the blur");
	check(!enoughTurns([user, reply, user, reply]) && enoughTurns(three), "needs three user turns");
	check(!enoughTurns([...three, recap, user, reply]) && enoughTurns([...three, recap, user, reply, user]), "needs two user turns since the last recap");
	const open: Gate = { focus: "blurred", idle: true, draft: "", pendingAgents: 0, failures: 0, entries: three };
	check(allowed(open), "fires when away, idle and empty-handed");
	const blockers: Partial<Gate>[] = [{ focus: "unknown" }, { focus: "focused" }, { idle: false }, { draft: "x" }, { pendingAgents: 1 }, { failures: 3 }, { entries: [] }];
	check(blockers.every((blocker) => !allowed({ ...open, ...blocker })), "any one gate blocks it");
	const opus = { provider: "github-copilot", id: "opus", cost: { input: 4 } };
	const haiku = { provider: "github-copilot", id: "haiku", cost: { input: 0.1 } };
	const glm = { provider: "openrouter", id: "glm", cost: { input: 0.05 } };
	check(recapModel(opus, [opus, haiku, glm]) === haiku, "cheapest enabled model of the same provider");
	check(recapModel(opus, [glm]) === opus, "stays on the session model otherwise");
	check(excerpt("short") === "short" && excerpt("g".repeat(5000) + "t".repeat(30_000)).length < GOAL_CHARS + TAIL_CHARS + 20, "long conversations keep the goal and the tail");
	check(cap(" a\n b ") === "a b" && cap("x".repeat(500)).length === MAX_CHARS, "one line, 400 characters");
	const rows = recapRows("one two three four five six", 20, (row) => row).map((row) => row.replace(/\x1b\[[0-9;]*m/g, ""));
	check(rows[0].startsWith("※ recap: one") && rows.length > 1 && rows.slice(1).every((row) => row.startsWith("  ")), "wraps under the glyph");
	const typed = commandRows("one two three", 14, (row) => `<${row}>`);
	check(typed[0]!.includes("/recap") && typed[1] === "<  ⎿ \u00a0>one two" && typed[2] === "     three", "a typed /recap is a command row with the text under its elbow (Claude 2.1.332, m14b-recap)");
}
