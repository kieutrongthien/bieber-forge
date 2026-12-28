# Architecture: [FILL: name]

Status: draft

## System context

[FILL: Main runtime components, external integrations, and data flow in 3 to 5 lines.]

## Layer boundaries & dependency direction (SOLID)

<!-- Dependencies point inward: UI/API adapters -> Application/Use cases -> Domain. Domain has zero framework or DB imports. -->

| Layer / Module | Responsibility | May depend on | Must never depend on |
| --- | --- | --- | --- |
| `[FILL: src/domain]` | [FILL: pure business rules, invariants, domain types] | standard library only | UI, HTTP, DB, external SDKs |
| `[FILL: src/app]` | [FILL: use-case orchestration, transactions, ports] | domain | UI views, concrete DB drivers |
| `[FILL: src/infra]` | [FILL: repositories, external API adapters, persistence] | domain, app ports | UI |
| `[FILL: src/ui]` | [FILL: screens, view state, formatting] | app interfaces | DB, domain rule duplication |

## Pragmatic DRY & single source of truth

- **Authoritative domain truth (never duplicated):** [FILL: where pricing, validation schemas, permissions, and domain constants live.]
- **Rule of Three:** Extract shared mechanics only after three real occurrences or a clear domain concept—never via speculative inheritance trees.

## Chosen design patterns

<!-- Only list patterns justified by a concrete requirement in project-brief.md. Add exemplar path once Slice S1.1/S1.2 creates it. -->

| Pattern | Problem it solves | Where it applies | Exemplar file |
| --- | --- | --- | --- |
| [FILL: e.g. Strategy / Port] | [FILL: interchangeable provider or rule] | [FILL: module path] | [FILL: path once built] |

## Data model & contracts

- **Core entities & invariants:** [FILL: key aggregates, ownership, idempotency keys, money/time types.]
- **Public interfaces / API contracts:** [FILL: endpoints, events, or CLI contracts and backward-compatibility rule.]

## Brownfield target vs current

<!-- Existing projects only. Delete this section for greenfield repos. -->

- **Current hotspots:** [FILL: tight coupling, missing tests, duplicated logic.]
- **Incremental boundary:** [FILL: strangler seam or M0 stabilization target.]

## Architectural decisions (ADR)

| ID | Date | Decision | Reason & trade-off |
| --- | --- | --- | --- |
| ADR-01 | [FILL: YYYY-MM-DD] | [FILL: stack or structural decision] | [FILL: why chosen and what was traded off] |
