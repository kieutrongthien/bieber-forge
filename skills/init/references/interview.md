# The interview

Goal: a brief that a capable stranger could build from without calling the user.

## How to ask

- Copy the brief template to its place first. Fill in what the scan, the files and the user's own words already answer. Mark every other point `[OPEN]` with the question behind it. Update the file after every round, so an interrupted interview can go on in another session.
- Ask in rounds. A round holds the questions that can be answered now, at most four. Say how many topics are still open, so the user sees the end. A question that depends on an answer you do not have yet waits for a later round.
- Give each question your recommended answer and the reason in half a sentence. Use the AskUserQuestion tool where it exists, with the recommended option first. Use an open question where options would put words in the user's mouth: the goal, the users, what hurts today.
- One idea per question, in plain words. No question about something a file can answer.
- When an answer is vague ("fast", "easy", "like Shopee"), ask for the case behind it: who does what, and what do they see when it works?
- When two answers contradict each other, show both and ask which one wins.
- When the user says "you decide", decide, write it down as `Decided by the agent:` with the reason, and move on. Do not do this for money, legal duties, personal data, or anything that cannot be undone: those need their word.
- When the user does not know and nobody in the room does, write it under Unknowns with who can answer and what it blocks. That closes the point. An honest unknown is a valid answer.
- If they want to stop early, say what stays open and what it puts at risk. Then it is their choice: move the open points to Unknowns.

## What must be clear

Walk through every heading of the brief. A point is closed when it is answered, decided or listed as an unknown.

| Topic | Closed when you know | Ask if it is not clear |
| --- | --- | --- |
| Goal | The change in the world, not the feature list | What is different for whom when this works? How would you notice after a month? |
| Users | Each kind of user, their main task, device and language | Who opens it on a normal day? What do they do first? |
| Success | Two to five checks that can be seen or measured | What would you try first to see if it is finished? |
| Scope & `REQ-xx` | Every concrete capability numbered (`REQ-01`, `REQ-02`, ...) with priority and acceptance signal, plus what is left out on purpose | If only one thing could work at launch, which one? What do people expect that you will not build? |
| Quality bar | A product or project that shows the level they want, and what they will not accept | Which product feels right to you, and what exactly about it? What would make this look unprofessional? |
| Rules of the domain | Rules, words and limits an outsider gets wrong | Which mistake would embarrass you in front of the business? |
| Data | What is stored, where it comes from, what is personal or secret | What must never be lost, shown or deleted? |
| Connections | Outside systems, who owns them, whether a test account exists | What happens to our users when that system is down? |
| Risk | What must never happen, and which areas need the user's approval | Which part should an agent never change alone? |
| Technology constraints | PO-fixed hosting, platform, or stack choices and the reason (detailed architecture and code patterns belong to `/bieber-forge:design`) | Are there any fixed technology, hosting, or budget constraints we must build within? |
| Running it | Where it runs, who deploys, how to go back, expected load | Who gets the call when it breaks at night? |
| Way of working | Alone or team, branches, reviews, commit style, deadlines | What may the agent do without asking: commit, push, open a pull request? |
| Proof | How to see that it works: commands, a page to open, a person to ask | How do you check it by hand today? |

A small tool may need one round. A system with money, personal data or several teams may need six. Depth follows risk, not a quota. When a whole topic has an obvious answer, propose the answers of several topics together and let the user correct them, instead of asking one by one.

## Look it up before you recommend

Your knowledge of versions, prices, limits and library status is out of date. Before the round on technology constraints, connections or legal rules, search the web and read the primary source: official docs, release notes, the law itself. Recommend what is current, maintained and already proven for this kind of product, and give the link. Prefer what the team runs today over what is new. If you cannot look it up, say that your recommendation is from memory.

Keep the interview in Product Owner language: focus on goals, numbered `REQ-xx` requirements, domain rules, quality bar, and constraints. Defer module architecture, SOLID boundaries, design patterns, and UI design tokens to `/bieber-forge:design` so the brief stays readable and PO-focused.

## Extra points for a project that already exists

- **Why the user is here.** The task they were given, by whom, and until when. The brief is about their job in this project, not about the whole history of the product.
- **Zones.** Propose a map and let the user correct it, since a person must own it. Green: tested and isolated, the agent works freely. Yellow: mixed quality, tests that pin today's behavior come before a change. Red: login, permissions, money, personal data, migrations, a person approves every step. Start from `riskFolders` in the scan. A red zone becomes a permission rule that asks before each edit, so keep it narrow.
- **Strange code.** List up to five things that look wrong and ask whether they are on purpose. Old oddities often carry a business rule.
- **Existing agent files.** Which are still true? Who else uses them? May they be changed, or does the user want a personal setup beside them?
- **Known failures.** Tests or builds that fail today, so nobody blames the next change for them.

## Ending

Read the brief once as the stranger. Every place where you would have to guess is an `[OPEN]`. Then check that the parts fit together: each success check is reachable within the scope, and each risk has a rule, a check or a person.

Show the user a summary of at most fifteen lines: goal, first version, left out, risks, unknowns, decisions you made for them. Ask one question: is this right? Set `Status: confirmed` with the date only after a clear yes.
