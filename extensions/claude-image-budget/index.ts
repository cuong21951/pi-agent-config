import { resizeImage, type ExtensionAPI, type ImageContent } from "@earendil-works/pi-coding-agent";

// ponytail: Claude Code shrinks every image to <=1568px and keeps request bodies small; pi only resizes
// above 2000px/4.5MB, so a run of 1616px VM screenshots (~2.7MB base64 each) hit Copilot's 413 at ~37MB.
// Shrink each image once when it enters history, and send only the newest KEEP images; older ones become
// a text stub in the request (the session file keeps them). Raise KEEP if the model needs more visual history.
const MAX_SIDE = 1568;
const MAX_BYTES = 400 * 1024;
const KEEP = 8;

type Part = { type: string };
type Msg = { role: string; content?: string | Part[] };

const isImage = (p: Part): p is ImageContent & Part => p.type === "image";

const imageCount = (m: Msg) => (Array.isArray(m.content) ? m.content.filter(isImage).length : 0);

export function keepNewestImages<T extends Msg>(messages: T[], keep: number): T[] {
	if (messages.reduce((n, m) => n + imageCount(m), 0) <= keep) return messages;
	let seen = 0;
	return messages
		.slice()
		.reverse()
		.map((m) => {
			if (!imageCount(m)) return m;
			const content = m.content
				.slice()
				.reverse()
				.map((p) => (isImage(p) && ++seen > keep ? { type: "text", text: "[older image omitted to keep the request small]" } : p))
				.reverse();
			return { ...m, content };
		})
		.reverse();
}

async function shrink(image: ImageContent): Promise<ImageContent> {
	const resized = await resizeImage(Buffer.from(image.data, "base64"), image.mimeType, { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE, maxBytes: MAX_BYTES });
	return resized ? { type: "image", data: resized.data, mimeType: resized.mimeType } : image;
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_result", async (event) => {
		if (!event.content.some(isImage)) return;
		return { content: await Promise.all(event.content.map((p) => (isImage(p) ? shrink(p) : p))) };
	});

	pi.on("context", (event) => ({ messages: keepNewestImages(event.messages, KEEP) }));
}

if (process.env.CLAUDE_IMAGE_BUDGET_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const img = (d: string) => ({ type: "image", data: d, mimeType: "image/png" });
	const msgs: Msg[] = [
		{ role: "user", content: "hi" },
		{ role: "toolResult", content: [{ type: "text", text: "a" }, img("1")] },
		{ role: "toolResult", content: [img("2"), img("3")] },
		{ role: "user", content: [{ type: "text", text: "b" }, img("4")] },
	];
	const out = keepNewestImages(msgs, 2);
	const kinds = out.map((m) => (Array.isArray(m.content) ? m.content.map((p) => (isImage(p) ? (p as any).data : "t")).join("") : "s"));
	check(kinds.join("|") === "s|tt|t3|t4", `keeps newest 2 images, got ${kinds.join("|")}`);
	check(out[2].content !== msgs[2].content && (msgs[2].content as Part[])[0].type === "image", "input messages are not mutated");
	check(keepNewestImages(msgs, 10) === msgs, "under budget returns the input untouched");
}
