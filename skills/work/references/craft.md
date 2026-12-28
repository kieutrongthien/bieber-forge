# Architecture and code craft

Read `docs/architecture.md` (or `.claude/architecture.md`) first when it exists.

- **Layer boundaries (SOLID — S, D):** Keep pure domain rules free of UI, HTTP, DB, and framework imports. Separate orchestration from business invariants and I/O adapters; one clear reason to change per module.
- **Narrow contracts (SOLID — O, L, I):** Put small ports/interfaces at real extension points named in `architecture.md`. Every implementation must pass the same contract behavior and edge cases.
- **Pragmatic DRY:** Domain truth (pricing, rounding, tax, validation schemas, permissions, state transitions) has **one authoritative home**—never duplicate it across endpoints or views. For mechanical code, wait for three real occurrences before abstracting.
- **Intentional patterns:** Use the pattern and exemplar file listed in `architecture.md` instead of inventing a second style. Record any new pattern or boundary change as a short ADR in `architecture.md`.
- **Clean finish:** Remove replaced code, unused adapters, and dead flags. Leave no half-migrated state.
