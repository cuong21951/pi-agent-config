import datetime, json, os, sys, uuid

HERE = os.path.dirname(os.path.abspath(__file__))
FIXTURE = os.path.join(HERE, "..", "m6g")
BIG = "python -c \"for i in range(300): print('line %05d ' % i + 'x' * 70)\""


def session(name, turns):
    entries = [{"type": "session", "version": 3, "id": str(uuid.uuid4()), "timestamp": "2026-09-29T10:00:00.000Z", "cwd": FIXTURE}]
    parent, clock = None, 1790650000000
    for prompt, replies in turns:
        steps = [{"role": "user", "content": [{"type": "text", "text": prompt}]}]
        for reply in replies:
            usage = {"input": 10, "output": 5}
            pace = 0
            content = []
            for part in reply:
                if isinstance(part, dict):
                    pace = part.pop("_pace", 0)
                    usage = part
                elif isinstance(part, str):
                    content.append({"type": "text", "text": part})
                else:
                    content.append({"type": "toolCall", "id": "toolu_" + uuid.uuid4().hex[:24], "name": part[0], "arguments": part[1]})
            steps.append({"role": "assistant", "content": content, "stopReason": "toolUse" if any(not isinstance(p, (str, dict)) for p in reply) else "stop", "usage": usage, "_pace": pace})
        for message in steps:
            clock += 200
            eid = uuid.uuid4().hex[:8]
            message["timestamp"] = clock
            done = clock + message.pop("_pace", 0)
            stamp = datetime.datetime.fromtimestamp(done / 1000, datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            entries.append({"type": "message", "id": eid, "parentId": parent, "timestamp": stamp, "message": message})
            parent = eid
    with open(os.path.join(HERE, f"{name}.jsonl"), "w", encoding="utf-8", newline="\n") as f:
        for e in entries:
            f.write(json.dumps(e) + "\n")


session("compact", [
    ("M15 compact run.", [
        [("read", {"path": "src/util.ts"})],
        [("read", {"path": "src/app.ts"})],
        [("bash", {"command": BIG, "description": "Print numbered lines"})],
        ["compactready", {"input": 60000, "output": 5}],
    ]),
    ("M15 after compact.", [["aftercompact", {"input": 20000, "output": 5}]]),
])


BANG_KEYS = ["fa3", "fa4", "fa5", "fa6", "fa12", "fw4", "fw5", "feA", "fmx", "fv", "fz1", "fz2", "fz3", "fplain"]
session("bangfold", [("M15 bang fold run.", [["ready"]])] + [(key, [[f"seen-{key}"]]) for key in BANG_KEYS])


LEVELS = [("lvla", 100000), ("lvlb", 130000), ("lvlc", 140000), ("lvld", 145000), ("lvle", 150000), ("lvlf", 155000), ("lvlg", 160000), ("lvlh", 165000), ("lvli", 170000), ("lvlj", 175000), ("lvlk", 180000), ("lvll", 190000)]
session("ctxladder", [(key, [[f"seen-{key}", {"input": tokens, "output": 5}]]) for key, tokens in LEVELS])


EDGES = [("lvla", 146994), ("lvlb", 146995), ("lvlc", 146996), ("lvld", 147500)]
session("ctxedge", [(key, [[f"seen-{key}", {"input": tokens, "output": 5}]]) for key, tokens in EDGES])


USED = [("lvla", 140000), ("lvlb", 146994), ("lvlc", 146995), ("lvld", 150000), ("lvle", 190000)]
session("ctxused", [(key, [[f"seen-{key}", {"input": tokens, "output": 5}]]) for key, tokens in USED])
