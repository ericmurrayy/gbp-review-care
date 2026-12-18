#!/usr/bin/env python3
"""Fail if any public page still links the legacy murrayshq.com/onemode mirror."""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent
LEGACY = "murrayshq.com/onemode"
ALLOWED_HOST = "yesonemode.com"
SKIP_DIRS = {".git", "staging"}

bad = []
files = 0
for p in sorted(ROOT.rglob("*")):
    if not p.is_file() or any(part in SKIP_DIRS for part in p.parts):
        continue
    if p.suffix.lower() not in {".html", ".txt"}:
        continue
    text = p.read_text(encoding="utf-8", errors="ignore")
    if LEGACY in text:
        bad.append(str(p.relative_to(ROOT)))
    if p.suffix.lower() == ".html" and ALLOWED_HOST in text:
        files += 1

if bad:
    print(f"FAIL: {len(bad)} file(s) still link the legacy OneMode mirror:")
    for f in bad:
        print("  " + f)
    sys.exit(1)
print(f"OK: no {LEGACY} links; {files} HTML page(s) link {ALLOWED_HOST}")
