#!/usr/bin/env python3
"""Sanitize an exported n8n workflow before publishing it.

Usage (PowerShell or any shell):
  python sanitize_n8n_workflow.py raw.json clean.json ^
      --replace "n8n.yourdomain.com=n8n.example.com" ^
      --replace "your-site.vercel.app=your-site.example.com" ^
      --watch yourname --watch yoursurname

What it does:
  - keeps only name, nodes, connections and settings (drops pinData, ids, static data)
  - replaces every credential with an empty placeholder (type is kept)
  - resets webhook paths, workflow IDs, Slack channel names and error workflow
  - redacts known token formats, booking links, Slack IDs and email addresses
  - applies your own --replace OLD=NEW pairs first
  - scans the result and warns about anything that still looks private

Always read the output file yourself before you commit it.
"""
import argparse
import json
import re
import sys
from pathlib import Path

PATTERNS = [
    ("Slack token", r"xox[abprs]-[A-Za-z0-9-]{10,}", "REDACTED_SLACK_TOKEN"),
    ("API key (gsk/sk)", r"\b(?:gsk|sk)[-_][A-Za-z0-9_-]{20,}", "REDACTED_API_KEY"),
    ("HubSpot token", r"\bpat-[a-z0-9]{2,5}-[0-9a-f-]{20,}", "REDACTED_HUBSPOT_TOKEN"),
    ("Google client secret", r"GOCSPX-[A-Za-z0-9_-]{10,}", "REDACTED_GOOGLE_SECRET"),
    ("Google API key", r"AIza[0-9A-Za-z_-]{30,}", "REDACTED_GOOGLE_KEY"),
    ("Bearer token", r"Bearer\s+[A-Za-z0-9._~+/=-]{20,}", "Bearer REDACTED"),
    ("Booking link", r"https://meetings[-a-z0-9]*\.hubspot\.com/[^\s\"'\\)<>]+", "https://example.com/book-a-call"),
    ("Slack ID", r"\b[CGDU](?=[A-Z0-9]*\d)[A-Z0-9]{8,11}\b", "SLACK_ID_PLACEHOLDER"),
    ("Email address", r"[A-Za-z0-9._%+-]+@(?!example\.(?:com|org)\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "user@example.com"),
]
COMPILED = [(n, re.compile(rx), new) for n, rx, new in PATTERNS]

SUSPECT = [
    re.compile(r"(?i)\b(secret|password|passwd|api[_-]?key|token)\b\s*[:=]\s*['\"]?[A-Za-z0-9_\-./+=]{12,}"),
    re.compile(r"\b[A-Za-z0-9_-]{40,}\b"),
]

NODE_KEYS = [
    "id", "name", "type", "typeVersion", "position", "parameters", "disabled",
    "notes", "notesInFlow", "onError", "retryOnFail", "maxTries",
    "waitBetweenTries", "alwaysOutputData", "executeOnce", "continueOnFail",
]


def walk(obj, fn, path=""):
    if isinstance(obj, dict):
        return {k: walk(v, fn, f"{path}.{k}" if path else k) for k, v in obj.items()}
    if isinstance(obj, list):
        return [walk(v, fn, f"{path}[{i}]") for i, v in enumerate(obj)]
    if isinstance(obj, str):
        return fn(obj, path)
    return obj


def scrub_keys(obj):
    if isinstance(obj, dict):
        for k in list(obj):
            v = obj[k]
            if k in ("cachedResultName", "cachedResultUrl"):
                obj[k] = ""
            elif k == "workflowId" and isinstance(v, dict) and "value" in v:
                v["value"] = "REPLACE_WITH_WORKFLOW_ID"
            elif k == "workflowId" and isinstance(v, str):
                obj[k] = "REPLACE_WITH_WORKFLOW_ID"
            else:
                scrub_keys(v)
    elif isinstance(obj, list):
        for v in obj:
            scrub_keys(v)


def clean_node(node):
    out = {k: node[k] for k in NODE_KEYS if k in node}
    creds = node.get("credentials") or {}
    if creds:
        out["credentials"] = {t: {"id": "", "name": f"Your {t} credential"} for t in creds}
    if str(node.get("type", "")).endswith(".webhook"):
        out.setdefault("parameters", {})["path"] = "lead-intake"
    return out


def main():
    ap = argparse.ArgumentParser(description="Sanitize an n8n workflow export.")
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--replace", action="append", default=[], metavar="OLD=NEW")
    ap.add_argument("--watch", action="append", default=[], metavar="TEXT",
                    help="warn if this text (case-insensitive) is still present")
    args = ap.parse_args()

    raw = json.loads(Path(args.input).read_text(encoding="utf-8"))
    wf = raw[0] if isinstance(raw, list) else raw

    repl = []
    for pair in args.replace:
        if "=" not in pair:
            sys.exit(f"Bad --replace value (use OLD=NEW): {pair}")
        old, new = pair.split("=", 1)
        repl.append((old, new))

    settings = dict(wf.get("settings") or {})
    had_error_wf = settings.pop("errorWorkflow", None)

    clean = {
        "name": wf.get("name", "Workflow"),
        "nodes": [clean_node(n) for n in wf.get("nodes", [])],
        "connections": wf.get("connections", {}),
        "settings": settings,
        "active": False,
        "pinData": {},
    }
    scrub_keys(clean)

    counts = {}

    def bump(name):
        counts[name] = counts.get(name, 0) + 1

    def sanitize(s, path):
        for old, new in repl:
            if old and old in s:
                s = s.replace(old, new)
                bump("your --replace pairs")
        for name, rx, new in COMPILED:
            s = rx.sub(lambda m, name=name, new=new: (bump(name), new)[1], s)
        return s

    clean = walk(clean, sanitize)

    warnings = []

    def scan(s, path):
        for rx in SUSPECT:
            m = rx.search(s)
            if m:
                warnings.append(f"{path}: looks like a secret or long token ({m.group(0)[:12]}...)")
                break
        low = s.lower()
        for w in args.watch:
            if w.lower() in low:
                warnings.append(f"{path}: still contains '{w}'")
        return s

    walk(clean, scan)

    Path(args.output).write_text(json.dumps(clean, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"Wrote {args.output}")
    print("Replaced:")
    for k, v in sorted(counts.items()):
        print(f"  {k}: {v}")
    if not counts:
        print("  nothing matched")
    if had_error_wf:
        print("Note: the error workflow setting was removed. Set it again after you import.")
    if warnings:
        print("\nCheck these before publishing:")
        for w in warnings:
            print("  - " + w)
        sys.exit(1)
    print("\nNo leftovers found by the scan. Still read the file yourself before you commit it.")


if __name__ == "__main__":
    main()
