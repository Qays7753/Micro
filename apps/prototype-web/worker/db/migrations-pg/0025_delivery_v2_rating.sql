-- 0025 — Delivery v2 rating (خطة ديليفري الجزء 3د — التقييم والسمعة؛
-- docs/delivery/prompts/build-2-to-4.md §المرحلة 3، الخطة
-- §المرحلة 3/الجزء 3د، المواصفة §8 شاشة O-12 وكتلة السمعة 2.2.9 في
-- O-04 وشاشة D-11 «سجلّي» وشاشة D-12 «اعتراض على تقييم» وقائمة الأسباب
-- 11.9 والقرار 15 ورحلة ر-س8).
--
-- This is the rating slice of the unified delivery build, applied on the
-- EMPTY production database (owner decision D-003: no users and no data —
-- every column and table below is created empty). The D-003 discipline
-- applies to the ALTERed table exactly as the build prompt §2 states: before
-- applying this file against production the operator runs SELECT count(*)
-- on delivery_booking and records the count (zero rows on the empty
-- production base — any non-zero count stops the part immediately and is
-- reported to the owner); the repository harness applies it on disposable
-- databases only, which is the posture of every migration before it.
--
-- What this migration creates (each column's source — the spec screen or
-- table it serves):
--
-- 1. delivery_rating — one rating per completed booking (O-12): stars
--    1–5, the 11.9 reason when 1–2 stars (mandatory at submission), the
--    driver's objection (D-12 — يبقى 7 أيام بعد التقييم [اقتراح]) and the
--    administration's decision on it (A-10، قرار 15: the objected rating
--    STAYS COUNTED until the administration decides — objection_removed
--    marks «أزالته الإدارة من معدّلك», a keep decision leaves it counted
--    for good).
-- 2. delivery_booking.rating_reminded_at — the 24h rating reminder
--    (12.2 «تذكير التقييم»، within the 48h window; the window itself
--    rating_window_until was created by 0024).
--
-- Rating visibility rules encoded here (2.2.9 / ر-س8 / قرار 15):
--   - The driver sees the reason in his own log (D-11 تقييماتي) — column
--     reason_key is stored, never a free note (O-12 has no text field).
--   - Removed ratings stay in the table (audit) but are excluded from the
--     reputation average and count — the read layer derives that.
--   - The unique index makes «التقييم مرة واحدة، ولا يتغير» structural.

ALTER TABLE delivery_booking ADD COLUMN rating_reminded_at BIGINT;

CREATE TABLE IF NOT EXISTS delivery_rating (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE REFERENCES delivery_booking(id),
  project_id TEXT NOT NULL REFERENCES network_project(id),
  driver_profile_id TEXT NOT NULL REFERENCES driver_profile(id),
  author_identity_id TEXT NOT NULL REFERENCES network_identity(id),
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  reason_key TEXT
    CHECK (reason_key IS NULL OR reason_key IN
      ('late', 'no_answer', 'rude', 'goods_damaged_or_missing',
       'amount_not_paid', 'wrong_person_or_vehicle', 'other')),
  created_at BIGINT NOT NULL,
  objection_at BIGINT,
  objection_resolved_at BIGINT,
  objection_removed BOOLEAN,
  objection_note TEXT
);

-- The driver's own log (D-11 تقييماتي) and the reputation reads (2.2.9):
-- ratings by driver, newest first; the reputation average counts every
-- non-removed rating (objection pending INCLUDED — قرار 15).
CREATE INDEX IF NOT EXISTS idx_delivery_rating_driver
  ON delivery_rating(driver_profile_id, created_at DESC);

-- The reputation block's «من كم مشروعاً» (2.2.9) and the reminder scan
-- (unrated completed bookings inside the window).
CREATE INDEX IF NOT EXISTS idx_delivery_rating_project
  ON delivery_rating(project_id);

CREATE INDEX IF NOT EXISTS idx_delivery_booking_rating_open
  ON delivery_booking(rating_window_until, status)
  WHERE status = 'completed';
