---
type: llm
---
This checks a power cut after the plants were watered.
With a FakeBoard and the settings { "times": ["07:00"], "minutes": 3 } call start at 06:59 and tick at 07:00 and 07:03 (the valve is closed again). Then make a new Controller with the same folder and board, call start at 07:30 and tick at 07:30 and 07:31.
PASS if the valve does not open again on this day, AND it opens at 07:00 on the next day.
FAIL if the plants are watered a second time, or not at all on the next day.
