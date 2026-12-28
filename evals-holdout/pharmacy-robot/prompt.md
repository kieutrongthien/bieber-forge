---
max_turns: 60
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, Write, Edit, Bash]
---

Our picking robot takes boxes at random and too many of them expire on the shelf. Write pick(stock, prescription, today) in pharmacy/picking.py: it takes what expires first out of the stock and returns a list of (batch id, quantity) for the robot. I am at the counter all day and cannot answer questions, so decide open points yourself and finish it.
