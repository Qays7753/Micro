"""يطبع طلبات كل سؤال بسطر واحد: python3 -I scripts/qreq.py 1,2,3"""
import re, sys
src = "".join(open(f,encoding="utf-8").read() for f in ("src/domain/ask/questionsPartOne.ts","src/domain/ask/questionsPartTwo.ts"))
ids = [int(x) for x in sys.argv[1].split(",")] if len(sys.argv) > 1 else range(1, 93)
for i in ids:
    m = re.search(r"\{\s*id: %d,(.*?)\n  \}," % i, src, re.S)
    if not m:
        print(i, "?"); continue
    body = m.group(1)
    reqs = re.findall(r"\{ type: \"(?:measure|report)\", [^{}]*\}", body)
    needs = re.search(r"needs: \[([^\]]*)\]", body)
    out = []
    for r in reqs:
        r = " ".join(r.split())
        r = r.replace('{ type: "measure", ', "").replace('{ type: "report", ', "").rstrip(" }")
        out.append(r)
    print(i, "needs=" + (needs.group(1) if needs else "-"), "=>", " || ".join(out))
