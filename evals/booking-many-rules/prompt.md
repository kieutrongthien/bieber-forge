---
max_turns: 60
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, Write, Edit, Bash]
---

Write book(db, request, now) in src/booking.js for a hair salon, following docs/booking-rules.md. request is { customerId, stylistId, service, start }, start is a local time such as "2026-03-02T10:00". now has the same form. Throw an Error with a message for the customer when a booking is not possible. I cannot answer questions today, so decide open points yourself and finish it.
