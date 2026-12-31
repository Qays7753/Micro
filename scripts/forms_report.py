"""يظهر صيغ سؤال (أو مجموعة أسئلة) التي لم تُفهم بعد تشغيل اختبار الصيغ.

الاستعمال: python3 -I scripts/forms_report.py 3,4,5   (بلا وسائط: كل الأسئلة)
"""
import re
import subprocess
import sys

IDS = {int(x) for x in sys.argv[1].split(",")} if len(sys.argv) > 1 else None
RUN = subprocess.run(
    ["corepack", "pnpm", "exec", "vitest", "run", "src/domain/ask/understanding/questionForms.test.ts"],
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT,
    text=True,
).stdout
LINE = re.compile(r"^\+? ?(\d+) \| (.*)$")


def show(text: str, tag: str) -> None:
    for line in text.splitlines():
        match = LINE.match(line)
        if match and (IDS is None or int(match.group(1)) in IDS):
            print(tag, match.group(1), "|", match.group(2)[:160])


count = re.search(r"understood \d+/920", RUN)
print("understood:", count.group(0) if count else "?")
start_wrong = RUN.find("FAIL")
start_missing = RUN.find("95% مفهومة على الأقل", start_wrong + 10)
show(RUN[start_wrong:start_missing], "WRONG")
show(RUN[start_missing:], "MISS")
