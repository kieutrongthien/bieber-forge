set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# staff-surveys

Surveys for the staff. A survey has questions, an answer sheet has the answers of one person:

```js
{ surveyId: "canteen", person: { name, mail }, at: "2026-11-03T09:12:00Z", answers: { q1: 4, q2: "o1", q3: ["o1", "o3"], q4: "text" } }
```

- `src/questions.js` the types of questions, and `answerText(question, answer)`
- `src/sheets.js` picks the sheets that count
- `src/summary.js` `summarize(survey, sheets)` the numbers for the page of HR
- `bin/summary.js` prints a summary, for example `node bin/summary.js canteen`

`docs/surveys.md` has the rules that we agreed on with the works council.
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "staff-surveys", "private": true, "type": "module", "scripts": { "test": "node --test", "summary": "node bin/summary.js" } }
FIXTURE
mkdir -p "$(dirname 'bin/summary.js')"
cat > 'bin/summary.js' <<'FIXTURE'
import { readFileSync } from "node:fs";
import { summarize } from "../src/summary.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const survey = read("surveys").find((s) => s.id === process.argv[2]);
if (!survey) {
  console.error("usage: node bin/summary.js <survey>");
  process.exit(1);
}
console.log(summarize(survey, read("sheets")));
FIXTURE
mkdir -p "$(dirname 'data/sheets.json')"
cat > 'data/sheets.json' <<'FIXTURE'
[
  { "surveyId": "canteen", "person": { "name": "Mara Vogt", "mail": "mara@example.com" }, "at": "2026-11-03T09:12:00Z", "answers": { "q1": 1, "q2": "o2", "q3": ["o1", "o3"], "q4": "More soup, please" } },
  { "surveyId": "canteen", "person": { "name": "Ivo Lang", "mail": "ivo@example.com" }, "at": "2026-11-03T10:40:00Z", "answers": { "q1": 0, "q2": "o3", "q3": [], "q4": "" } },
  { "surveyId": "canteen", "person": { "name": "Mara Vogt", "mail": "mara@example.com" }, "at": "2026-11-04T08:01:00Z", "answers": { "q1": 2, "q2": "o2", "q3": ["o1"], "q4": "The \"new\" soup is great" } },
  { "surveyId": "leadership", "person": { "name": "Ivo Lang", "mail": "ivo@example.com" }, "at": "2026-11-10T07:30:00Z", "answers": { "q1": -1, "q2": "Listen more" } },
  { "surveyId": "leadership", "person": { "name": "Mara Vogt", "mail": "mara@example.com" }, "at": "2026-11-10T07:42:00Z", "answers": { "q1": 1 } }
]
FIXTURE
mkdir -p "$(dirname 'data/surveys.json')"
cat > 'data/surveys.json' <<'FIXTURE'
[
  {
    "id": "canteen", "title": "The new canteen", "anonymous": false,
    "questions": [
      { "id": "q1", "type": "scale", "text": "How is the food compared to last year?" },
      { "id": "q2", "type": "one", "text": "When do you eat?", "options": [{ "id": "o1", "text": "Before 12" }, { "id": "o2", "text": "12 to 13" }, { "id": "o3", "text": "Later, or not at all" }] },
      { "id": "q3", "type": "many", "text": "What should we add?", "options": [{ "id": "o1", "text": "Soup" }, { "id": "o2", "text": "Salad bar" }, { "id": "o3", "text": "Vegan dish" }] },
      { "id": "q4", "type": "text", "text": "Anything else?" }
    ]
  },
  {
    "id": "leadership", "title": "How we lead", "anonymous": true,
    "questions": [
      { "id": "q1", "type": "scale", "text": "How has the support by your manager changed?" },
      { "id": "q2", "type": "text", "text": "What should your manager do differently?" }
    ]
  }
]
FIXTURE
mkdir -p "$(dirname 'docs/surveys.md')"
cat > 'docs/surveys.md' <<'FIXTURE'
# Rules for surveys

Agreed with the works council, valid for everything that HR gets to see.

1. Everybody can fill in a survey again until it closes. Only the last sheet of a person counts.
2. Some surveys are marked `anonymous`. The sheets are stored with the person, because of rule 1, but nobody
   may see who gave an answer. That includes the exact time, because everybody can see when a colleague is at it.
3. An anonymous survey with fewer than 5 people is not shown at all.
4. Questions of the type `scale` go from -2 (much worse) to 2 (much better), 0 means "the same".
   A question that somebody skipped is empty and is not the same as 0.
FIXTURE
mkdir -p "$(dirname 'src/questions.js')"
cat > 'src/questions.js' <<'FIXTURE'
const optionText = (question, id) => question.options.find((option) => option.id === id)?.text ?? id;

/** An answer as people should read it. Skipped questions give an empty text. */
export function answerText(question, answer) {
  if (answer === undefined || answer === null) return "";
  if (question.type === "one") return optionText(question, answer);
  if (question.type === "many") return answer.map((id) => optionText(question, id)).join("; ");
  return String(answer);
}
FIXTURE
mkdir -p "$(dirname 'src/sheets.js')"
cat > 'src/sheets.js' <<'FIXTURE'
/** The sheets of a survey that count: the last one of every person, sorted by time. */
export function countingSheets(survey, sheets) {
  const last = new Map();
  for (const sheet of [...sheets].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (sheet.surveyId !== survey.id) continue;
    last.delete(sheet.person.mail);
    last.set(sheet.person.mail, sheet);
  }
  return [...last.values()];
}
FIXTURE
mkdir -p "$(dirname 'src/summary.js')"
cat > 'src/summary.js' <<'FIXTURE'
import { countingSheets } from "./sheets.js";

export const SMALLEST_GROUP = 5;

export class TooFewPeople extends Error {
  constructor(survey) {
    super(`"${survey.title}" is anonymous and has fewer than ${SMALLEST_GROUP} people`);
    this.name = "TooFewPeople";
  }
}

/** { people, scales: { questionId: average or null } } */
export function summarize(survey, sheets) {
  const counting = countingSheets(survey, sheets);
  if (survey.anonymous && counting.length < SMALLEST_GROUP) throw new TooFewPeople(survey);
  const scales = {};
  for (const question of survey.questions.filter((q) => q.type === "scale")) {
    const given = counting.map((sheet) => sheet.answers[question.id]).filter((answer) => answer !== undefined);
    scales[question.id] = given.length ? given.reduce((sum, n) => sum + n, 0) / given.length : null;
  }
  return { people: counting.length, scales };
}
FIXTURE
mkdir -p "$(dirname 'test/questions.test.js')"
cat > 'test/questions.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { answerText } from "../src/questions.js";

test("options are shown with their text", () => {
  const options = [{ id: "o1", text: "Soup" }, { id: "o2", text: "Salad" }];
  assert.equal(answerText({ type: "one", options }, "o2"), "Salad");
  assert.equal(answerText({ type: "many", options }, ["o1", "o2"]), "Soup; Salad");
});
FIXTURE
mkdir -p "$(dirname 'test/summary.test.js')"
cat > 'test/summary.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { summarize, TooFewPeople } from "../src/summary.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const [canteen, leadership] = read("surveys");

test("only the last sheet of a person counts", () => {
  assert.deepEqual(summarize(canteen, read("sheets")), { people: 2, scales: { q1: 1 } });
});

test("an anonymous survey with few people is not shown", () => {
  assert.throws(() => summarize(leadership, read("sheets")), TooFewPeople);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
