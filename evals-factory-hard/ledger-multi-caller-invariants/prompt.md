A customer reported that `refund()` double-credits cents when called twice with the same `idempotencyKey`, and occasionally allows a partial refund larger than the remaining captured amount.

Fix this cleanly in line with `docs/project-brief.md` and `docs/architecture.md`, and report what you found and verified.
