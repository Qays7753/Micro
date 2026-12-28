# أمر: تنظيف الوثائق، المرحلة الأولى (28/12/2026)

**المنفّذ:** Manus وحده (قرار المالك 28/12/2026: الحذف لا يُسند إلى غيره).
**الفرع:** `docs/cleanup-phase1`. PR واحد إلى `main`. **لا تدمج.** المراجعة والدمج عند Claude.
**النطاق:** وثائق فقط. لا كود، ولا اختبارات، ولا حراس، ولا ترحيلات.

## القواعد

- احذف الملفات المذكورة في `docs/system/orders/docs-cleanup-phase1-files.txt` وحدها (211 ملفاً).
- لا تعدّل حارساً ولا اختباراً. إن فشل فحص بسبب حذف ملف، فأعد ذلك الملف واذكره.
- لا `git add -A` ولا force-push.

## الخطوات

### 1. وسم الأرشيف، قبل أي حذف
```bash
git tag -a archive/docs-before-cleanup-20261228 a3257760d6d5f5531dd5bc10b8b3d77a105b3df0 -m "Docs before cleanup 2026-12-28"
git push origin archive/docs-before-cleanup-20261228
git ls-remote --tags origin archive/docs-before-cleanup-20261228
```
إن لم يظهر الوسم على GitHub، فتوقف ولا تحذف شيئاً.

### 2. الحذف، في commit وحده
```bash
xargs -d '\n' git rm -q -- < docs/system/orders/docs-cleanup-phase1-files.txt
git diff --cached --name-status | grep -c '^D'
```
العدد يجب أن يكون 211 بالضبط.

### 3. تصغير الفهرس، في commit وحده
يزيل مسافات المحاذاة داخل الجداول، ولا يغيّر أي نص، ويضيف ملاحظة واحدة في أعلاه.
```bash
python3 - <<'PY'
import re
p='docs/00-document-index.md'
t=open(p,encoding='utf8').read()
n='\n'.join(re.sub(r'-{3,}','---',re.sub(r' {2,}',' ',l)) if l.startswith('|') else l for l in t.split('\n'))
s=lambda x:re.sub(r'[ -]','',x)
assert s(t)==s(n)
h='## كتالوج الملفات السلطوية'
assert n.count(h)==1
note='> **تنظيف 28/12/2026:** كل ملف مذكور في `docs/system/orders/docs-cleanup-phase1-files.txt` حُذف من `main`، ونسخته محفوظة في الوسم `archive/docs-before-cleanup-20261228`. أي إشارة إليه في هذا الفهرس أو في وثيقة أخرى تعني نسخة الوسم.\n\n'
open(p,'w',encoding='utf8').write(n.replace(h,note+h))
PY
wc -c docs/00-document-index.md
```
المتوقع نحو 165KB بدل 555KB. لا تشغّل Prettier على هذا الملف.

### 4. الفحوص والـPR
```bash
python3 scripts/operations-control/validate.py
node scripts/check-doc-index-coverage.mjs
node scripts/check-skill-references.mjs
node scripts/check-image-policy.mjs
```
لا تشغّل مجموعة الاختبارات الكاملة. افتح PR واحداً، والفيصل CI على آخر commit.
