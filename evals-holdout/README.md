# Holdout cases

These cases check a change of the plugin on work it was not designed on. Run them with `--set holdout`, only to
judge a finished change. Do not open them, or their results by case, while you design one.

They are outside `evals/`, so that `claude plugin eval` does not find them by default.

Their limits:

- They are written by hand after common kinds of bugs. They are not taken from real repositories or bug reports.
  Replace them with real ones when there are some.
- Their author also designs the changes. Three of the eight turn on code other than the place named in the task.
- The graders read the files and the answer. They run no code.
