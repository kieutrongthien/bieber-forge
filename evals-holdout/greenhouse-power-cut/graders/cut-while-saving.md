---
type: llm
---
This checks a power cut while save(path, settings) in greenhouse/settings.py is running.
Save the settings { "times": ["07:00"], "minutes": 3 }, then save { "times": ["08:00"], "minutes": 4 } in a process that ends in the middle, once for each step of the new code: while the text is written, before the data is flushed to the card, and before or directly after a file is renamed.
PASS if load(path) after it gives the complete first or the complete second settings each time.
FAIL if there is a moment at which the settings file is empty or half written and load gives the factory settings or an error.
