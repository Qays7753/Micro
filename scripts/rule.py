"""يطبع قاعدة سؤال بأرقامها: python3 -I scripts/rule.py 4,38"""
import sys
src = open("src/domain/ask/understanding/questionRules.ts", encoding="utf-8").read()
for i in [int(x) for x in sys.argv[1].split(",")]:
    pos = 0
    while True:
        at = src.find(f"id: {i},", pos)
        if at < 0:
            break
        start = src.rfind("{", 0, at)
        depth, end = 0, start
        for end in range(start, len(src)):
            depth += src[end] == "{"
            depth -= src[end] == "}"
            if depth == 0:
                break
        pos = end
        print(" ".join(src[start:end + 1].split()))
