import datetime, json, os, uuid

HERE = os.path.dirname(os.path.abspath(__file__))
PARAGRAPH = "The quick brown fox jumps over the lazy dog while the needle stays in the haystack."
TURNS = [
    ("Transcript run one.", ["# Heading one", PARAGRAPH, "- alpha item", "- beta item needle", "- gamma item", "- delta item", "- epsilon item", "- zeta item", "closing one"]),
    ("Second prompt here.", ["## Heading two", PARAGRAPH + " " + PARAGRAPH, "1. first step", "2. second step", "3. third step needle", "closing two"]),
    ("Third prompt here.", ["### Heading three", PARAGRAPH, "line a", "line b", "line c", "line d", "line e", "line f", "line g", "line h", "closing three"]),
    ("Fourth prompt here.", ["Heading four", PARAGRAPH, "alpha", "beta", "gamma", "delta", "epsilon", "closing four"]),
]
entries = [{"type": "session", "version": 3, "id": str(uuid.uuid4()), "timestamp": "2026-11-29T10:00:00.000Z", "cwd": os.path.join(HERE, "..", "m6g")}]
parent, clock = None, 1790650000000
for prompt, lines in TURNS:
    messages = [
        {"role": "user", "content": [{"type": "text", "text": prompt}]},
        {"role": "assistant", "content": [{"type": "text", "text": "\n\n".join(lines)}], "stopReason": "stop", "usage": {"input": 10, "output": 5}},
    ]
    for message in messages:
        clock += 500
        message["timestamp"] = clock
        eid = uuid.uuid4().hex[:8]
        stamp = datetime.datetime.fromtimestamp(clock / 1000, datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        entries.append({"type": "message", "id": eid, "parentId": parent, "timestamp": stamp, "message": message})
        parent = eid
with open(os.path.join(HERE, "transcript.jsonl"), "w", encoding="utf-8", newline="\n") as f:
    for entry in entries:
        f.write(json.dumps(entry) + "\n")


def session(name, turns):
    entries = [{"type": "session", "version": 3, "id": str(uuid.uuid4()), "timestamp": "2026-11-29T10:00:00.000Z", "cwd": os.path.join(HERE, "..", "m6g")}]
    parent, clock = None, 1790650000000
    for prompt, replies in turns:
        messages = [{"role": "user", "content": [{"type": "text", "text": prompt}]}]
        for reply in replies:
            blocks = [{"type": "text", "text": item} if isinstance(item, str) else {"type": "toolCall", "id": "toolu_" + uuid.uuid4().hex[:24], "name": item[0], "arguments": item[1]} for item in reply]
            stop = "toolUse" if any(not isinstance(item, str) for item in reply) else "stop"
            messages.append({"role": "assistant", "content": blocks, "stopReason": stop, "usage": {"input": 10, "output": 5}})
        for message in messages:
            clock += 500
            message["timestamp"] = clock
            eid = uuid.uuid4().hex[:8]
            stamp = datetime.datetime.fromtimestamp(clock / 1000, datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            entries.append({"type": "message", "id": eid, "parentId": parent, "timestamp": stamp, "message": message})
            parent = eid
    with open(os.path.join(HERE, f"{name}.jsonl"), "w", encoding="utf-8", newline=chr(10)) as f:
        for entry in entries:
            f.write(json.dumps(entry) + chr(10))


session("working", [("Working run one.", [[("bash", {"command": "python -c 'import time; time.sleep(10)'", "description": "Pause"})], ["finished"]])])
