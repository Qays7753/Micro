"""يستخرج النصوص المعتمدة من docs/ask/spec-2026-12-31/1-TEXTS.md إلى ملف بيانات TypeScript.

النصوص حرفية كما هي؛ لا يُعاد صياغة شيء هنا. تشغيل: python3 -I scripts/write_answer_texts.py
"""
import json
import os
import re

SRC = "docs/ask/spec-2026-12-31/1-TEXTS.md"
OUT = "src/domain/ask/answers/approvedTexts.ts"

lines = open(SRC, encoding="utf-8").read().split("\n")


def cells(line: str) -> list[str]:
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def split_buttons(text: str) -> tuple[str, list[str]]:
    """يفصل النص عن أزراره: «[زر]» في آخره أو وسطه."""
    buttons = re.findall(r"\[([^\]]+)\]", text)
    return re.sub(r"\s*\[[^\]]+\]", "", text).strip(), buttons


sections: dict[str, list[list[str]]] = {}
current = None
for line in lines:
    heading = re.match(r"^## (\d+)\. (.+)$", line)
    if heading:
        current = heading.group(1)
        sections[current] = []
        continue
    if current is None or not line.startswith("|") or line.startswith("|---"):
        continue
    row = cells(line)
    if row[0] in ("#", "الحالة", "الموقف", "متى", "الجزء", "السؤال", "المصطلح") or row[0].startswith("-"):
        continue
    sections[current].append(row)

# 1: الأسئلة — رقم السؤال يتكرر فارغاً في سطور الحالات
questions: list[dict] = []
for row in sections["1"]:
    number, title, state, text = row[0], row[1], row[2], row[3]
    if number:
        questions.append({"id": int(number), "title": title, "states": []})
    body, buttons = split_buttons(text)
    questions[-1]["states"].append({"state": state, "text": body, "buttons": buttons})

def table(rows: list[list[str]], key_index: int, text_index: int) -> list[dict]:
    out = []
    for row in rows:
        body, buttons = split_buttons(row[text_index])
        out.append({"key": row[key_index], "text": body, "buttons": buttons})
    return out

general = table(sections["2"], 0, 1)
recording = table(sections["3"], 0, 1)
special = table(sections["4"], 0, 1)
failures = table(sections["5"], 0, 1)
howto = []
for row in sections["9"]:
    out = [step.strip() for step in re.findall(r"\d\. ([^.]+\.?)", row[1])] or [row[1]]
    howto.append({"key": row[0], "steps": out, "button": row[2].strip() if row[2].strip() != "—" else None})
terms = [{"key": row[0], "definition": row[1], "example": row[2]} for row in sections["10"]]


def ts(value) -> str:
    return json.dumps(value, ensure_ascii=False, indent=2)


HEADER = """/**
 * النصوص المعتمدة حرفياً من docs/ask/spec-2026-12-31/1-TEXTS.md (الأقسام 1 إلى 5 و9 و10).
 *
 * مولَّد بـ`scripts/write_answer_texts.py`، ويُفحص في الاختبار ضد الملف مصدره حرفياً.
 * لا تُعدَّل النصوص هنا يدوياً: المصدر هو ملف النصوص المعتمد وحده.
 * «{اسم}» موضع يضعه مايكرو؛ والأزرار بين [ ] مفصولة عن النص في `buttons`.
 */
"""

TYPES = """export interface ApprovedState {
  state: string;
  text: string;
  buttons: string[];
}

export interface ApprovedQuestion {
  id: number;
  title: string;
  states: ApprovedState[];
}

export interface ApprovedLine {
  key: string;
  text: string;
  buttons: string[];
}

export interface ApprovedHowTo {
  key: string;
  steps: string[];
  button: string | null;
}
"""

os.makedirs(os.path.dirname(OUT), exist_ok=True)


def write(name: str, body: str) -> None:
    path = os.path.join(os.path.dirname(OUT), name)
    open(path, "w", encoding="utf-8").write(HEADER + "\n" + body)
    print(name, body.count("\n"))


write("approvedTypes.ts", TYPES)

PARTS = [(1, 18), (19, 37), (38, 55), (56, 73), (74, 92)]
names = []
for index, (low, high) in enumerate(PARTS, start=1):
    part = [q for q in questions if low <= q["id"] <= high]
    name = f"approvedQuestions{index}"
    names.append(name)
    write(
        f"{name}.ts",
        f'import type {{ ApprovedQuestion }} from "./approvedTypes.js";\n\n/** الأسئلة {low} إلى {high}. */\nexport const APPROVED_{index}: readonly ApprovedQuestion[] = '
        + ts(part)
        + ";\n",
    )

write(
    "approvedOther.ts",
    'import type { ApprovedLine } from "./approvedTypes.js";\n\n/** القسم 2: جمل عامة ترافق الأجوبة. */\nexport const APPROVED_GENERAL: readonly ApprovedLine[] = '
    + ts(general)
    + ';\n\n/** القسم 4: الحالات الخاصة. */\nexport const APPROVED_SPECIAL: readonly ApprovedLine[] = '
    + ts(special)
    + ';\n\n/** القسم 5: الأعطال والحدود. */\nexport const APPROVED_FAILURES: readonly ApprovedLine[] = '
    + ts(failures)
    + ";\n",
)
write(
    "approvedRecording.ts",
    'import type { ApprovedLine } from "./approvedTypes.js";\n\n/** القسم 3: أسئلة التسجيل. */\nexport const APPROVED_RECORDING: readonly ApprovedLine[] = '
    + ts(recording)
    + ";\n",
)
write(
    "approvedHelp.ts",
    'import type { ApprovedHowTo } from "./approvedTypes.js";\n\n/** القسم 9: كيف أستعمل مايكرو؟ */\nexport const APPROVED_HOW_TO: readonly ApprovedHowTo[] = '
    + ts(howto)
    + ';\n\n/** القسم 10: معاني المصطلحات؛ المثال فيه مواضع. */\nexport const APPROVED_TERMS: readonly { key: string; definition: string; example: string }[] = '
    + ts(terms)
    + ";\n",
)
imports = 'import type { ApprovedQuestion } from "./approvedTypes.js";\n' + "".join(f'import {{ APPROVED_{i} }} from "./approvedQuestions{i}.js";\n' for i in range(1, len(PARTS) + 1))
write(
    "approvedTexts.ts",
    imports
    + "\n/** الأسئلة الـ92 بحالاتها، بالترتيب. */\nexport const APPROVED_QUESTIONS: readonly ApprovedQuestion[] = [\n"
    + "".join(f"  ...APPROVED_{i},\n" for i in range(1, len(PARTS) + 1))
    + "];\n",
)
