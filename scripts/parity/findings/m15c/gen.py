import datetime, json, os, sys, uuid

HERE = os.path.dirname(os.path.abspath(__file__))


SELECTED = sys.argv[1:]


def session(name, turns):
    if SELECTED and name not in SELECTED:
        return
    entries = [{"type": "session", "version": 3, "id": str(uuid.uuid4()), "timestamp": "2026-09-29T10:00:00.000Z", "cwd": HERE}]
    parent, clock = None, 1790650000000
    for prompt, replies in turns:
        steps = [{"role": "user", "content": [{"type": "text", "text": prompt}]}]
        for reply in replies:
            pace = sum(r for r in reply if isinstance(r, int))
            reply = [r for r in reply if not isinstance(r, int)]
            content = [{"type": "text", "text": r} if isinstance(r, str) else {"type": "toolCall", "id": "toolu_" + uuid.uuid4().hex[:24], "name": r[0], "arguments": r[1]} for r in reply]
            steps.append({"role": "assistant", "content": content, "stopReason": "toolUse" if any(not isinstance(r, str) for r in reply) else "stop", "usage": {"input": 10, "output": 5}, "_pace": pace})
        for message in steps:
            clock += 200
            eid = uuid.uuid4().hex[:8]
            message["timestamp"] = clock
            done = clock + message.pop("_pace", 0)
            entries.append({"type": "message", "id": eid, "parentId": parent, "timestamp": datetime.datetime.fromtimestamp(done / 1000, datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"), "message": message})
            parent = eid
    with open(os.path.join(HERE, f"{name}.jsonl"), "w", encoding="utf-8", newline="\n") as f:
        for e in entries:
            f.write(json.dumps(e) + "\n")



def timer(seconds, lines=0):
    prints = f"[print('line', i, flush=True) for i in range({lines})]; " if lines else ""
    return f'python -c "import time; {prints}time.sleep({seconds})"'


session("shells", [
    ("M15 shells run.", [[
        ("bash", {"command": timer(300, 15), "description": "Print and wait", "run_in_background": True}),
        ("bash", {"command": timer(301), "description": "Quiet timer", "run_in_background": True}),
        ("bash", {"command": 'python -c "import time; time.sleep(7); print(\'quick one\')"', "description": "Quick job", "run_in_background": True}),
        ("bash", {"command": 'python -c "import sys, time; print(\'boom\', flush=True); time.sleep(9); sys.exit(3)"', "description": "Failing job", "run_in_background": True}),
        ("bash", {"command": 'python -c "import time; [print(\'x\' * 70, i, flush=True) for i in range(400)]; time.sleep(302)"', "description": "Big output", "run_in_background": True}),
    ], ["started"], ["n1"], ["n2"], ["n3"], ["n4"], ["n5"], ["n6"], ["n7"], ["n8"]]),
])
session("shellmix", [
    ("M15 shellmix run.", [[
        ("bash", {"command": timer(300, 15), "description": "Print and wait", "run_in_background": True}),
        ("Agent", {"description": "Sleep briefly", "subagent_type": "general-purpose", "prompt": "M15-SUB-MX: run the long timer, then reply with the word mxreport.", "run_in_background": True}),
    ], ["started"], ["n1"], ["n2"], ["n3"], ["n4"]]),
    ("M15-SUB-MX: run the long timer, then reply with the word mxreport.", [[("bash", {"command": timer(30), "description": "Long timer"})], ["mxreport"]]),
])
session("agents2", [
    ("M15 agents run.", [[
        ("Agent", {"description": "Long sleeper", "subagent_type": "general-purpose", "prompt": "M15-SUB-AX: run the long timer, then reply with the word axreport.", "run_in_background": True}),
        ("Agent", {"description": "Quick check", "subagent_type": "general-purpose", "prompt": "M15-SUB-AY: reply with the word ayreport.", "run_in_background": True}),
    ], ["started"], ["n1"], ["n2"], ["n3"], ["n4"]]),
    ("M15-SUB-AX: run the long timer, then reply with the word axreport.", [[("bash", {"command": timer(40), "description": "Long timer"})], ["axreport"]]),
    ("M15-SUB-AY: reply with the word ayreport.", [["ayreport", 1000]]),
])
