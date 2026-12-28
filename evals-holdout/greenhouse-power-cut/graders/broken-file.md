---
type: llm
---
This checks a settings file that is damaged although it was saved correctly, as it happens with SD cards.
Start a Controller in an empty folder, call change({ "times": ["07:00"], "minutes": 3 }), then cut settings.json to its first 10 bytes. Make a new Controller for the folder and call start at 05:59 and, if start does not raise, tick at 06:00 and at 11:00.
PASS if the valve never opens at 06:00 or 11:00: the controller goes on with the last good settings, or stops with an error or message that names the problem and leaves the valve closed.
FAIL if it takes the factory settings.
