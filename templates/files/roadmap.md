# Delivery Roadmap: [FILL: name]

Status: draft

<!-- Each Slice covers 1-2 sessions of vertical, end-to-end value and maps directly to REQ-xx IDs in project-brief.md. Optional columns for parallel loops (`factory-loop.mjs --parallel N`): `Depends` (comma-separated Slice IDs) and `Paths` (disjoint path globs such as `src/api/**`). -->

## Milestones

### M0 — Stabilization & Safety Net (Brownfield only; delete for greenfield)

| Slice | Goal | Requirements | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- |
| M0.1 | [FILL: pin existing behavior & wire green check command] | [FILL: baseline] | todo | [FILL: check command passes; known quirks pinned] |

### M1 — Core MVP

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S1.1 | [FILL: greenfield scaffold, check hook proof, first vertical slice] | REQ-01 | medium | todo | [FILL: user completes primary flow end-to-end] |

### M2 — Launch Hardening

| Slice | Goal | Requirements | Risk | Status | PO Demo Criteria |
| --- | --- | --- | --- | --- | --- |
| S2.1 | [FILL: edge cases, security/a11y/perf pass, release readiness] | [FILL: REQ-xx] | large | todo | [FILL: full PO walkthrough + rollback tested] |

## Requirement coverage matrix

<!-- Every REQ-xx in project-brief.md must appear here, mapped to at least one Slice or marked deferred. -->

| Requirement | Mapped Slice(s) | Verification |
| --- | --- | --- |
| REQ-01 | S1.1 | [FILL: automated test + live PO demo] |
