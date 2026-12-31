"""يطبع مجموعة معجمية: python3 -I scripts/grp.py schedule dueToMe"""
import sys, re
for f in ("lexiconTopics.ts", "lexiconWords.ts"):
    src = open("src/domain/ask/understanding/" + f, encoding="utf-8").read()
    for key in sys.argv[1:]:
        m = re.search(r"\b%s: cleanedGroup\(\s*\"([^\"]*)\"" % key, src, re.S)
        if m:
            print(key, "=", m.group(1))
