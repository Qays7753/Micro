#!/bin/bash
# حفظ احتياطي لعمل وكيل لم يُرفع بعد، على فرع save/ask-N.
# لا يلمس فرع العمل ولا الـindex، ويُبنى كل حفظ فوق السابق بلا force-push.
# الاستعمال من جذر المستودع: bash scripts/agent-save.sh <1|2|3|4>
case "$1" in [1-4]) B="save/ask-$1" ;; *) echo "لم يُحفظ: اكتب رقم الوكيل"; exit 1 ;; esac
fail() { echo "لم يُحفظ: $1"; exit 1; }
export GIT_TERMINAL_PROMPT=0
IDX=$(mktemp -u) || fail "ملف مؤقت"
trap 'rm -f "$IDX"' EXIT
GIT_INDEX_FILE=$IDX git read-tree HEAD || fail "قراءة"
GIT_INDEX_FILE=$IDX git add -u && GIT_INDEX_FILE=$IDX git add apps src docs scripts || fail "جمع الملفات"
T=$(GIT_INDEX_FILE=$IDX git write-tree) || fail "شجرة"
H=$(git rev-parse HEAD)
R=$(git ls-remote origin "refs/heads/$B") || fail "لا اتصال بـGitHub"
O=${R%%[[:space:]]*}
P=(-p "$H")
if [ -n "$O" ]; then
  git cat-file -e "$O" 2>/dev/null || git fetch -q origin "$B" || fail "جلب الحفظ السابق"
  if [ "$(git rev-parse "$O^{tree}")" = "$T" ]; then echo "حُفظ ${O:0:8} على $B (لا جديد)"; exit 0; fi
  P=(-p "$O" -p "$H")
fi
# البادئة توقف بناء Cloudflare Pages لفرع الحفظ.
C=$(git commit-tree "$T" "${P[@]}" -m "[CF-Pages-Skip] حفظ $(date -u +%FT%TZ)") || fail "commit"
git push -q origin "$C:refs/heads/$B" || fail "الرفع"
echo "حُفظ ${C:0:8} على $B"
