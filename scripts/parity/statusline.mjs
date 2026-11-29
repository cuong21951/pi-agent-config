const colour = (code, text) => `\x1b[38;5;${code}m${text}\x1b[0m`;
const contextColour = (percent) => (percent >= 85 ? 167 : percent >= 60 ? 179 : 108);

let raw = "";
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => {
	const input = JSON.parse(raw);
	const percent = input.context_window?.used_percentage;
	const parts = [colour(108, "[PONYTAIL]"), colour(110, input.model.display_name)];
	if (percent != null) parts.push(colour(contextColour(percent), `ctx ${Math.round(percent)}%`));
	process.stdout.write(parts.join(colour(240, " · ")));
});
