-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "completed_at" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "tasks_user_id_completed_at_idx" ON "tasks"("user_id", "completed_at");

-- Hand-written: completed_at is present exactly when the task is completed.
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_completed_at_matches_status"
  CHECK (("status" = 'COMPLETED') = ("completed_at" IS NOT NULL));
