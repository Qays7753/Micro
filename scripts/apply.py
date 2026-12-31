"""يرقّع ملفاً بعدة استبدالات؛ كل استبدال مستقل: يطبع الفاشل ويكمل الباقي."""
import sys

def apply(path, pairs):
    s = open(path, encoding="utf-8").read()
    failed = []
    for old, new in pairs:
        if s.count(old) != 1:
            failed.append((old[:70], s.count(old)))
            continue
        s = s.replace(old, new)
    open(path, "w", encoding="utf-8").write(s)
    for f in failed:
        print("FAILED:", path, f)
    return not failed

def addstop(words):
    p = 'src/domain/ask/understanding/lexiconMisc.ts'
    s = open(p, encoding="utf-8").read()
    old = '''    "اكيد",\n  ].join("|"),'''
    lines = "".join(f'    "{w}",\n' for w in words.split("|") if f'"{w}",' not in s)
    assert s.count(old) == 1
    s = s.replace(old, lines + old)
    open(p, "w", encoding="utf-8").write(s)
