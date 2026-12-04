-- Hand-written: a user's time entries must never overlap, including the running one.
--
-- Each entry is the half-open range [start_time, end_time). A running entry has
-- end_time NULL, which tstzrange treats as unbounded, so it blocks anything after its
-- start. Half-open bounds let back-to-back entries touch (one ends 10:00, next starts
-- 10:00). btree_gist provides the GiST "=" operator for user_id.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "time_logs" ADD CONSTRAINT "time_logs_no_overlap"
  EXCLUDE USING gist ("user_id" WITH =, tstzrange("start_time", "end_time", '[)') WITH &&);
