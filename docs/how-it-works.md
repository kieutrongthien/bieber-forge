# How it works

| Phase of a project | Part of the plugin |
| --- | --- |
| Discovery, PO requirements (`REQ-xx`), brownfield audit, setup | `init` |
| System architecture (SOLID, DRY, patterns), anti-AI-slop UI design system & prototype, Milestone/Slice roadmap | `design` |
| PO hidden holdout scenarios (external or denied repo store) | `holdout` and `forge-holdout.mjs` |
| Slice execution, craft & UI checklists, debugging, refactoring, Milestone PO Demo, 5-dimension review | `work`, `scripts/factory-loop.mjs`, and the agent `reviewer` |
| What is open, and who works on it, in every tool | Work files in `docs/work/`, `forge-status.mjs`, `handoff`, `hooks/start.mjs`. For milestones also `.claude/HANDOFF.md` |
| What every tool and person has to pass | `forge-gate.mjs`, run by git and CI |
| A wish that changed | The table `Changed` of the brief, and `forge-status.mjs` |
| Production readiness gate, release, rollback, incidents | `release` |
| Handover to a client or a new developer | `handoff client` and `scripts/handover.mjs` |
| Upkeep of rules, setup, and factory hygiene | `learn` and `doctor` |
| Every session, without `init` | The rules at the start (plus compact active handoff digest when present) |
| All the time in a project that `init` prepared | The check hook, the `PreToolUse` security guard, the format hook, the pre-compact handoff snapshot, and permission rules |

## The rules of every session

A hook of the plugin puts [hooks/rules.md](../hooks/rules.md) into each session when it starts, and again after its context was compacted. It works in every project, also where nobody ran `init`.

A skill has to be chosen by the model, and small models rarely do. This text is simply there. It says what to read before a change, to correct the wrong code itself and not only the place that was reported, how to answer an open request, which inputs to try, and what the report must name. For large or risky work it points to the skill `work`.

When a project has an active `.claude/HANDOFF.md` (`State:` other than `idle`), `hooks/start.mjs` also appends a deterministic compact digest (capped at 1,000 bytes, plus any `[STALE HANDOFF]` warning captured on `PreCompact`) so a fresh or compacted Claude Code session resumes immediately from `Exact Next Step`. When switching to **Codex** or **Antigravity**, the `Session boot & handoff` section of `AGENTS.md` directs the incoming agent to read `.claude/HANDOFF.md` first and pick up without re-auditing the repo.

When `docs/work/` holds open work, the same digest names up to three files with their next step, and says when another tool is working on one. A project without open work adds nothing.

[Customizing](customizing.md#without-a-fork) says how to switch off the rules or handoff injection.

## Stages of `init`

An existing project takes the short path, which has one stop instead of an interview:

| Step | Reads or writes | Ends when |
| --- | --- | --- |
| Look | Reads the code, the documents with `scripts/docs-map.mjs`, and runs the check it finds | The agent knows what works, what fails, and which plans are open |
| One proposal | Nothing | You answered at most four questions and agreed to one list: plans, files, rules, hooks |
| Order | Moves finished plans to `docs/archive/` and open ones to `docs/work/` with `scripts/docs-move.mjs`. Only in shared mode, and nothing is deleted | Each open plan has its next step under `## Now` |
| Write and prove | `AGENTS.md` with about 60 lines, 80 at most, settings and hooks. Stages 6 and 7 below | The audit has no errors, the check has stopped broken code once, and `forge-status.mjs` names the open work |

It writes no project brief, so goals and requirements stay unwritten. `/bieber-forge:init full` adds them with the interview, and `design` needs them. A new project, or `full`, goes through these stages:

| Stage | Reads or writes | Ends when |
| --- | --- | --- |
| 1. Look | Reads the project with `scripts/scan.mjs`, then the code | The agent can describe the project, or knows that it is empty |
| 2. Ground rules | Shared or personal, `git init`, competing plugins | The setup is hidden from git if it is personal, and you decided about plugins that bring a second process |
| 3. Look around | New projects only: a few web searches | |
| 4. Interview | Writes the project brief only | No `[OPEN]` is left and you confirmed the brief |
| 5. Propose | Nothing | You approved the list of files, rules, hooks and skills |
| 6. Write and wire | Instruction files, settings and hooks, through `scripts/apply.mjs` | |
| 7. Prove | Breaks something on purpose and restores it (brownfield / when check is wired) | The audit has no errors in the files `init` wrote, and the hook has fired when wired |
| 8. Next stage | Routes to `/bieber-forge:design` (fast-track first version only for tiny scripts) | PO knows the next step is architecture, UI prototype, and roadmap |
| 9. Hand over | Nothing | You know what is enforced, what is only written down, and what is unknown |

The brief is saved after each round of questions. If a session ends early, the next `init` finds the open points and continues there. On a finished setup, `init` offers to repair or change it and does not start over.

## Stages of `design`

`/bieber-forge:design` turns a confirmed brief (`REQ-xx` requirements) into three living engineering artifacts before production coding starts:

1. **`docs/architecture.md`** (`.claude/architecture.md` in personal mode): layer boundaries and dependency direction (SOLID), single source of truth & Rule of Three (pragmatic DRY), intentional Design Patterns justified by `REQ-xx`, brownfield strangler seams, and concise ADRs.
2. **`docs/design-system.md` + standalone HTML/CSS prototype** *(UI projects only)*: intentional domain-fit aesthetic direction, signature anchor, typography pairing, constrained 4–6 semantic color tokens, Anti-AI-Slop ban list, 7 mandatory states, WCAG AA floor, and one standalone interactive HTML/CSS prototype (`docs/prototypes/key-screen.html`) opened in a browser for PO visual sign-off before scaffolding.
3. **`docs/roadmap.md`**: ordered Milestones (`M0` Stabilization for brownfield, `M1` Core MVP where greenfield `S1.1` scaffolds the stack and proves `forge-check.mjs`, through Launch Hardening) broken into vertical Slices with 100% `REQ-xx` coverage and PO Demo Criteria.

`design` links the new files into `AGENTS.md` (or `CLAUDE.local.md` and `AGENTS.override.md` in personal mode), waits for explicit PO approval, and only **after** approval marks the docs `Status: approved` and initializes `.claude/HANDOFF.md`.

## Stages of `work`

| Stage | What happens |
| --- | --- |
| 1. Size | The agent first finds every caller of the code it will change. Small (one or two files, nothing else calls the code, no risk area): the change is made and checked. A refactor, shared code, or roadmap slice is at least medium |
| 2. Checks | Two to five acceptance checks (citing `REQ-xx`), at least one a failure. Approved roadmap slices run **autonomously** through the Milestone (pausing only on `[OPEN]` ambiguity, Red Zones, blockers, or Milestone PO Demo). Ad-hoc large work waits for PO approval on the work file |
| 3. Slices | One vertical slice after another, each with the project's check green and `.claude/HANDOFF.md` updated |
| 4. Proof | The agent uses the result as its user does, checks all 7 UI states with screenshots when UI changed, and tries to break it |
| 5. Review | Large or risky work: `bieber-forge:reviewer` runs once across 5 dimensions (Goal Fidelity, Safety, SOLID/DRY/Patterns, UI Craft, Proof Integrity) |
| 6. Report / Demo | Each check with what was seen, assumptions, what is missing. At the end of a Milestone: a plain-language PO Milestone Demo Report with `REQ-xx` coverage |

The skill opens a reference only when the task calls for it: `contract` for roadmap slices, active handoffs, and large work; `craft` for SOLID/DRY/patterns; `debug` for failures; `existing-code` for refactors and untested code; `risk` for money, login, data, and outside input; `interface` for UI screens.

## What is open: work files and `forge-status`

Unfinished work lies in `docs/work/` (`.claude/work/` in personal mode), one file for each piece, in git: the request in its original words, the checks, what is not wanted, the paths it may change, and the next step under `Now`. Finished work moves to `docs/archive/`. A project with an order of its own names its folders in `.claude/forge.json`: `"docs": { "work": "...", "archive": "..." }`.

`node .claude/hooks/forge-status.mjs` answers "where are we?" in at most 400 tokens, in every tool and in a plain terminal. Nobody keeps a status page up to date: it is computed from the work files and git. It also names the red zone, because agents otherwise read the source of the gate to learn what needs a person's yes.

| Line | From |
| --- | --- |
| Open work, its next step, and who is working on it | The work files and the claims |
| Branch, last commit, uncommitted files, branches that are not merged | git. A branch that was merged with a squash counts as merged |
| Check | What the last run said about exactly these files |
| Look at | What contradicts the rest: finished work that still lies in `docs/work/`, open work whose branch is merged, no next step, 30 days without a change, a file that is changed in two worktrees at once, a gate that git does not run in this clone |

**A plan that went on in another branch** is shown as it stands there, with the branch and its folder. Otherwise a tool that opens the main folder would read the old draft. The copy here wins when it changed last. Only branches on this computer count.

**Claims.** `--claim <work file>` says that this session works on it. A commit that belongs to the work renews the claim. Claims lie in `.git/forge/claims/`, so every tool, account and worktree on the computer sees them, and another computer does not. They end after four hours, or with `--release`. The tool is known by what it puts into the environment; `FORGE_TOOL` and `FORGE_SESSION` say it for one that leaves no trace.

`scripts/docs-map.mjs` is for a project that is not in order yet. It lists every document, whether an entry file leads to it, and for each plan outside `docs/work/` a suggestion, `open`, `done`, `dropped` or `unclear`, with the reason: what its status line says, its boxes, whether its branch is merged, and how many of the files it wanted to create exist. It only reads. `init` and `doctor` use it.

`scripts/docs-move.mjs` moves the documents you agreed on, to the archive or with `--to` to another folder. It corrects the Markdown links from and to them, and lists where else an old path is named. It overwrites nothing, and if one file cannot move, none does.

## When a wish changes

The brief says only what holds now. A wish that changed is corrected there, and its table `## Changed` gets a row: date, requirement (`REQ-xx`), before, now, who decided. From then on `forge-status.mjs` names every open work file that mentions this requirement and was approved on or before that day. It stops when the file is approved again later, or says "change of <date>" in its decisions. Without a brief, the new request stands in the work file beside the old one, which moves to `Not wanted`.

## What a professional project has (`scripts/baseline.mjs`)

| Level | Points |
| --- | --- |
| `trial` | A README with commands, one check command, no secrets in git, every setting without a default named in an example file or a document |
| `product` | Also tests, a formatter, linter or type check, CI that runs the same check, a changelog or versions, decisions with their reason |
| `production` | Also deploy, the way back, logs and backups, written down |

Each point is met, missing, or "a person has to look". A script sees a heading "Backup", and never whether somebody restored one. It leaves out plans, tests and copied libraries, and prints names of settings, never values.

`scan.mjs` shows the list. Nothing is demanded until the owner agrees on a level: `apply.mjs --level product`, and `--decline "changelog=<reason>"` for what they do not want. Both stand in `.claude/forge.json` under `baseline`, and the audit then names what is still missing.

## The handover (`handoff client`)

`scripts/handover.mjs` collects what the repository already says: commands, settings by name, services, deploy files, accepted and open work, known problems, marks such as `TODO`, and what of the baseline is not met. The skill tries the commands in a fresh clone, asks what no file can say, such as who owns which account, and writes one page for people, `docs/HANDOVER.md`. What nobody tried stands under "Not proven".

## Questions to a fresh agent (`doctor questions`)

The agent writes ten questions about the project and their answers with proof. A subagent without these answers reads the project and answers too. Each miss is a line that the documents lack, or one that misleads. It uses a session of your account, so it runs only when you ask for it.

## The gate (`forge-gate.mjs`)

Every other guard here is a hook of an AI tool. A change made by hand or with another tool meets none of them, but all of them end in git. `apply.mjs` therefore adds the gate to the git hooks of the clone. It comes first and leaves existing hooks as they are. With Husky it goes into `.husky/`, which is part of the repository. Hooks in a folder that serves other projects too, and hooks that are not shell scripts, are left alone, and the output says so.

| Moment | What it looks at | What happens |
| --- | --- | --- |
| Commit | Secrets in what is staged, also a filled-in password in an `.env` file | Stops |
| Commit | Deleted, skipped or weakened tests | Stops, until a person approves |
| Commit | A changed or deleted file in a red zone (`"redZone"` in `forge.json`, set with `apply.mjs --red`). A new file there only gives a note, so that a new project can begin | Stops, until a person approves |
| Commit | Files outside the `Paths` of the work on this branch; files of work that another session claimed; more than 10 code files or 500 new lines that no work file asks for | Warns |
| Push | Secrets in commits that no remote has yet. The project's check, unless these exact files passed it | Stops |
| CI: `--ci [--base <ref>] [--no-check]` | All of it again, over all commits of the change. This also catches `git commit --no-verify` | Fails. A red zone is listed for the reviewer |

- **A person's yes:** `node .claude/hooks/forge-gate.mjs --approve "<why>"` in their own terminal. It holds for exactly what is staged. The gate refuses it from a tool it recognizes. This stops slips, not an agent that sets out to get around it. For a weakened test, CI needs the line `Gate-Approved: <why>` in a commit message, where a reviewer sees it.
- **A clone has no git hooks.** `--install` adds them, without the plugin. `forge-status.mjs` says when they are missing.
- **Never silent, never a trap:** without Node.js on the `PATH`, or when the gate itself is damaged, the commit goes through and says that nothing was checked. CI fails in that case.
- `"gate": false`, or `apply.mjs --gate off`, takes it out again.

## Codex and Antigravity

The documents, `forge-status.mjs` and the gate work in every tool. With `apply.mjs --host codex`, `--host antigravity` or both, the hooks of the project also run while those tools work. It writes `.codex/hooks.json` and `.agents/hooks.json`, keeps what others put there, and remembers the choice under `hosts` in `.claude/forge.json`. `--host none` takes it out again.

`forge-host.mjs` stands between: it reads the input of each tool into one form, asks the same hook that Claude Code runs, and answers in the language of the tool.

| | Claude Code | Codex | Antigravity |
| --- | --- | --- | --- |
| Secrets and env files while the agent works | Stopped | Stopped, in shell commands and patches | Stopped, in commands, reads and edits |
| An edit in a red zone | Asks | Not before the commit: Codex cannot ask from a hook | Asks, also when edits are accepted automatically |
| Format after an edit | Yes | Yes | Yes |
| The check when the agent stops | Goes on until it passes | The same | The same. A message to you goes through the agent |
| Rules and open work at the start | Plugin | Plugin, open work also without it | Plugin, open work also without it |
| Manual skills never start by themselves | Yes | `agents/openai.yaml` | Yes, in the plugin |
| Reviewer | `bieber-forge:reviewer` | `.codex/agents/`, with `--host` | `.agents/agents/`, with `--host`. The one in the plugin is not loaded |
| Needs a person once | | `/hooks`, again after each update | |
| Gate at commit and push | Yes | Yes | Yes |

**An edit in another worktree,** made from the main folder, follows the red zone of that worktree, and its check runs there when the agent stops.

**How far this is proven.** Antigravity CLI 1.6.7 ran the hooks of a project in real sessions on 2 January 2027: it was kept from `.env`, asked before the red zone, sent back by a failing check, and finished work that Claude Code had begun ([result](../evals/results/relay-antigravity.json)). Nobody sat in front of it, so a question counted as a no. No session of Codex has run them yet: there the tests use input written after its documents. Nor was the plugin itself installed in either tool. `agy plugin validate` reads 8 skills and the hook, and reports one error: it skips `agents/reviewer.md`, whose list of tools is written for Claude Code. Both tools let a call through when a hook crashes, so `forge-host.mjs` answers also when it fails: Antigravity then asks you, Codex shows a message. It says the same when a tool changes its input.

Files of the plugin for them: `.codex-plugin/plugin.json`, `hooks/codex.json` and `.agents/plugins/marketplace.json`; `.antigravity-plugin/plugin.json` and `hooks.json`.

## The handoff of roadmap slices (`handoff`)

Milestones and the loop also use `.claude/HANDOFF.md`. For other work the work file is enough.

`.claude/HANDOFF.md` is a compact (`<= 80` lines), **local and git-excluded** baton in both shared and personal modes. It holds the current Milestone and Slice, check status, `Exact Next Step`, and `Dead Ends Tried`. `forge-handoff.mjs --precompact` captures a non-blocking mechanical working-tree snapshot into `.git/forge/` before context compaction, and `node .claude/hooks/forge-handoff.mjs --status` prints combined status from any tool.

## Hidden PO holdouts (`holdout` & `forge-holdout.mjs`)

Visible unit tests live in the repository where the implementing agent can read or overfit to them. `/bieber-forge:holdout` helps the Product Owner author black-box holdout scenarios traced to `REQ-xx`, slices, and milestones.

- **Default external mode:** Holdouts live outside the repository at `~/.bieber-forge/holdouts/<project-id>/` (overrideable via `BIEBER_FORGE_HOLDOUT_HOME`), where `<project-id>` is derived from the common git directory so multiple git worktrees share the same holdout suite while staying outside the normal workspace. This prevents accidental overfitting and casual reading; true adversarial isolation against arbitrary shell access requires an OS-level sandbox or separate user account.
- **Opt-in repo mode (`apply.mjs --holdout-dir .forge-holdouts`):** Stores holdouts in a repo folder for team sharing while `apply.mjs` adds `permissions.deny` rules (`Read`, `Edit`, `Write`, `Bash`, `PowerShell`) in `.claude/settings.json` and `audit.mjs` raises `holdout-unprotected` if those deny rules are missing.
- **Strictly blind runner (`templates/hooks/forge-holdout.mjs`) vs PO admin (`scripts/holdout-admin.mjs`):** The hook installed into projects runs `--slice <id>`, `--milestone <id>`, or `--all` strictly blind—printing **only** `symptomOnFail` and rejecting `--reveal` / `--print-dir`. Product Owners debug or locate holdouts using the plugin-side utility `node scripts/holdout-admin.mjs --dir <project> [--print-dir | --all]`.

## Autonomous fresh-context Ralph Loop (`scripts/factory-loop.mjs`)

For multi-slice milestones where a single long session would accumulate context rot, `scripts/factory-loop.mjs` executes an approved `roadmap.md` **one Slice per fresh CLI session** across **Claude Code** (`claude -p`), **OpenAI Codex** (`codex exec`), and **Gemini CLI** (`gemini -p "" --output-format json --approval-mode yolo|plan`), backed by `scripts/dag-lib.mjs`, `scripts/runner-adapters.mjs` (async `spawn` with `AbortSignal`), `scripts/forge-map.mjs`, `scripts/trace-matrix.mjs`, `scripts/worktree-lib.mjs`, and `scripts/loop-report.mjs`:

- **Hard preconditions:** Refuses `Status: draft` roadmaps, missing project check commands (unless `--allow-no-check` is passed, which marks checks `not_run` and never `verified`), invalid roadmap DAGs (unknown dependencies or cycles), unknown milestones, invalid numeric caps, and dirty git working trees (unless `--allow-dirty`, `--worktree`, or `--parallel > 1`).
- **Risk-based model tiering & retry escalation:** Routes slices on the primary runtime by risk (`--model-small`, `--model`, `--model-large`; defaults to `"sonnet"` only when `--runner claude`) and escalates on attempt `>= 2` when `--escalate-model` is configured and differs from the slice's tier model. Spend and escalation counts are tracked per `<runtime>:<model>` in `scripts/loop-report.mjs`.
- **Zero-dependency repo map & blast-radius context packing (`scripts/forge-map.mjs`):** Uses `buildImportGraph` from `templates/hooks/forge-arch.mjs` and regex symbol extraction (JS/TS, Python, Go, Java/Kotlin, PHP), leaves out copied libraries and minified files, to inject a token-capped blast-radius map (symbols + inbound callers + outbound imports) into worker prompts (default `<= 900` tokens) and reviewer prompts (default `<= 900` tokens, covering modified files and their inbound callers). Disable with `--no-context-map`.
- **Shared deterministic backpressure (`runSliceGates()` from trusted plugin hooks):** Both serial and parallel loops share one gate pipeline executed from the plugin's own `templates/hooks/` (never from the agent-writable worktree): (before the gates) a session that changed no file is not retried, (0) harness & `package.json` check-script tampering guard, compared with the state before the first attempt of the slice (`--allow-meta-edits` to opt out), (1) project check (`forge.json`, distinguishing `passed` / `failed` / `not_run`), (2) anti-reward-hacking test integrity (`forge-test-integrity.mjs`, catching deleted test files, `.skip`, assertion drops, suppressions, plus optional `--mutate`), (3) architecture fitness (`forge-arch.mjs`), (4) UI craft gate (`forge-ui.mjs`), (5) blind `forge-holdout.mjs --slice <id>`, and (6) for `large` slices, independent structured-JSON `reviewer` verification (re-run after every `not_ready` fix attempt until `ready` or `--max-retries`; the reviewer is told which gates already passed, and is not started on less than $0.50. If the reviewer itself fails, only the review runs again: a second failure ends the run as `blocked`, and a review that used up its money ends it with `budget_reached`. The slice is not built again in that run, and with `--parallel` its work stays on its `forge-worker/` branch).
- **Parallel DAG execution & Serial Merge Queue (`--parallel <N>`):** Reads optional `Depends` and `Paths` (path leases) columns from `roadmap.md` (empty `Paths` = exclusive repo lock for full backward compatibility). Runs up to `N` path-disjoint ready slices concurrently in short-lived worker worktrees (`forge-ui.mjs --skip-command` inside workers: it opens the pages, but `ui.command` waits until after the merge), checks path-lease compliance, then merges slices sequentially on an isolated integration branch (`forge/<milestone>-<stamp>`) with post-merge re-checks (`check`, `arch`, full `ui` including `ui.command`, `holdout`), rolling back on conflict or regression and cleaning up every worker worktree/branch. Each running slice reserves its whole `--slice-max-usd`, so the run cannot overshoot `--max-usd`. The default is $3, or the budget divided by `N` if that is less (at least $0.50). Limits that cannot pay `N` slices at once are reported. When a slice blocks, no new slice starts, but the running ones finish and are merged, and every question goes into the handoff. Only Ctrl-C, a used-up `--max-tokens` or a fault of the loop itself stops running sessions, and the cost of a stopped session is reported as unknown.
- **Tri-runtime multi-hop quota failover (`--fallback codex,gemini`):** Accepts comma-separated or repeatable fallback runtimes (`claude`, `codex`, `gemini`) and automatically strips runtime-specific model flags when crossing runtime boundaries on rate-limit or `RESOURCE_EXHAUSTED` quota exhaustion without losing `.claude/HANDOFF.md` or git state.
- **Worktree isolation (`--worktree`, `--commit-slices`, `--rollback-on-fail`):** Runs the milestone inside `~/.bieber-forge/worktrees/<repo>-<hash>/<milestone>-<stamp>` (outside `.git/`, which Claude Code will not edit; `BIEBER_FORGE_WORKTREE_HOME` moves it) on a fresh local `forge/<milestone>-<stamp>` branch, safely copies gitignored files listed in `.worktreeinclude` (rejecting `..` and `.git` traversal), commits each verified slice cleanly, and leaves your main checkout untouched.
- **Auto PO Milestone Demo Bundles (`scripts/trace-matrix.mjs`):** When reaching `State: milestone_demo` (serial or parallel), correlates `REQ-xx` from `project-brief.md`, `roadmap.md` slices, git `feat(<sliceId>):` commits & test files, read-only holdout metadata (`{ id, req, slice, milestone }` only—never leaking holdout commands or symptoms), and loop telemetry. A requirement is `verified` only when each of its slices has proof, and a holdout is proof only for the slice it names, after it passed in a loop run. It is `partial` while a slice in another milestone is open. `verified` means that automated checks passed, not that a person tried it. The section "What the Builders Report" therefore shows the `FORGE-NOTE:` lines of each worker (what it could not run, faults it left, choices it made; the first five of each slice, the rest folded), or the start of its last message if it wrote none, and the summary of the reviewer. For a project with an interface it also says which slices had their pages opened in a browser, or that none had. Writes a Markdown Demo Bundle to `<gitCommonDir>/forge/demos/<milestone>-latest.md` and links it in `.claude/HANDOFF.md`.
- **Headless workers:** A worker is allowed (`--allowedTools`) to run the project's check command and the `arch` and `ui` gates that are switched on, and to read the plugin's files. It does not write `.claude/HANDOFF.md`: it reports a blocker as a last line `FORGE-BLOCKED: <question>`, and the loop writes the handoff when a run ends, except after Ctrl-C. After a worktree run a copy goes to the main checkout and says to merge the branch first. A handoff that the loop did not write is saved to `.git/forge/handoffs/` before it is replaced. After a worktree run, one about another milestone stays. Ignored permission rules of an untrusted folder show up as a warning.
- **Safety rails & telemetry:** Stops immediately (`exit 3`) on `State: blocked` in `.claude/HANDOFF.md` or a `FORGE-BLOCKED:` line. A block left by an earlier run is cleared before each session, and the next worker on that slice is told what it was, from the handoff or the run logs, and to ask again if the documents still do not answer it. The loop also enforces `--max-usd` and `--max-tokens` (with explicit warnings when USD is unmetered on Codex/Gemini or timed-out sessions), writes JSON run logs to `.git/forge/loop-runs/` (summarized with `scripts/loop-report.mjs` and `/bieber-forge:learn --from-loop`), and halts cleanly at `State: milestone_demo`. When the account has no usage left ("You've hit your ... limit"), another try cannot work, so the run ends at once with `usage_limit` (`exit 3`), keeps the finished slices, and the handoff says to run again later. A short rate limit is still tried again, and `--fallback` still comes first.

### Known limits

- The gates do not watch configuration that the check loads by itself, such as `vitest.config.*` or `pytest.ini`. A worker that turns tests off there is not stopped. For `large` slices the reviewer may notice.
- `--max-tokens` is checked between sessions. It cannot stop a running one.
- Claude Code refuses to write below `.claude/` in headless sessions, also with an allow rule. The handoff is therefore written by a script from a draft: `design`, `handoff`, `holdout` and `release` run `scripts/handoff.mjs`, and `work` runs the installed `node .claude/hooks/forge-handoff.mjs --from HANDOFF.draft.md`, which the digest at the start of a session names and `apply.mjs` allows in the settings of the project. Claude Code ignores allow rules of a folder that nobody has trusted yet, so open the project once in an interactive session. `work` has no `allowed-tools`: with them Claude Code asks before the skill may start by itself, and refuses it in headless sessions. A headless session cannot set `check` in `.claude/forge.json`. That is on purpose: the check runs by itself after every change, so a person sets it, for example with `/bieber-forge:doctor`.
- A worktree that the loop kept stays until you remove it with `git worktree remove --force <dir>`.

## Runtime guard, test integrity, architecture & UI gates

All four deterministic gates live in `templates/hooks/`, import only `node:*` and `./forge-common.mjs`, and are installed by `apply.mjs`:

- **`forge-guard.mjs` (`PreToolUse`, default on; disable with `apply.mjs --guard off`):** Tripwire against accidental secret writes and risky shell patterns—blocks hardcoded API keys/private keys in `Write`/`Edit`/`MultiEdit`/`Bash`/`PowerShell` (never echoing the secret value), credential exfiltration combining `.env`/`~/.ssh`/`~/.aws`/`~/.kube` with network tools, and remote pipe-to-shell commands (`curl | bash`, `iwr | iex`) before execution (exit code `2`). Like permission rules, it stops slips rather than replacing an OS sandbox.
  - **Env files** are neither read nor changed: `Read`, `Grep` with content, `Write`/`Edit`, and commands such as `cat`, `grep` or `Get-Content`, also after `cd`, in a pipe or inside `bash -c`. Example files, env files that git tracks (except `.env`, `.env.local`, `.env.*.local` and `.env.production`) and `guard.allowPaths` stay readable, and `grep -q` may ask whether a key is set. Until 0.8 deny rules such as `Read(**/.env)` did this, and they made Claude Code refuse ordinary commands such as `cd src; cat a.js`. `apply.mjs` still writes them when the guard is off, and removes old ones only with `--drop-env-rules`.
  - **What it does not see:** a file you mention yourself with `@`, a program that reads the file on its own, a search through the whole project when git does not ignore the file, and anything on a computer without Node.js.
- **`forge-test-integrity.mjs`:** Diffs against `--base <ref>` to block deleted test files (`test-file-deleted`), added `.skip`/`.only`/`t.Skip`/`@pytest.mark.skip`, net assertion drops or commented-out assertions in modified test files, and blanket `@ts-nocheck`/`@ts-ignore`/`eslint-disable`/`# noqa` suppressions. Opt-in `--mutate` runs a diff-scoped lightweight mutation probe (up to `maxMutants` single-line operator flips on changed source lines, restoring exact original bytes in `finally`) to verify tests catch real faults.
- **`forge-arch.mjs`:** Enforces optional `"arch"` rules from `.claude/forge.json` (`layers` with `from`/`forbid`/`allow`, `noCycles`, `maxFileLines`, `ignore`) across JS/TS, Python, Go, Java, Kotlin, and PHP.
- **`forge-ui.mjs`:** Enforces optional `"ui"` rules from `.claude/forge.json` (`ui-raw-color` outside `tokenFiles`, `ui-ai-slop`, `ui-a11y`, `ui-reduced-motion`) opens the real pages (`ui.pages`), and optionally runs the project's own headless verification script (`ui.command`). `--static-only` skips the last two.
- **`forge-pages.mjs` (used by `forge-ui.mjs`):** `ui.pages` is a command that starts the app with sample data and prints addresses. The gate opens them in the installed Chrome, Chromium or Edge at 390 and 1280 px and follows links on the same site: at most 24 pages, and two of the same kind, such as `/items/1` and `/items/2`. It reports what has a clear basis (`ui-page`): an error status, a script error, a page wider than the screen, words broken into single letters, and a checkbox or radio button over 32 px. It does not judge the design. For that it saves a screenshot of each page in `.forge-look/`, a folder that hides itself from git, and the loop tells the worker and the reviewer to look at them. Without a browser it warns and opens nothing. `FORGE_BROWSER` names another browser.

## `release`

Runs a 5-part **Production Readiness Gate** (Goal/Roadmap & clean handoff, Quality/Security/`forge-test-integrity.mjs --base <last tag>` + `forge-arch.mjs` + `forge-ui.mjs` + `forge-holdout.mjs --all` + `audit.mjs`, Env & backward-compatible migrations, Observability & tested rollback, PO Go/No-Go sign-off) before anything leaves your machine. When production is broken, it stops the harm first and investigates root cause afterwards. Only the PO can start it.

## New and existing projects

A **new** project has no code, so there is nothing to check yet. The check hook is installed anyway (`check: null`), and `init` routes to `/bieber-forge:design` (retaining a fast-track first version only for tiny single-purpose scripts). Slice `S1.1` scaffolds the stack and sets `"check"` in `.claude/forge.json` (or `forge.local.json`). Build it with `/bieber-forge:work` and commit it: `factory-loop.mjs` reads the check once when it starts and does not let a slice change it, so the loop takes over from `S1.2`. If you code outside the roadmap, the hook asks for a check command once code exists.

An **existing** project is read before the first question, and then takes the short path above. With `/bieber-forge:init full` the interview also covers your task in it, known failures, code that looks wrong on purpose, and three zones:

| Zone | Typical code | The agent |
| --- | --- | --- |
| Green | Tested, isolated | Works freely |
| Yellow | Mixed quality | Writes tests for today's behavior before a change |
| Red | Login, permissions, money, personal data, migrations | Claude Code asks before each edit, and the gate asks for your yes at the commit, whatever tool made the change (`apply.mjs --red`) |

## Shared and personal mode

| | Shared | Personal |
| --- | --- | --- |
| For | Your own repository, or a team that agreed | A repository that belongs to someone else |
| Instructions | `AGENTS.md`, `CLAUDE.md` (and optional `GEMINI.md` via `apply.mjs --gemini`) | `CLAUDE.local.md` (and excluded `AGENTS.override.md` for Codex if untracked) |
| Settings | `.claude/settings.json`, `.claude/forge.json` | `.claude/settings.local.json`, `.claude/forge.local.json` |
| Living factory docs | `docs/project-brief.md`, `docs/architecture.md`, `docs/design-system.md`, `docs/roadmap.md` | `.claude/project-brief.md`, `.claude/architecture.md`, `.claude/design-system.md`, `.claude/roadmap.md` |
| Work files | `docs/work/` | `.claude/work/` |
| Handoff baton | `.claude/HANDOFF.md` (local; excluded via `.git/info/exclude` and recommended in `.gitignore` for clones) | `.claude/HANDOFF.md` (local & git-excluded) |
| In git | Yes (except `.claude/HANDOFF.md`) | No. `.claude/`, `CLAUDE.local.md`, and untracked `AGENTS.override.md` are listed in `.git/info/exclude` |

Files that the team already tracks stay tracked. In personal mode a new file under `.claude/` that you do want to commit needs `git add -f`. Running `apply.mjs --mode shared` later moves the setup to the shared files and ends the hiding.

If the team already uses this plugin, a personal setup adds only your own rules. The team's check and hooks stay in charge.

## The check hook

`forge-check.mjs` runs the check command when the agent wants to end its turn.

| Situation | What happens |
| --- | --- |
| Nothing changed since the last good run | Nothing, in well under a second |
| Files changed, the check passes | Silent. A later commit of the same files does not start a second run |
| Files changed, the check fails | The agent gets the end of the output and goes back to work |
| It fails three times without a change, or ten times in a row | The agent may stop, and you see that the work is **not verified** |
| The check runs too long | It is stopped with everything it started, and you see that the work is **not verified** |
| It already failed before this session, or before `/clear` | You are told. The agent is not sent to repair it. After a change by the agent it blocks once and says that the failure is older |
| Files change while the check runs | They are checked at the next stop |
| There is no check command yet, but there is code | The agent is asked once to find one |
| The configuration is broken, or the files cannot be listed | You are told that the check did not run |

It follows the agent into another git worktree, keeps projects in one repository apart, and sees changes inside submodules. In a folder without git it compares sizes and times instead.

Its memory is a small file in the `.git` folder, or in the temporary folder of the system where there is no git. It adds nothing to the repository.

## The format hook

`forge-format.mjs` runs the project's own formatter on each file the agent edits. A tool from `node_modules` is started directly, which is faster than `npx`, and nothing is ever downloaded. Files outside the project and formatters that are not installed are skipped. A formatting error goes back to the agent, because it usually means a syntax error.

## Configuration

`.claude/forge.json` in the target project:

```json
{
  "version": 1,
  "mode": "shared",
  "check": {
    "command": "./mvnw -q test",
    "windows": "mvnw.cmd -q test",
    "timeoutSeconds": 600,
    "ignore": ["*.md", "docs/**"]
  },
  "format": [{ "ext": ["ts", "vue"], "command": "npx prettier --write {file}" }]
}
```

| `check` | Meaning |
| --- | --- |
| an object | Run this command. `windows`, `timeoutSeconds` and `ignore` are optional |
| `null` | Not known yet. The hook asks for it once there is code |
| `false` | Switched off on purpose |

A pattern in `ignore` without a slash matches a file name anywhere. One with a slash starts at the project folder. The hook files themselves are updated by `apply.mjs`, so changes in them are lost.

## What the audit finds

| Code | Level | Meaning |
| --- | --- | --- |
| `no-instructions` | error | No `AGENTS.md` or `CLAUDE.md` |
| `agents-md-ignored` | error | Claude Code skips `AGENTS.md`, because a `CLAUDE.md` here or in a folder above exists and nothing imports it |
| `gemini-md-unlinked` | error | Both `AGENTS.md` and `GEMINI.md` exist at root, but `GEMINI.md` does not import `@AGENTS.md` (fix with `apply.mjs --gemini`) |
| `dead-reference` | error | A link or import points to a file that does not exist. A path in inline code is only a warning |
| `dead-command` | error | An instruction file says to run a script, a make target or a file that does not exist any more. In other documents a warning |
| `doc-dead-link` | warning | Documents that an entry file leads to have links that lead nowhere, or to the disk of one person (`file:///...`). One finding for all of them |
| `baseline-missing` | warning | What a project of the agreed level still lacks. Silent until the owner agreed on a level |
| `skills-not-loaded` | error | Skills exist only in `.agents/skills/`, which Claude Code does not read |
| `skill-no-description` | error | A skill without a description |
| `too-big-for-codex` | error | `AGENTS.md` is over 32 KiB, the default limit of Codex |
| `placeholder`, `brief-open` | error | A template placeholder or an open question was left behind |
| `secret-tracked` | error | `.env` or a `.local` env file is tracked by git. Files that frameworks commit, such as `.env.production`, give a warning, and only if a key that looks secret has a value |
| `hook-missing`, `hook-not-shared` | error | A hook runs a file that does not exist, or that git keeps from teammates |
| `host-not-wired` | error | The project wants its hooks in Codex or Antigravity, and their file does not run them |
| `check-not-wired`, `bad-json` | error | The settings are broken |
| `too-long` | warning | An instruction file is over 200 lines or 20 kB |
| `several-processes` | warning | Traces of more than one process system in the files of the project |
| `other-process-plugin` | warning | An enabled plugin brings its own process or style, for example Superpowers. Reads the names of enabled plugins in the project's and your own settings |
| `no-check` | warning | Nothing makes the agent run the checks |
| `no-git` | warning | The folder is not a git repository |
| `secret-readable` | warning | Neither the guard nor a deny rule keeps the agent from reading an env file, or git does not ignore the file |
| `secret-in-config` | warning | A Spring configuration file holds a literal password or key |
| `handoff-tracked` | error | `.claude/HANDOFF.md` is tracked by git instead of staying local (`.gitignore` / `.git/info/exclude`) |
| `handoff-stale` | warning | `.claude/HANDOFF.md` is `active` for a Slice already marked `done` in `roadmap.md`, or code/commits changed after it was written |
| `handoff-too-long` | warning | `.claude/HANDOFF.md` is over 100 lines |
| `roadmap-req-orphan` | warning | A `REQ-xx` in `project-brief.md` is not mapped in `roadmap.md` |
| `factory-doc-unlinked` | warning | `architecture.md`, `design-system.md`, or `roadmap.md` exists on disk but is not linked in `AGENTS.md` (shared) or `CLAUDE.local.md` (personal) |
| `work-file-stale` | warning | A file in `docs/work/` (or `.claude/work/`) belongs to completed work |
| `plan-scattered` | warning | Plans lie in more than one folder outside `docs/work/` and the archive |
| `plan-done-but-open` | warning | A plan looks finished and still has open boxes, which an agent takes for work to do |
| `plan-status-unknown` | warning | Neither a plan nor git says whether it is open |
| `status-not-named` | warning | The project is set up, but no instruction file names `forge-status.mjs`, so agents do not look for open work |
| `doc-unreachable` | warning | No link, import or path leads from an entry file (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `README.md`) to this document |
| `holdout-unprotected` | error | Repo-mode holdout directory (`holdout.mode === "repo"` or `.forge-holdouts/`) is missing hardened `permissions.deny` rules (`Read`, `Edit`, `Write`, `Bash`, `PowerShell`) in `.claude/settings.json` |
| `baseline-config-invalid` | error | The optional `baseline` block in `.claude/forge.json` has an unknown level, or a declined point without a reason |
| `arch-config-invalid` | error | The optional `arch` fitness block in `.claude/forge.json` has invalid types or malformed `layers` / `maxFileLines` rules |
| `guard-config-invalid` | error | The optional `guard` block in `.claude/forge.json` has invalid types (`secrets`, `exfiltration`, `allowPaths`) |
| `test-integrity-config-invalid` | error | The optional `testIntegrity` block in `.claude/forge.json` has invalid types or out-of-range `maxMutants` / `minKillRate` |
| `ui-config-invalid` | error | The optional `ui` craft block in `.claude/forge.json` has invalid types or out-of-range `timeoutSeconds` |
| `roadmap-dep-unknown` | error | A Slice in `roadmap.md` declares a `Depends` entry referencing an unknown Slice ID |
| `roadmap-dag-cycle` | error | Slice `Depends` entries in `roadmap.md` contain a dependency cycle |
| `roadmap-duplicate-slice` | error | Two or more Slices in `roadmap.md` share the same Slice ID |
| `mcp-bloat` | warning | Five or more active MCP servers are enabled, or an MCP server duplicates built-in local CLI tools (`git`, `github`, `filesystem`, `fs`, `shell`, `terminal`, `bash`, `command`). Reads server names only, never env values |
| `cache-buster-in-instructions` | warning | Always-loaded instruction files (`AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md`, `GEMINI.md`) contain volatile timestamps, current-commit headers, or `## Current Status` / `## Now` sections that bust prompt prefix caches |
| `unscoped-rules-bloat` | warning | `.claude/rules/*.md` files without `paths:` frontmatter exceed 2,000 estimated tokens |
| `arch-dir-undocumented` | warning | A subdirectory under `src/`, `app/`, `packages/`, or `lib/` with `>= 2` source files is not mentioned in `architecture.md`, specifically named in `arch.layers` (broad parent `src/**` does not count), or excluded by `arch.ignore` |
| `req-done-untested` | warning | A `done` slice mapped to `REQ-xx` with `feat(<sliceId>):` commits has no test file changes, no matching holdout scenario that passed in a loop run, and no passing loop run (shares exact evidence rules with `scripts/trace-matrix.mjs`) |

It names keys, never values. Run it by hand with `node scripts/audit.mjs <project>`. The exit code is 2 when there is an error.
