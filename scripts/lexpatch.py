"""مساعد ترقيع المجموعات: يضيف مرادفات إلى مجموعة موجودة دون الاعتماد على تنسيق prettier."""
import re, sys

def addw(path, name, words):
    s = open(path, encoding="utf-8").read()
    m = re.search(r'(' + re.escape(name) + r'\s*:\s*cleanedGroup\(\s*")([^"]*)(")', s, re.S)
    if not m:
        raise SystemExit(f"group not found: {name} in {path}")
    current = m.group(2).split("|")
    added = [w for w in words.split("|") if w and w not in current]
    s = s[:m.start(2)] + m.group(2) + ("|" + "|".join(added) if added else "") + s[m.end(2):]
    open(path, "w", encoding="utf-8").write(s)
    return added

if __name__ == "__main__":
    # usage: lexpatch.py path name words
    print(addw(sys.argv[1], sys.argv[2], sys.argv[3]))
