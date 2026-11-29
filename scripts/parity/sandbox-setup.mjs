import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const VERSION = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(VERSION ?? "")) throw new Error("usage: node scripts/parity/sandbox-setup.mjs <claude version>");

const HOME = os.homedir();
const LIVE = path.join(HOME, ".pi", "agent");
const ROOT = path.join(HOME, ".pi", "sandbox");
const AGENT = path.join(ROOT, "agent");
const INSTALL = path.join(ROOT, "pi-install");
const CONFIG = path.join(ROOT, "claude-config");
const CLAUDE = path.join(ROOT, `claude-${VERSION}.exe`);
const PACKAGE = "@earendil-works/pi-coding-agent";
const VOLTA = path.join(process.env.LOCALAPPDATA, "Volta", "tools", "image", "packages", PACKAGE, "node_modules", PACKAGE);

const slash = (file) => file.replaceAll("\\", "/");
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const copyOnce = (from, to) => {
	if (existsSync(from) && !existsSync(to)) cpSync(from, to, { recursive: true });
};

function agentFolder() {
	if (!existsSync(AGENT)) throw new Error(`clone the repo into ${AGENT} first`);
	for (const name of ["npm/node_modules", "npm/package-lock.json", "node_modules", "git", "bin"]) copyOnce(path.join(LIVE, name), path.join(AGENT, name));
	for (const name of ["auth.json", "models-store.json", "trust.json"]) cpSync(path.join(LIVE, name), path.join(AGENT, name));
	const settings = readFileSync(path.join(LIVE, "settings.json"), "utf8");
	writeFileSync(path.join(AGENT, "settings.json"), settings.replaceAll(slash(LIVE), slash(AGENT)).replaceAll(slash(path.join(process.env.APPDATA, "npm/node_modules", PACKAGE)), slash(INSTALL)));
	execFileSync("git", ["update-index", "--skip-worktree", "settings.json"], { cwd: AGENT });
}

function claudeConfig() {
	mkdirSync(CONFIG, { recursive: true });
	cpSync(path.join(AGENT, "scripts", "parity", "statusline.mjs"), path.join(CONFIG, "statusline.mjs"));
	const live = readJson(path.join(HOME, ".claude", "settings.json"));
	writeJson(path.join(CONFIG, "settings.json"), {
		hooks: { PreToolUse: live.hooks?.PreToolUse ?? [] },
		statusLine: { type: "command", command: `node ${slash(path.join(CONFIG, "statusline.mjs"))}` },
		theme: live.theme,
		tui: "fullscreen",
		skipDangerousModePermissionPrompt: true,
		claudeMdExcludes: [slash(path.join(HOME, ".claude", "CLAUDE.md"))],
	});
	copyOnce(path.join(HOME, ".claude", "skills"), path.join(CONFIG, "skills"));
	const account = path.join(CONFIG, ".claude.json");
	const { projects: _projects, mcpServers: _servers, oauthAccount: _account, ...flags } = readJson(path.join(HOME, ".claude.json"));
	const projects = Object.fromEntries([HOME, path.join(process.env.TEMP, "pi-parity"), path.join(process.env.TEMP, "pp")].map((dir) => [slash(dir), { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true }]));
	writeJson(account, { ...flags, hasCompletedOnboarding: true, lastOnboardingVersion: VERSION, lastReleaseNotesSeen: VERSION, bypassPermissionsModeAccepted: true, projects });
}

agentFolder();
copyOnce(VOLTA, INSTALL);
copyOnce(path.join(HOME, ".local", "share", "claude", "versions", VERSION), CLAUDE);
claudeConfig();
writeFileSync(
	path.join(ROOT, "env.sh"),
	[
		`export PI_CODING_AGENT_DIR="${slash(AGENT)}"`,
		`export PI_INSTALL_DIR="${slash(INSTALL)}"`,
		`export PI_CLI="${slash(path.join(INSTALL, "dist", "bundle", "cli.js"))}"`,
		`export PARITY_CLAUDE="${slash(CLAUDE)}"`,
		`export CLAUDE_CONFIG_DIR="${slash(CONFIG)}"`,
		"export PYTHONIOENCODING=utf-8",
		"for name in $(env | grep -oE '^(HERDR_|CLAUDECODE|CLAUDE_CODE_|CLAUDE_PID|CLAUDE_EFFORT)[A-Za-z_]*'); do unset $name; done",
		"",
	].join("\n"),
);
console.log(`sandbox ready in ${ROOT}; source ${slash(path.join(ROOT, "env.sh"))}`);
