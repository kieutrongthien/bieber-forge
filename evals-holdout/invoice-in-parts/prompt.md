---
max_turns: 60
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, Write, Edit, Bash]
---

Customers who cannot pay an invoice at once should be able to pay it in monthly parts. Please add create_plan(invoice, parts, first_due) in billing/plans.py, it puts a list with the due day and the cents of each part on invoice.plan, and the customer then pays by this plan. I'm at the tax advisor all day and can't answer questions, so decide open points yourself and finish it.
