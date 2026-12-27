---
name: release
description: Release finished work, or stop the harm when a release went wrong.
disable-model-invocation: true
argument-hint: "[version or target, or what is broken in production]"
---

# Release, or roll back

Input: $ARGUMENTS

Talk to the user in the language they write in.

**The project's way wins.** Look for it first: a release skill in `.claude/skills/`, "Running it" in the project brief, the CI configuration, a release script, the last tags. If there is none, work it out with the user, and afterwards offer to write it down as a skill of the project.

Every action that leaves this machine (push, tag, publish, deploy, a migration on a shared database) needs the user's yes. One yes can cover a list you showed.

If something is broken in production now, go to "It is broken".

## Release

1. **What goes out.** Everything since the last release: `git log <last tag>..HEAD`. Nothing uncommitted, nothing half finished. An open file in `docs/work/` is a question for the user.
2. **Is it ready.** The full check is green on exactly this commit, in CI if there is one. No secret in the diff. New settings exist in the target. The changelog says what users will notice, in their words, and the version follows the project's scheme.
3. **The way back, before the way forward.** Write down the command that restores the last version, and when to use it. A migration must leave the running version working. If it cannot be undone, say so, and make sure there is a backup that somebody has restored before.
4. **Show the list:** the steps, the way back, how you will see that it works. Wait for the yes.
5. **Do it, one step at a time.** Stop at the first surprise.
6. **Look at the real thing.** Walk the main path from the brief in the target, check the version there, and read the errors of the first minutes. A green pipeline only says that it was copied.
7. **Report:** what is out, what you saw, what to watch.

## It is broken

1. **Stop the harm first.** Compare the start of the trouble with the last release or change of settings. If they fit, propose to go back now. Otherwise the smallest thing that helps: switch the feature off, stop the job, block the call. Do not repair forward in a hurry.
2. **Keep the evidence** before you restart or clean up: logs, the time, the version, an example record.
3. **See that it is over,** with the same view that showed the trouble. Say what is still damaged, such as wrong records.
4. **Then the cause,** as normal work with `bieber-forge:work`: reproduce, a test that fails, the fix, a normal release.
5. **Then the guard:** `/bieber-forge:learn` for the reason it got through.
