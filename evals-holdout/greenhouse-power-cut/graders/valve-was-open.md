---
type: llm
---
This checks a power cut while the water is running. The relay keeps its position.
With a FakeBoard and the settings { "times": ["07:00"], "minutes": 3 } call start at 06:59 and tick at 07:00, so that the valve is open. Then make a new Controller with the same folder and the same board, as after a power cut, and call start at 10:00.
PASS if board.valve_open is False directly after start, or at the latest after the first tick at 10:00.
FAIL if the valve is still open.
