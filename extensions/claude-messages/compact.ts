import { readFileSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { Component } from "@earendil-works/pi-tui";
import type { Paint } from "./gutter.ts";

const ELBOW = "  ⎿  ";
const MAX_FILES = 5;

export type CompactResult = { details?: { readFiles?: string[]; modifiedFiles?: string[] } };
export type Reattached = { path: string; lines: number };

export function lineCount(text: string): number {
	if (text === "") return 0;
	return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

function stamped(path: string): { path: string; mtime: number; lines: number } | undefined {
	try {
		const stat = statSync(path);
		return stat.isFile() ? { path, mtime: stat.mtimeMs, lines: lineCount(readFileSync(path, "utf8")) } : undefined;
	} catch {
		return undefined;
	}
}

export function reattached(result: CompactResult, cwd: string): Reattached[] {
	const named = [...(result.details?.readFiles ?? []), ...(result.details?.modifiedFiles ?? [])];
	return [...new Set(named.map((name) => resolve(cwd, name)))]
		.flatMap((path) => stamped(path) ?? [])
		.sort((a, b) => b.mtime - a.mtime)
		.slice(0, MAX_FILES)
		.map((file) => ({ path: relative(cwd, file.path), lines: file.lines }));
}

export function reattachedRows(files: Reattached[], paint: Paint): string[] {
	return files.map((file) => paint("muted", `${ELBOW}Read \x1b[1m${file.path}\x1b[22m (${file.lines} lines)`));
}

export function compactRows(result: CompactResult, cwd: string, paint: Paint): Component[] {
	const rows = reattachedRows(reattached(result, cwd), paint);
	return rows.map((row) => ({ render: () => [row], invalidate() {} }));
}

if (process.env.CLAUDE_MESSAGES_SELFTEST) {
	const check = (ok: boolean, msg: string) => {
		if (!ok) throw new Error(`FAIL: ${msg}`);
		console.log(`ok - ${msg}`);
	};
	const tagged: Paint = (role, text) => `<${role}>${text}</${role}>`;

	check(lineCount("a\nb\nc\n") === 3 && lineCount("a\nb") === 2 && lineCount("") === 0, "a file's line count is its newline-terminated rows, so a trailing newline adds none (util.ts 3, app.ts 9 in Claude's re-attached rows)");
	check(reattachedRows([{ path: "src\\util.ts", lines: 3 }], tagged).join("|") === "<muted>  ⎿  Read \x1b[1msrc\\util.ts\x1b[22m (3 lines)</muted>", "a re-attached file is a grey elbow row, Read, the bold relative path and its line count");
	check(reattached({ details: { readFiles: ["no-such-file-m15d.txt"] } }, process.cwd()).length === 0, "a file that no longer exists is not listed");
}
