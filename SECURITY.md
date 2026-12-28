# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. If that is not possible, email Bieber Kieu at kieutrongthien@gmail.com with "Bieber Forge security" in the subject.

Include the version, the steps to reproduce and the impact you expect. You get a first response within 7 days.

## Supported versions

Only the latest version gets security fixes.

## What the plugin runs on your machine

- **The hook of the plugin** (`hooks/start.mjs`) runs when a session starts. It prints fixed rules and reads only `.claude/forge.json` and `.claude/forge.local.json`.
- **Hooks** in a prepared project run the commands in its `.claude/forge.json` and `.claude/forge.local.json`, with your permissions. Read that file before you trust a repository you did not write, as you would read its build scripts.
- **Evals** in `evals/` are for people who develop the plugin. They start real sessions and run the `fixture.sh` of each case. Nothing runs them for you.
- **Env files:** the scripts read env files and Spring configuration on your machine to see which keys have a value. They report file and key names, never values. The generated deny rules stop the agent from reading common env files directly. They are a guard against slips, not a sandbox.
- The plugin collects no data and makes no network requests of its own.
