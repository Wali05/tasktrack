/*
 * Seeds a demo account with realistic tasks and a week of time entries, so reviewers land
 * on a populated task list, summary and chart.
 *
 *   npm run db:seed                       (from the repo root, via tsx)
 *   node dist/scripts/seed.js             (from server/ after `npm run build`)
 * Set DATABASE_URL to the direct Neon connection string to seed the deployed database.
 *
 * Only the demo account is touched: it is deleted (with its sessions, tasks and entries)
 * and recreated, so running it again resets the demo to a fresh state.
 *
 * Optional environment:
 *   SEED_DEMO_EMAIL     default demo@tasktrack.dev
 *   SEED_DEMO_PASSWORD  default tasktrack-demo
 *   SEED_TIMEZONE       IANA zone whose working hours the entries fall in
 *                       (default: this machine's zone)
 */
import { closeDatabase, prisma } from "../db/prisma.js";
import { hashPassword } from "../lib/password.js";
import { addDays, isKnownTimeZone, localDateAt, startOfLocalDay } from "../lib/timezone.js";

const EMAIL = (process.env.SEED_DEMO_EMAIL ?? "demo@tasktrack.dev").trim().toLowerCase();
const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "tasktrack-demo";
const TIMEZONE = process.env.SEED_TIMEZONE ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";

if (PASSWORD.length < 8) throw new Error("SEED_DEMO_PASSWORD must be at least 8 characters");
if (!isKnownTimeZone(TIMEZONE)) throw new Error(`Unknown SEED_TIMEZONE: ${TIMEZONE}`);

type Key = "deck" | "flaky" | "review" | "guide" | "offsite" | "survey" | "migrate";

const TASKS: Record<Key, { input: string; title: string; description: string | null }> = {
  deck: {
    input: "prepare the q4 board deck with revenue charts and the hiring plan, due next tuesday",
    title: "Prepare Q4 board deck",
    description: "Revenue and churn charts, hiring plan for H1, and the product roadmap summary.\n\n- Pull Q4 numbers from finance\n- Draft hiring slides\n- Dry run with Priya",
  },
  flaky: {
    input: "fix the flaky checkout integration test that keeps failing on CI",
    title: "Fix flaky checkout integration test",
    description: "Fails roughly 1 in 10 runs on CI; looks like a race between the payment mock and the order webhook.",
  },
  review: {
    input: "review Ana's pull request on API rate limiting",
    title: "Review Ana's rate-limiting PR",
    description: "Check the per-user limiter and the Retry-After handling.",
  },
  guide: {
    input: "write an onboarding guide for new engineers: local setup, deploys, on-call",
    title: "Write onboarding guide for new engineers",
    description: "Cover local setup, how deploys work, and what on-call involves in the first month.",
  },
  offsite: {
    input: "plan the team offsite agenda for january",
    title: "Plan team offsite agenda",
    description: null,
  },
  survey: {
    input: "go through the customer feedback survey results and summarise the top themes",
    title: "Summarise customer survey themes",
    description: "Group the open-text answers and pick the top five themes for the product review.",
  },
  migrate: {
    input: "migrate the staging database to postgres 17",
    title: "Migrate staging database to Postgres 17",
    description: "Dump/restore with a maintenance window; verify extensions and run the smoke tests.",
  },
};

/** Past days' sessions: [days ago, task, local start "HH:MM", local end "HH:MM"]. */
const PAST: [number, Key, string, string][] = [
  [6, "migrate", "09:15", "11:00"],
  [6, "migrate", "13:00", "15:30"],
  [5, "migrate", "09:30", "12:00"],
  [5, "deck", "14:00", "16:15"],
  [4, "review", "10:00", "11:45"],
  [4, "guide", "13:30", "17:00"],
  [3, "review", "09:00", "10:30"],
  [3, "deck", "11:00", "12:30"],
  [3, "guide", "15:00", "17:30"],
  [2, "deck", "10:00", "12:00"],
  [1, "flaky", "09:00", "11:30"],
  [1, "deck", "13:00", "14:00"],
  [1, "guide", "16:00", "18:00"],
];

/** Today's sessions, relative to now so "today" always has data: [task, start min ago, end min ago]. */
const TODAY: [Key, number, number][] = [
  ["flaky", 250, 160],
  ["deck", 140, 65],
  ["guide", 50, 20],
];

const MINUTE = 60_000;
const now = new Date();
const today = localDateAt(TIMEZONE, now);

/** A local wall-clock time `daysAgo` days back, as a UTC instant. */
function localTime(daysAgo: number, hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(startOfLocalDay(TIMEZONE, addDays(today, -daysAgo)).getTime() + ((h ?? 0) * 60 + (m ?? 0)) * MINUTE);
}

const COMPLETED_AT: Partial<Record<Key, Date>> = {
  migrate: localTime(5, "12:05"),
  review: localTime(3, "10:35"),
  flaky: new Date(now.getTime() - 155 * MINUTE),
};
const IN_PROGRESS: Key[] = ["deck", "guide"];

async function main() {
  const passwordHash = await hashPassword(PASSWORD);

  const result = await prisma.$transaction(async (tx) => {
    await tx.user.deleteMany({ where: { email: EMAIL } }); // cascades to sessions, tasks, entries
    const user = await tx.user.create({ data: { email: EMAIL, name: "Demo User", passwordHash } });

    const ids = {} as Record<Key, string>;
    const createdAt = localTime(7, "08:30");
    for (const [key, t] of Object.entries(TASKS) as [Key, (typeof TASKS)[Key]][]) {
      const completedAt = COMPLETED_AT[key] ?? null;
      const task = await tx.task.create({
        data: {
          userId: user.id,
          title: t.title,
          description: t.description,
          naturalLanguageInput: t.input,
          status: completedAt ? "COMPLETED" : IN_PROGRESS.includes(key) ? "IN_PROGRESS" : "PENDING",
          completedAt,
          createdAt,
        },
      });
      ids[key] = task.id;
    }

    const entries = [
      ...PAST.map(([daysAgo, key, from, to]) => ({ key, startTime: localTime(daysAgo, from), endTime: localTime(daysAgo, to) })),
      ...TODAY.map(([key, fromAgo, toAgo]) => ({
        key,
        startTime: new Date(now.getTime() - fromAgo * MINUTE),
        endTime: new Date(now.getTime() - toAgo * MINUTE),
      })),
    ];
    // The no-overlap constraint and end-after-start check apply here too.
    await tx.timeLog.createMany({
      data: entries.map((e) => ({ userId: user.id, taskId: ids[e.key], startTime: e.startTime, endTime: e.endTime })),
    });
    return { tasks: Object.keys(ids).length, entries: entries.length };
  });

  console.log(`Seeded demo account (${result.tasks} tasks, ${result.entries} time entries, working hours in ${TIMEZONE}).`);
  console.log(`  email:    ${EMAIL}`);
  console.log(`  password: ${PASSWORD}`);
}

main()
  .catch((err: unknown) => {
    console.error("Seeding failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closeDatabase());
