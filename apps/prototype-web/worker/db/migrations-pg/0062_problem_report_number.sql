-- 0062 (2/1/2027) — a number for every problem report (order «أقسام خارج نماذج المال»).
--
-- The owner who reports a problem is told «وصل بلاغك، ورقمه 12», and the same
-- number appears in the admin list. The number is automatic and increasing:
-- a BIGINT identity column, so the database gives it and nobody chooses it.
--
-- The production app connects as a role that does not own the tables. An
-- identity column works for that role with INSERT alone (the database fills it
-- from the column's own sequence; a DEFAULT nextval('seq') would need USAGE on
-- the sequence and fail with 42501). Verified in the test
-- «الدور المحدود يدرج ويأخذ رقماً» in worker/tests/problemReports.test.ts.
--
-- Additive only (D-003): the code works before this migration is applied —
-- it then says «وصل بلاغك» with no number. Re-application is safe.

ALTER TABLE user_problem_report
  ADD COLUMN IF NOT EXISTS report_no BIGINT GENERATED ALWAYS AS IDENTITY (START WITH 1);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_problem_report_no
  ON user_problem_report (report_no);
