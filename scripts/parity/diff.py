import argparse, difflib, glob, json, os, re, sys

ap = argparse.ArgumentParser(description="Compare the Claude Code and pi captures of a parity run (final screen and every snapshot).")
ap.add_argument("--out", default=os.path.join(os.environ["TEMP"], "pi-parity", "out"))
a = ap.parse_args()

PLACEHOLDER = re.compile(r'^❯\s+Try "(?:fix lint errors|fix typecheck errors|how does \S+ work\?|refactor \S+|how do I log an error\?|edit \S+ to(?:\.\.\.|…)|write a test for \S+|create a util logging\.py that(?:\.\.\.|…))"$')

AGENT_PLACEHOLDER = re.compile(r"^❯\s+Message @\S+…$")

VOLATILE = [
    (PLACEHOLDER, '❯ Try "<example>"'),
    (re.compile(r"✻ \S+ for .*?· done .*$"), "✻ <verb> for <time> · done <clock>"),
    (re.compile(r"^[·✢*✶✻✽] [^…]+…"), "<spinner> <verb>…"),
    (DURATION := re.compile(r"\b(?:\d+d )?(?:\d+h )?(?:\d+m )?\d+(?:\.\d+)?m?s\b"), "<n>s"),
    (re.compile(r"↓ \d+(?:\.\d+)?k? tokens"), "↓ <n> tokens"),
    (re.compile(r"(?<=\S) {2,}(?=<n>s · ↓ <n> tokens$)"), "  "),
    (re.compile(r"(?<= · )\d+(?:\.\d+)?k? tokens · \d+ tools?(?= · )"), "<n> tokens · <n> tools"),
    (re.compile(r"^(<spinner> <verb>…)(?: \(.*\))?$"), r"\1 <status>"),
    (re.compile(r"\b\d{2}:\d{2} [AP]M(?= \S+$)"), "<clock>"),
    (re.compile(r"\ba[0-9a-f]{16}\b"), "<agent-id>"),
    (re.compile(r"(?<=Resuming agent )a[0-9a-f]{6}\b"), "<agent-id7>"),
    (re.compile(r"^(  (?:Version|Session name|Session ID|Session kind|cwd|Model|MCP servers|Setting sources):) +"), r"\1 "),
    (re.compile(r"^(  Version:) \S+$"), r"\1 <version>"),
    (re.compile(r"^(  Session ID:) [0-9a-f-]{36}$"), r"\1 <session-id>"),
    (re.compile(r"^(  Model:) .+$"), r"\1 <model>"),
    (GRID := re.compile(r"^( *)(?:[⛁⛀⛶⛝] ){9}[⛁⛀⛶⛝]"), r"\1<grid>"),
    (re.compile(r"^(.*?)\d[\d.]*k?(/\d+k tokens \()\d+(%\)$)"), r"\1<n>\2<p>\3"),
    (re.compile(r"(: )\d[\d.]*k?( \()<?\d+(?:\.\d)?(%\)$)"), r"\1<n>\2<p>\3"),
    (re.compile(r"^(  claude-[\w-]+: +)\d+ input, \d+ output, "), r"\1<n> input, <n> output, "),
    (re.compile(r"^((?:  Estimated cost: |  claude-[\w-]+: ).*)\$0\.0\d{3}(?=\)?$)"), r"\1$<cost>"),
    (re.compile(r"^( +)\d+ memory files? · \d+ skills?$"), r"\1<n> memory files · <n> skills"),
    (re.compile(r"(Free space: )\d[\d.]*k?( \()\d+\.\d(%\)$)"), r"\1<n>\2<p>\3"),
    (re.compile(r"(└ )\d+( (?:files?|skills?|tools?) · )\d[\d.]*k?( tokens$)"), r"\1<n>\2<n>\3"),
    (re.compile(r"(?<=<grid>   )(?![⛁⛶⛝<]|Estimated)\S.*$"), "<model>"),
]

BLINK = re.compile(r"^[● ] (?=[^\s⎿].*(?:…| · (?:\d+[hm] )*\d+s)$)")

GLUED = ("tool gap: Claude draws the SendMessage result row directly under the previous tool block, pi keeps its one-row gap between tool rows",
         re.compile(r"^  ⎿[  ]{2}(?:Message queued for delivery to |Resuming agent )"))


EXCEPTIONS = [
    ("status-line meters: Claude's subscription meters vs pi's provider balances",
     re.compile(r"(?: · [A-Z][\w .]* █+ \d+%(?: ↻ \S+)?)+…?$"), re.compile(r"(?:(?: · [a-z][\w-]* \$\d+(?:\.\d+)?)+(?: · [a-z][\w-]*(?: \$\d*(?:\.\d*)?)?…)?|(?: · [a-z][\w-]*…))$")),
    ("agents view count: other Claude Code sessions on this machine (`← for agents` when there are none)",
     re.compile(r" · ← (?:\d+ ?a?g?e?n?t?s?|f?o?r? ?a?g?e?n?t?s?)…?(?=$| · ↓ to manage$)"), None),
    ("retry cap: Claude's built-in 10 vs Cuong's settings.json retry.maxRetries 3",
     re.compile(r"(?<=· attempt \d)/10$"), re.compile(r"(?<=· attempt \d)/3$")),
    ("plugin update notice: Claude's marketplace auto-update toast; pi has no plugin marketplace",
     re.compile(r"^ +Plugin updated: .* · Run /reload-plugins to apply$"), None),
]

ANYWHERE = [
    ("plan file: each harness keeps its plans in its own folder with a random name (Claude ~/.claude/plans, pi ~/.pi/agent/plans)",
     re.compile(r"[^\s(]*(?:\.claude|claude-config)[\\/]plans[\\/][\w.-]+\.md"), re.compile(r"[^\s(]*\.pi[\\/](?:sandbox[\\/])?agent[\\/]plans[\\/][\w.-]+\.md")),
    ("plugin update notice: Claude's marketplace auto-update toast; pi has no plugin marketplace",
     re.compile(r"(?<=▔) Plugin updated: [^▔]* · Run /reload-plugins to apply (?=▔)"), None),
    ("/mcp tool detail Full name: Claude names a tool mcp__<server>__<tool>; pi registers and calls the same tool as <server>_<tool> (the adapter's toolPrefix \"server\"), which is its real name and the one the model sees",
     re.compile(r"(?<=^  Full name:  )mcp__\w+__\w+$"), re.compile(r"(?<=^  Full name:  )\w+_\w+$")),
]


ROWS = [
    ("spinner tips: Claude's context-aware catalogue of Claude-feature advice, shown by per-user cooldown history",
     re.compile(r"^  ⎿[  ]{2}Tip: "), None, re.compile(r"^ {5}\S")),
    ("out-of-scope model warning: the harness pins Haiku 4.5, which is outside Cuong's enabledModels",
     None, re.compile(r"^ Warning: Agent \".*\" using out-of-scope model "), re.compile(r"^\s*$")),
    ("/status account rows: Claude also lists its cross-session bus address (Peer address), this harness's mock API (Auth token, Anthropic base URL) and Anthropic account services (Managed settings (remote), Organization policy, Auto mode server); pi has no bus, no Anthropic account and no managed settings",
     re.compile(r"^  (?:Peer address|Auth token|Anthropic base URL|Managed settings \(remote\)|Organization policy|Auto mode server):"), None, None),
    ("/status Provider row: pi runs many providers and names the active one, which has no counterpart among Claude's account rows",
     None, re.compile(r"^  Provider:"), None),
    ("/usage Provider balances: Claude's Session block is followed by nothing here (its plan-usage bars need an Anthropic subscription); pi shows its own provider balances in that slot",
     None, re.compile(r"^  Provider balances$"), re.compile(r"^(?:\s*|  (?:no provider balance sources configured|[a-z][\w-]* (?:\$[\d.]+|\?)))$")),
    ("/usage Prompt cache row: Claude tracks its prompt cache per conversation; pi has no prompt-cache tracker",
     re.compile(r"^  Prompt cache \(main\):"), None, None),
]


TIPS_NAME = ROWS[0][0]


def row_exception(text, side):
    for name, claude_row, pi_row, follower in ROWS:
        row = claude_row if side == "claude" else pi_row
        if row and row.search(text):
            return name, follower
    return None, None


def raw(name):
    with open(os.path.join(a.out, f"{name}.json"), encoding="utf-8") as f:
        return json.load(f)


def load(name, side, applied, keep=None):
    lines = raw(name)
    lines = lines[-keep:] if keep else lines
    kept, follower, padded = [], None, False
    for line in lines:
        if follower and follower.search(line["text"]):
            if padded:
                kept.insert(max(0, len(kept) - 1), {"text": "", "runs": []})
            continue
        if side == "pi" and GLUED[1].search(line["text"]) and kept and not kept[-1]["text"].strip():
            kept.pop()
            applied.add(GLUED[0])
        exception, follower = row_exception(line["text"], side)
        padded = exception == TIPS_NAME
        if exception:
            applied.add(exception)
            if padded:
                kept.insert(max(0, len(kept) - 1), {"text": "", "runs": []})
            continue
        kept.append(line)
    return rejoined(without_menu_filler(kept))


PLAN_WRAPS = [
    (re.compile(r"^  ⎿\s{2}Plan saved to:$"), re.compile(r"^     \S+\.md(?: ·(?: /plan(?: to(?: edit)?)?)?)?$")),
    (re.compile(r"^  ⎿\s{2}Plan saved to: \S+\.md(?: ·(?: /plan(?: to)?)?)?$"), re.compile(r"^     (?:· )?(?:(?:/plan )?to )?edit$")),
    (re.compile(r"^   ctrl\+g to edit in \S+ ·$"), re.compile(r"^   \S+\.md$")),
]


def rejoined(lines):
    texts = [line["text"].rstrip() for line in lines]
    at = next((i for i in range(len(lines) - 1) for head, tail in PLAN_WRAPS if head.search(texts[i]) and tail.search(texts[i + 1])), None)
    if at is None:
        return lines
    text = f"{texts[at]} {texts[at + 1].lstrip()}"
    joined = [*lines[:at], {"text": text, "runs": lines[at]["runs"] + lines[at + 1]["runs"]}, *lines[at + 2:]]
    gap = next((i for i in range(1, at) if not texts[i] and not texts[i - 1]), None)
    if gap is not None and "Plan saved" not in text:
        joined.insert(gap, {"text": "", "runs": []})
    return rejoined(joined)


MENU_ROW = re.compile(r"^  (?:❯| ) /[a-z]")


def without_menu_filler(lines):
    menu = next((i for i, line in enumerate(lines) if MENU_ROW.match(line["text"])), None)
    if menu is None:
        return lines
    top = menu
    while top > 0 and not lines[top - 1]["text"].strip():
        top -= 1
    return lines[:top] + lines[menu:]


MENU_INVENTORY = "slash-menu inventory: each harness lists its own commands for a query, so only the rows both menus show are compared; the blank rows above an open menu follow its height and are not compared"
MENU_NAME = re.compile(r"^  (?:❯| ) (/[a-z][\w:.-]*)")
MENU_FOLLOWER = re.compile(r"^ {32}\S")


def menu_block(lines):
    texts = [line["text"].rstrip() for line in lines]
    end = max((i for i in range(len(texts) - 1) if texts[i].startswith("─") and re.match(r"❯\s/", texts[i + 1])), default=0)
    start = end
    while start > 0 and (MENU_NAME.match(texts[start - 1]) or MENU_FOLLOWER.match(texts[start - 1])):
        start -= 1
    return start, end


def menu_names(lines):
    start, end = menu_block(lines)
    return {m.group(1) for line in lines[start:end] if (m := MENU_NAME.match(line["text"]))}


def shared_menu(lines, shared, applied):
    start, end = menu_block(lines)
    kept, keep = [], False
    for line in lines[start:end]:
        name = MENU_NAME.match(line["text"])
        if name:
            keep = name.group(1) in shared
        if keep:
            kept.append(line)
        else:
            applied.add(MENU_INVENTORY)
    return lines[:start] + kept + lines[end:]


def normalise(text, transcript=False):
    text = BLINK.sub("<blink> ", text.rstrip()) if transcript else text.rstrip()
    for pattern, replacement in VOLATILE:
        text = pattern.sub(replacement, text)
    return text


def regions(lines, cut=False):
    texts = [line["text"].rstrip() for line in lines]
    boxed = any(t.startswith("❯") and i > 0 and texts[i - 1].startswith("─") for i, t in enumerate(texts))
    prompt = max((i for i, t in enumerate(texts) if t.strip() == "❯" or PLACEHOLDER.match(t) or AGENT_PLACEHOLDER.match(t)), default=len(texts))
    start = next((i for i, t in enumerate(texts[:prompt]) if re.match(r"^❯ \S", t)), prompt if boxed and not cut else 0)
    start = max((i for i, t in enumerate(texts[:prompt]) if t.startswith("▔")), default=start)
    rule = prompt - 1 if prompt > 0 and texts[prompt - 1].startswith("─") else prompt
    above = max(start, rule - 2)
    end = above
    while end > start and not texts[end - 1].strip():
        end -= 1
    box = next((i for i in range(1, len(texts) - 1) if texts[i].startswith("─") and texts[i + 1].startswith("❯")), None)
    menu_start, menu_end = menu_block(lines)
    above_box = lines[menu_start:menu_end] or (lines[box - 1:box] if box is not None else [])
    return lines[:start], lines[start:end] or above_box, lines[above:]


def gap_above_box(lines):
    texts = [line["text"].rstrip() for line in lines]
    top = max((i for i in range(len(texts) - 1) if texts[i].startswith("─") and texts[i + 1].startswith("❯")), default=None)
    if top is None:
        return None
    blank = 0
    while blank < top and not texts[top - 1 - blank].strip():
        blank += 1
    return blank


def styles(line):
    chars = []
    for fg, bg, bold, text, *flags in line["runs"]:
        italic, dim = (flags + [False, False])[:2]
        chars += [(ch, fg, bg, bool(bold), bool(italic), bool(dim)) for ch in text]
    raw = "".join(c[0] for c in chars)
    folded = {i for m in DURATION.finditer(raw) for i in range(m.start() + 1, m.end())}
    grid = GRID.match(raw)
    if grid:
        folded |= set(range(grid.end()))
    return [c for i, c in enumerate(chars) if c[0].strip() and i not in folded]


def describe(style):
    return f"fg={style[1]} bg={style[2]} bold={style[3]}" + (" italic" if style[4] else "") + (" dim" if style[5] else "")


SPINNER = re.compile(r"^[·✢*✶✻✽] [^…]+…")


def animated(line):
    return len(line["text"].replace(" ", "")) if SPINNER.match(line["text"]) else 0


def blinking(line):
    return 1 if BLINK.match(line["text"]) and line["text"].startswith("●") else 0


def colour_diff(c, p, limit=None):
    if animated(c) and animated(p):
        sc, sp = styles(c)[animated(c):], styles(p)[animated(p):]
    else:
        skip = limit is None
        sc, sp = styles(c)[skip and blinking(c):limit], styles(p)[skip and blinking(p):limit]
    for i, (x, y) in enumerate(zip(sc, sp)):
        if x[1:] != y[1:]:
            return f"char {i} {x[0]!r}: claude {describe(x)} | pi {describe(y)}"
    return None


def excepted(texts, side, applied, exceptions=EXCEPTIONS):
    out = []
    for text in texts:
        for name, claude_pattern, pi_pattern in exceptions:
            pattern = claude_pattern if side == "claude" else pi_pattern
            if pattern and pattern.search(text):
                text = pattern.sub(lambda m: "▔" * len(m.group(0)) if m.string[m.start() - 1:m.start()] == "▔" else "", text)
                applied.add(name)
        out.append(text)
    return out


STATUS_TIMER = "status-line refresh: Claude re-runs its status line command half a second to a second after a reply starts streaming, pi updates its footer on the first streamed event, so a mid-turn snapshot inside that window shows `ctx N%` on one side only"
EARLY_CONTEXT = re.compile(r" · ctx \d+%")


def without_early_context(ct, pt, applied):
    midturn = all(any(text.startswith("<spinner>") for text in side) for side in (ct, pt))
    shown = [any(EARLY_CONTEXT.search(text) for text in side) for side in (ct, pt)]
    early = midturn and shown[0] != shown[1]
    if early:
        applied.add(STATUS_TIMER)
    return [[EARLY_CONTEXT.sub("", text) if early else text for text in side] for side in (ct, pt)]


def compare(claude, pi, applied, footer=False):
    ct = [normalise(l["text"], not footer) for l in claude]
    pt = [normalise(l["text"], not footer) for l in pi]
    before = ct
    ct, pt = excepted(ct, "claude", applied, ANYWHERE), excepted(pt, "pi", applied, ANYWHERE)
    rewritten = {i for i, (x, y) in enumerate(zip(before, ct)) if x != y}
    if footer:
        ct, pt = excepted(ct, "claude", applied), excepted(pt, "pi", applied)
        ct, pt = without_early_context(ct, pt, applied)
    text_diffs, colour_diffs = [], []
    matcher = difflib.SequenceMatcher(a=ct, b=pt, autojunk=False)
    for op, i1, i2, j1, j2 in matcher.get_opcodes():
        if op == "equal":
            for k in range(i2 - i1):
                kept = len(ct[i1 + k].replace(" ", "")) if footer else None
                d = None if i1 + k in rewritten else colour_diff(claude[i1 + k], pi[j1 + k], kept)
                if d and ct[i1 + k].strip():
                    colour_diffs.append(f"`{ct[i1 + k][:90]}` — {d}")
        else:
            text_diffs.append((op, ct[i1:i2], pt[j1:j2]))
    return text_diffs, colour_diffs


RESIZE_SHIFT = "resized while scrolled up: Claude's virtual list lands on its estimate of the row that held the same text, up to three rows above or below it from run to run; pi lands on the row itself"


def without_resize_shift(claude, pi, applied):
    pill = next((i for i, line in enumerate(claude) if "Jump to bottom (ctrl+End)" in line["text"]), None)
    if pill is None or len(claude) != len(pi):
        return pi
    c, p = ([line["text"].rstrip() for line in side[1:pill]] for side in (claude, pi))
    if c == p or not any(c[n:] == p[:-n] or c[:-n] == p[n:] for n in (1, 2, 3)):
        return pi
    applied.add(RESIZE_SHIFT)
    return [pi[0], *claude[1:pill + 1], *pi[pill + 1:]]


MORE_OUTPUT = re.compile(r"^  ⎿\s{2}… more output \((\S+) in all\) saved to ")
MORE_OUTPUT_PATH = "full output file: Claude keeps it in the session's tool-results folder, whose long path wraps onto a second row; pi's is in the temp folder and fits on one"


def without_output_path(claude, pi, applied):
    at = [next((i for i, line in enumerate(side) if MORE_OUTPUT.match(line["text"])), None) for side in (claude, pi)]
    if None in at or at[1] != at[0] + 1 or not re.match(r"^     \S+\.txt$", claude[at[0] + 1]["text"].rstrip()):
        return claude, pi
    sizes = [MORE_OUTPUT.match(side[i]["text"]).group(1) for side, i in zip((claude, pi), at)]
    if sizes[0] != sizes[1]:
        return claude, pi
    applied.add(MORE_OUTPUT_PATH)
    return [*claude[:at[0]], *claude[at[0] + 2:]], [*pi[1:at[1]], *pi[at[1] + 1:]]


snaps = sorted(os.path.basename(p)[len("claude-"):-len(".json")] for p in glob.glob(os.path.join(a.out, "claude-*.json")))
screens = [("final", "claude", "pi")] + [(s, f"claude-{s}", f"pi-{s}") for s in snaps if os.path.exists(os.path.join(a.out, f"pi-{s}.json"))]

checks_path = os.path.join(a.out, "checks.json")
gap = json.load(open(checks_path, encoding="utf-8")).get("gap") if os.path.exists(checks_path) else None
report = ["# pi vs Claude Code parity report", ""]
total = 0
applied = set()
for screen, claude_name, pi_name in screens:
    c_raw, p_raw = raw(claude_name), raw(pi_name)
    viewport = len(c_raw) if len(p_raw) > len(c_raw) else None
    if len(p_raw) != len(c_raw):
        total += 1
        report += [f"## {screen} · scrollback: Claude's capture is {len(c_raw)} rows, pi's {len(p_raw)} (both keep the overflow inside the screen, none in terminal scrollback)", ""]
    if gap is not None:
        gaps = (gap_above_box(c_raw), gap_above_box(p_raw))
        if gaps != (gap, gap):
            total += 1
            report += [f"## {screen} · gap: {gaps[0]} blank row(s) above the prompt box on Claude's side, {gaps[1]} on pi's (the case wants {gap})", ""]
    c_lines, p_lines = load(claude_name, "claude", applied), load(pi_name, "pi", applied, viewport)
    c_lines, p_lines = without_output_path(c_lines, p_lines, applied)
    if screen == "resized-scrolled":
        p_lines = without_resize_shift(c_lines, p_lines, applied)
    c_names, p_names = menu_names(c_lines), menu_names(p_lines)
    shared = c_names & p_names if c_names and p_names else c_names | p_names
    _, c_body, c_foot = regions(shared_menu(c_lines, shared, applied), bool(viewport))
    _, p_body, p_foot = regions(shared_menu(p_lines, shared, applied), bool(viewport))
    for name, c, p in (("Transcript", c_body, p_body), ("Prompt and footer", c_foot, p_foot)):
        text_diffs, colour_diffs = compare(c, p, applied, name == "Prompt and footer")
        total += len(text_diffs) + len(colour_diffs)
        report += [f"## {screen} · {name}: {len(text_diffs)} text hunks, {len(colour_diffs)} colour differences", ""]
        for op, left, right in text_diffs:
            report.append(f"### {op}")
            report.append("```diff")
            report += [f"- {line}" for line in left] + [f"+ {line}" for line in right]
            report.append("```")
        for line in colour_diffs:
            report.append(f"- {line}")
        report.append("")

reqdiff_config = os.path.join(a.out, "reqdiff.json")
if os.path.exists(reqdiff_config) and json.load(open(reqdiff_config, encoding="utf-8")).get("checks"):
    import subprocess
    requests = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "reqdiff.py"), "--out", a.out], capture_output=True, text=True)
    found = re.match(r"(\d+) request differences", requests.stdout.strip())
    total += int(found.group(1)) if found else 1
    reqdiff_report = os.path.join(a.out, "reqdiff.md")
    report += (open(reqdiff_report, encoding="utf-8").read().splitlines() if os.path.exists(reqdiff_report) else [f"## Model-facing requests: reqdiff failed: {requests.stderr.strip()[-300:]}"]) + [""]

if applied:
    report += ["## Accepted exceptions (README ledger, \"Not matched: pi cannot produce\")", ""] + [f"- {name}" for name in sorted(applied)] + [""]
report.insert(1, f"**{total} differences** over {len(screens)} screen(s) (claude = `-`, pi = `+`). Header rows above the first prompt are not compared.")
path = os.path.join(a.out, "report.md")
with open(path, "w", encoding="utf-8") as f:
    f.write("\n".join(report) + "\n")
print(f"{total} differences -> {path}")
sys.exit(0 if total == 0 else 1)
