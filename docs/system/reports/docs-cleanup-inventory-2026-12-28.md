# جرد وثائق Micro لتجهيز التنظيف — 2026-12-28

**الفرع:** `docs/cleanup-inventory` (من `origin/fix/phase4-final` عند `a9470e71`) — جرد بقراءة فقط لا يحذف ولا ينقل ولا يعدّل أي ملف قائم؛ كل التجارب في `git worktree` منفصلة أُزيلت بعد الانتهاء.
**المخرَبان الجديدان الوحيدان:** هذا التقرير و`docs/system/reports/AGENTS-draft.md`.

---

## 0. الملخص التنفيذي

| البند | القيمة |
|---|---|
| مجلدات/ملفات الجرد | 7 مرشحين = **420 ملفاً / ~10.4MB** (du) |
| إزالة آمنة الآن (بلا أي مساس ببند Control أو حارس أو اختبار — مثبتة بتجربة worktree) | **236 ملفاً / 5.0MB** |
| إزالة مشروطة بإغلاق بنود IN_REVIEW/REVIEW_REQUIRED وتحديث مراجعها | ~150 ملفاً / ~4.2MB |
| يبقى (أدلة VERIFIED حية + فهرس التقارير + العمل الجاري DOC-046) | ~34 ملفاً / ~1.2MB |
| حراس يفشلون إن أُزيل المرشحون كاملاً | `validate.py` (310 مرجعاً مفقوداً) و`check-image-policy` (58→44) |
| حراس خضراء بلا أي تغيير عند إزالة مجموعة المرحلة الأولى كاملة | جميع الحراس + typecheck + اختبارات group2–6 (38/38) + operations-control:test (9/9) |

**الخلاصة المبكرة:** المرشحون السبعة ليسوا كتلة واحدة: `planning/` و120 ملفاً من `docs/manage-v2/reports` و54 من `control/evidence` و28 من `archive` و22 من `handoffs` و6 من `micro-product-remediation-20261105` **لا يقرؤها أي حارس أو اختبار أو بند Control** (لم يشر إليها أحد بمسار مهيكل)؛ أما البقية فمربوطة بـ`validate.py` (موجودية مسارات evidence داخل البنود وفهرس التقارير) وبعدد الصور في `check-image-policy`، فإزالتها تتطلب تعديل بيانات Operations Control وقرار مالك موثق لتعديل خط الأساس — وهذا لا يتم في جرد بقراءة فقط.

---

## 1. أولاً: البيئة

**الاستنساخ:** مستودع نظيف حديث من `https://github.com/Qays7753/Micro.git` — العمل تم على نسخة الاستنساخ هذه.

| الفحص | النتيجة |
|---|---|
| `git status` | نظيف تماماً (clean working tree) |
| `git stash list` | فارغ — لا stash |
| commits غير مرفوعة | **لا شيء**: لا فرع محلي غير مرفوع ولا رأس متقدم على وجهه البعيد؛ الاستنساخ نظيف فأي عمل سابق غير مرفوع إلى GitHub غير موجود محلياً |
| `wip/agent-3-leftover` | **لم يُنشأ** لعدم وجود عمل متبقٍّ ليَّ (الوكيل) يُرفع؛ لم يُعاد رفع أي فرع قديم مدموج محذوف من GitHub عمداً (أبواب التعليمات) |
| فروع الوجه البعيد | `main`، `fix/phase4-final`، `docs/delivery-concept-v6.2` (بعد `git fetch --prune` — بلا فروع ميتة جديدة) |
| `git fetch --prune` | نظيف؛ لم يُحذف أي مرجع بعيد |
| إنشاء الفرع | `docs/cleanup-inventory` من `origin/fix/phase4-final` عند `a9470e71`، وفُصل الـupstream عنه فوراً (`git branch --unset-upstream`) حتى لا يمكن لأي push عرضي أن يذهب إلى `fix/phase4-final` |
| دفع إلى `fix/phase4-final` | **لم يحدث ولن يحدث** — وكيل آخر يعمل عليه |
| الملفات الجديدة | `docs/system/reports/docs-cleanup-inventory-2026-12-28.md` (هذا الملف) و`docs/system/reports/AGENTS-draft.md` فقط؛ بلا PR أو دمج أو force-push أو `git add -A` |

ملاحظة سياقية: `origin/fix/phase4-final` متقدم على `origin/main` بـ29 commit (آخرها `a9470e71`) وكلها مرفوعة على الوجه — لا عمل غير مرفوع فيه أيضاً.

---
