"""يثبّت أعداد جسم القراءة في اختبار الحارس بعد إدخال ملف قارئ جديد (بروتوكول D-04 نفسه)."""
import re
import sys

PATH = "scripts/check-application-readwrite.test.mjs"
OLD, NEW = sys.argv[1], sys.argv[2]
NOTE = sys.argv[3]

with open(PATH, encoding="utf-8") as handle:
    lines = handle.read().split("\n")

changed = 0
for at, line in enumerate(lines):
    if re.match(rf"^(\s+){OLD} /\* ", line):
        lines[at] = re.sub(rf"^(\s+){OLD} /\* ", rf"\g<1>{NEW} /* {NOTE} */ /* ", line, count=1)
        changed += 1
if changed != 4:
    sys.exit(f"expected 4 pinned lines, changed {changed}")
with open(PATH, "w", encoding="utf-8") as handle:
    handle.write("\n".join(lines))
print("pinned lines updated:", changed)
