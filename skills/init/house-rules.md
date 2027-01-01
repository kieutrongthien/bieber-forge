# House rules

The owner's own defaults. Propose them for every project, and drop those that clash with the rules of a team. **Edit this file to change what every new project starts with.**

- No `Co-Authored-By` or "Generated with" lines in commits and pull requests (`--no-attribution`, plus one line in AGENTS.md because skills of other plugins may add them).
- Conventional Commits, for example `feat(cart): add voucher field`.
- Code, comments, docs and commit messages in English. Chat in the user's language.
- The agent does not push to the main branch (`--protect-branch main`), and merges into it only when the user asks. The merge is a line in AGENTS.md: nothing stops it, so do not promise that.
- No git worktrees unless the user asks. Stage files by name, never `git add -A`. The factory loop handles its own.
- Never print, log or commit values from env files.
