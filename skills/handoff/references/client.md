# Hand the project over

One page for a person who was never here: `docs/HANDOVER.md`, in the language of the client. Ask for it if you do not know. In a personal setup write it where the user says, because the repository belongs to somebody else.

The script printed what the repository already says. It knows names, not truth: a command it lists may fail, and a heading "Backup" does not mean that there is one.

## First find out

1. **Run what you will promise.** From a fresh clone in a temporary folder: install, start, check. Read each command before you run it, and run nothing that reaches a shared or live system. What you did not run is marked as not tried.
2. **Look at `notMet`, `openWork` and `uncommitted`.** Each is either settled before the handover or stands on the page. It is the user's choice: show them the list with your recommendation, once.
3. **Ask the user, in one round,** only what no file can say: who owns the domain, the hosting and each account, who pays for them, who is called when it breaks, until when the old team answers, and what was agreed but not built.

## The page

```
# Handover: <project>

State: <version or commit, date>. Written for <whom>.

## What it does
<two or three sentences, and who uses it>

## Run it
<commands from a fresh clone, in order, each tried>

## Deploy it, and go back
<steps, who may do it, how to return to the version before>

## Accounts and settings
| Name | What for | Who owns it | Where the value is kept |

## What was accepted
| What was asked | State | Proof |

## Known faults and open work
<each with what it means for a user, not for the code>

## Where to read more
<at most five links>

## Not proven
<what nobody tried: a restore, a rollback, a load>
```

- **Never a value.** Names of settings, and where the value is kept. If a secret has to change hands, the page says how and not what. Every password and key the old team knew is changed after the handover: say so.
- **Proof or no proof.** "Accepted" needs a ticked check, a test or the yes of a person. Otherwise it goes to "Not proven". A row without proof that looks proven is the one that ends in a dispute.
- Plain words. The reader may not be a developer. No row that says nothing.
- At most two pages. Detail stays in the other documents.

Link the page from the README. Run `node .claude/hooks/forge-status.mjs` and the audit of the plugin again: dead commands and links on the page show up there. Then tell the user what is settled, what stands on the page as open, and what they still have to do by hand: transfer accounts, change keys, give access to the repository. Commit only if they ask.
