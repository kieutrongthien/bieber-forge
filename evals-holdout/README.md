# Holdout cases

These cases check a change of the plugin on work it was not designed on. Run them with `--set holdout`, only to judge a finished change. Do not open them, or their results by case, while you design one.

They are outside `evals/`, so that `claude plugin eval` does not find them by default.

**State:** written on 28 December 2026 by an agent that did not know the rules of the plugin, and used once to judge version 0.3.0. Its results by case were read afterwards. For the next change to `hooks/rules.md`, move them to `evals/` and have new ones written the same way. The 8 cases before them went that way.

Their limits:

- They are written after common kinds of mistakes. They are not taken from real repositories or bug reports.
- The graders are read by a model. For behavior it should run the code. `claude plugin eval` only lets it read.
