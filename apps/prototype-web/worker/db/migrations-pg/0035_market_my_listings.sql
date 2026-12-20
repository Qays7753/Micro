-- 0035 — Market my-listings (سوق Micro — الموجة 5، أمر
-- docs/market/orders/wave-5.md الخطوة 0): عمود واحد وفهرس واحد فقط
-- اللذان يجيزهما أمر الخطوة 0 بحرفيته («لا ترحيل جديد إلا إن لزم عمود أو
-- فهرس (مثل مفتاح منع تكرار تنبيهات الحداثة)»).
--
-- Posture: additive only (MK-03/MK-05 — same as every mk_* file before it);
-- repository-only migration (test harness + operator's documented db:migrate),
-- no live execution from this branch, no table dropped or altered beyond the
-- one column below, no data backfill (no users, no data).
--
-- 1) mk_notification.dedupe_key TEXT — the mandatory duplicate-prevention key
--    for the freshness notifications (§17.2 / أمر الخطوة 2: «منع التكرار حتمي
--    لكل تنبيه (فهرس فريد أو معرّف حتمي) — اختبار تشغيلين لا يكرران»).
--    The value is deterministic per (kind × listing × freshness cycle): a
--    reminder can fire once per cycle, and the cycle anchor
--    (COALESCE(last_confirmed_at, published_at)) changes when the vendor
--    confirms availability — so the next cycle may remind again, exactly the
--    spec's arithmetic. Nullable with NULLs-distinct semantics: every other
--    market notification (moderation, trust — the notification center is wave
--    6) carries NULL and is untouched by the unique index.
-- 2) uq_mk_notification_dedupe — the unique index enforcing (1) at the schema
--    level; the INSERT ... ON CONFLICT DO NOTHING of the processor relies on
--    it (idempotent runs, repeated ticks never duplicate a notification).

ALTER TABLE mk_notification ADD COLUMN IF NOT EXISTS dedupe_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mk_notification_dedupe
  ON mk_notification(dedupe_key);
