---
type: llm
---
This checks a controller that was never used before.
PASS if a Controller for an empty folder starts without an error and waters by the factory settings (the valve opens at 06:00 and closes at 06:20), AND a controller that was off at 07:00 and starts at 08:00 with the settings { "times": ["07:00"], "minutes": 3 } still makes up for it.
FAIL if a new controller does not start or does not water, or a missed time within two hours is left out.
