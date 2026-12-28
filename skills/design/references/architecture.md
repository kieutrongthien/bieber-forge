# System architecture craft

Goal: an architecture that stays accurate to the brief and stays easy to extend at Milestone 3—without over-engineering Milestone 1.

Start from `<plugin>/templates/files/architecture.md`.

## 1. Layer boundaries & SOLID

- **Single Responsibility (S):** Separate pure domain rules (calculations, invariants, state transitions) from use-case orchestration and from I/O adapters (HTTP, UI, database, external SDKs). A file should have one clear reason to change.
- **Open/Closed & Interface Segregation (O, I):** Put narrow ports/interfaces only at real points of change named by the brief (payment gateways, storage backends, export formats, notification channels). Never invent interfaces for a single static helper.
- **Liskov Substitution (L):** Every implementation of a port must honor the same invariants, error semantics, and edge cases; verify all implementations with a shared contract test.
- **Dependency Inversion (D):** Dependencies point inward (`UI / API -> Application -> Domain`). Core domain modules import zero web frameworks, ORM sessions, or UI components so business rules test fast and deterministically.

## 2. Pragmatic DRY (Single Source of Truth)

- **Never duplicate domain truth:** Money rounding, tax/discount math, validation schemas, authorization rules, and state transitions must have **one authoritative module**. Both backend and frontend (or multiple endpoints) derive from it.
- **Apply the Rule of Three for mechanics:** Do not build abstract base classes or generic frameworks on the first or second similar screen/handler. Wait for three real instances or an unmistakable domain concept.

## 3. Intentional design patterns

Select a pattern only when a concrete `REQ-xx` demands it, and record *why* and *where* in `architecture.md`:

| Real need in brief | Fitting pattern |
| --- | --- |
| Interchangeable rules, providers, or formats | Strategy + Port/Adapter |
| Multi-step lifecycle with forbidden transitions (orders, bookings, approvals) | Explicit State Machine (table of allowed transitions) |
| Financial or external side effects that may be retried | Command + Idempotency Key |
| Complex domain entity with strict invariants | Factory / Smart Constructor |
| Decoupled reactions (audit log, notifications, cache invalidation) | Domain Events / Observer |
| Isolated persistence or external service calls | Repository / Anti-Corruption Adapter |

Leave the `Exemplar file` column as `pending (S1.x)` until the first slice implements it, then record the real path so every later session mirrors the exact project style.

## 4. Brownfield architecture

For an existing repo, never propose a big-bang rewrite unless the PO explicitly asks for one. Document:
- Today's real dependency tangle and where business rules are duplicated.
- The **strangler seam**: where new vertical slices follow the target architecture cleanly while legacy modules remain pinned by characterization tests.

## 5. ADRs

Record every decision that is expensive to reverse (database engine, auth model, state management, money representation, multi-tenancy boundary) as a 3-line ADR (`ADR-01`, `ADR-02`, ...): decision, reason, trade-off. Keep `architecture.md` concise (1–3 pages).
