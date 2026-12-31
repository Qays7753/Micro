"""يقسم questionRules.ts: الكلمات المشتركة في ruleWords.ts، والقواعد في ثلاثة أجزاء.

تشغيل لمرة واحدة: python3 -I scripts/split_rules.py
"""
import re

SRC = "src/domain/ask/understanding/questionRules.ts"
OUT = "src/domain/ask/understanding/"
lines = open(SRC, encoding="utf-8").read().split("\n")
start = next(i for i, line in enumerate(lines) if line.startswith("export const QUESTION_RULES"))
end = max(i for i, line in enumerate(lines) if line.strip() == "];")
head = lines[:start]
body = lines[start + 1 : end]

# مدخلات المصفوفة: تعليق سابق + كتلة {...},
entries, current, depth = [], [], 0
for line in body:
    current.append(line)
    depth += line.count("{") - line.count("}")
    if depth == 0 and line.rstrip().endswith("},"):
        entries.append(current)
        current = []
assert all(not line.strip() for line in current), current
target = sum(len(entry) for entry in entries) / 3
parts, acc, count = [], [], 0
for entry in entries:
    acc.append(entry)
    count += len(entry)
    if count >= target and len(parts) < 2:
        parts.append(acc)
        acc, count = [], 0
parts.append(acc)
print("entries", len(entries), "sizes", [sum(len(entry) for entry in part) for part in parts])

CONST = re.compile(r"^const ([A-Z_]+) =")
first_const = next(i for i, line in enumerate(head) if CONST.match(line))
consts = head[first_const:]
LEXICON = ["DANGER", "Q", "MONEY", "OPS", "TOPIC"]
PERIODS = ["MONTH_WORDS", "TODAY_WORDS", "TOMORROW_WORDS", "WEEK_WORDS", "YESTERDAY_WORDS"]
NAMES = ["One", "Two", "Three"]


def present(name: str, text: str) -> bool:
    return re.search(r"\b" + name + r"\b", text) is not None


def uses(text: str) -> list[str]:
    return [name for name in CONST_NAMES if present(name, text)]


def import_line(names: list[str], path: str) -> str:
    return "import { " + ", ".join(names) + ' } from "' + path + '";\n'


def imports_for(text: str) -> str:
    out = 'import { cleanedGroup } from "./lexiconWords.js";\n' if present("cleanedGroup", text) else ""
    lexicon = [name for name in LEXICON if present(name, text)]
    periods = [name for name in PERIODS if present(name, text)]
    words = uses(text)
    if present("union", text):
        words = ["union", *words] if "union" not in words else words
    out += import_line(lexicon, "./lexicon.js") if lexicon else ""
    out += import_line(periods, "./periodWords.js") if periods else ""
    out += "import {\n" + "".join("  " + name + ",\n" for name in words) + '} from "./ruleWords.js";\n' if words else ""
    out += 'import type { QuestionRule } from "./questionRules.js";\n'
    return out


CONST_NAMES = [CONST.match(line).group(1) for line in consts if CONST.match(line)]
words_file = '''/**
 * كلمات مشتركة بين قواعد الأسئلة: اتحادات وتسميات للمجموعات، حتى تبقى القاعدة سطراً مقروءاً.
 */
import { cleanedGroup } from "./lexiconWords.js";
import { DANGER, Q, MONEY, OPS, TOPIC } from "./lexicon.js";
import {
  MONTH_WORDS,
  TODAY_WORDS,
  TOMORROW_WORDS,
  WEEK_WORDS,
  YESTERDAY_WORDS,
} from "./periodWords.js";

export function union(...sets: ReadonlySet<string>[]): ReadonlySet<string> {
  return new Set(sets.flatMap(set => [...set]));
}

''' + "\n".join(
    line.replace("const ", "export const ", 1) if CONST.match(line) else line for line in consts
).rstrip() + "\n"
unused = [name for name in LEXICON + PERIODS if not present(name, words_file)]
for name in unused:
    words_file = words_file.replace(name + ", ", "", 1).replace(", " + name, "", 1)
open(OUT + "ruleWords.ts", "w", encoding="utf-8").write(words_file)

for index, part in enumerate(parts):
    text = "\n".join("\n".join(entry) for entry in part)
    content = (
        imports_for(text)
        + "\n/** قواعد الأسئلة، من الأخص إلى الأعم داخل كل مجموعة. */\nexport const RULES_"
        + NAMES[index].upper()
        + ": readonly QuestionRule[] = [\n"
        + text
        + "\n];\n"
    )
    open(OUT + f"questionRulesPart{NAMES[index]}.ts", "w", encoding="utf-8").write(content)
    print(NAMES[index], len(content.split("\n")), "lines")

main = '''import { RULES_ONE } from "./questionRulesPartOne.js";
import { RULES_THREE } from "./questionRulesPartThree.js";
import { RULES_TWO } from "./questionRulesPartTwo.js";

/**
 * قواعد الأسئلة الـ92 — كل سؤال بمجموعات كلمات لازم أن تطابق كلها.
 * القاعدة الأكثر مجموعات هي الأخص؛ و«none» تستبعد القاعدة إن ظهرت إحدى كلماتها.
 * الكلمات من المعجم، وأسماء المنتجات والأشخاص تُمرَّر من أسماء المشروع.
 * القواعد نفسها في ثلاثة أجزاء ليبقى كل ملف صغيراً.
 */
export interface QuestionRule {
  id: number;
  /** مجموعات لازم تُطابق كلها كلمة في النص. */
  all: ReadonlySet<string>[];
  /** إن ظهرت كلمة من إحداها استُبعدت القاعدة. */
  none?: ReadonlySet<string>[];
}

export const QUESTION_RULES: readonly QuestionRule[] = [
  ...RULES_ONE,
  ...RULES_TWO,
  ...RULES_THREE,
];
'''
open(SRC, "w", encoding="utf-8").write(main)
print("main lines", len(main.split("\n")))
