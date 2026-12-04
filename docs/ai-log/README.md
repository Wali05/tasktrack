# AI usage log

The assignment allows AI for the whole build, as long as the prompts and conversation are shown. This folder is that record.

**How I worked.** I made the architecture and security decisions and wrote them as requirements in each prompt. The model implemented them. After every reply I:
- read the diff
- ran the typecheck, the test suite and the build
- tested the API myself with curl, including cross-user access attempts and timer edge cases
- drove the UI in a browser

I also had a second model (GPT 6.2 Astra, read-only) review each step. When it found something real, I confirmed it myself first. Then the next prompt named the exact bug and the fix I wanted, so every fix shows up in the conversation. Some findings I rejected, and each step's notes say which and why.

**Models.**
- Steps 01–06: Claude Opus 5.5 (medium effort, Claude Code CLI), all in one continuing session.
- Steps 07–08: GPT 6.2 Sol (xhigh effort, Codex CLI). Claude had hit its usage limit, so I switched.
- Step 08 was cut off when the Codex plan also hit its limit, and I finished that change by hand (noted in the file).

| Step | File | Model | What it covered |
|---|---|---|---|
| 01 | [01-foundation-and-auth.md](01-foundation-and-auth.md) | Claude | Monorepo, schema, cookie-session auth |
| 02 | [02-hardening-and-csrf.md](02-hardening-and-csrf.md) | Claude | Review fixes, helmet/CORS/rate limits, CSRF trade-off |
| 03 | [03-tasks-timer-summary-api.md](03-tasks-timer-summary-api.md) | Claude | Tasks, AI suggestion with fallback, timer, time logs, daily/weekly summary |
| 04 | [04-frontend.md](04-frontend.md) | Claude | React UI, two backend review fixes |
| 05 | [05-review-fixes-and-tests.md](05-review-fixes-and-tests.md) | Claude | No-overlap constraint, summary rounding, server test suite |
| 06 | [06-client-fixes-readme-deploy.md](06-client-fixes-readme-deploy.md) | Claude | Client review fixes, seed, deploy config, README, screenshots |
| 07 | [07-sol-review-fixes.md](07-sol-review-fixes.md) | GPT 6.2 Sol | Deadlock retry, SQLSTATE matching, test-DB guard, deploy docs |
| 08 | [08-trust-proxy-tradeoff.md](08-trust-proxy-tradeoff.md) | GPT 6.2 Sol | TRUST_PROXY pushback (cut off by usage limit) |

Each step file has the prompt word for word, the model's final reply word for word, a trace of what it ran, and my review notes.

- `raw/` holds the unedited event streams from both CLIs (Claude Code `stream-json`, Codex `--json`).
- `reviews/` holds the Astra reviews.
- `security-results.md` holds the curl security checks with the output I observed. `security-check.sh` and `api-check.sh` are the scripts that produced it.
