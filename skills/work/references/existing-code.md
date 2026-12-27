# Changing code that is already in use

- **Pin today's behavior first.** Where no test covers what you will touch, write one that records what the code does now, also if it looks wrong. Strange behavior often carries a business rule: ask before you "fix" it.
- **Find who depends on it.** Search for callers, also by string: routes, queue names, templates, configuration, other repositories the brief names.
- **Do not mix.** A refactor changes no behavior and no test expectation. Code that looks duplicated keeps every difference after you merge it: find each one, pin it with a test, and name it in the report. A feature does not tidy up code beside it. If the feature needs a refactor, that is its own slice, first.
- **Small steps, each green.** Add the new way beside the old one, move the callers, delete the old one. No half-moved state at the end: two ways to do one thing are the most common damage agents leave behind.
- **Delete what you replaced:** dead code, unused settings, the first attempt.
- Follow the style of the file you are in, also when you know a better one.
