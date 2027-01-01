# Do the documents tell the truth?

A fresh agent answers questions about this project, and you compare its answers with the code. Each wrong answer is a line that is missing in the documents, or one that is wrong. This uses a session of the user's account: say so, and go on only with their yes.

1. **Ten questions, answers first.** Take real ones that a new developer would have, and no trick questions:
   - three about work: what is open, what is its next step, what waits for whom
   - three about rules that the code does not show: a domain rule, what needs a person's yes, something that looks wrong and is on purpose
   - two about doing: how to check a change, where a new thing of a common kind goes
   - two about how a central part behaves

   Write down each answer with the file that proves it, before anybody else answers. If you cannot find the answer yourself, that is the first finding.
2. **A reader without your knowledge.** Start one subagent with the questions alone: no answers, no hints, no file names. It may read everything and change nothing, and says "not recorded" when it does not find something. If there is no subagent here, give the user the questions to paste into a new session, best of another tool.
3. **Compare.** For each answer: right, wrong, or not recorded. Check in the code before you call it wrong. The mistake may be yours.
4. **Repair the cause, not the answer.** For each miss propose one change: add the line that was missing, correct the one that misled, or delete one of two that contradict each other. A fact goes where the reader looked for it. Do not write down what the code shows at a glance: agents find that as fast without help, and every line costs something in each session.
5. Show the score, the misses and the changes as one list. Write what the user approves. Do not repeat the round to prove yourself right. The next one is for the next big change.
