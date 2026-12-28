set -eu
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# tool-rental

The web page of our tool rental.

- `src/search.js` `search(tools, query)` returns the tools that fit, the best one first
- `src/page.js` `searchPage(tools, query)` the page with the results as HTML
- `src/tools.js` loads `data/tools.json`
- `bin/search.js` searches on the command line, for example `node bin/search.js drill`

`data/tools.json` is written by the people in the workshop: `number` is on the sticker of the machine, `aka` are other names
that customers use for it, `about` is the text on the page.

`data/calls.csv` is the list that the counter kept in November: what somebody had typed into the search, how many
results there were, and the machine that the person wanted when they called.
FIXTURE
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "tool-rental", "private": true, "type": "module", "scripts": { "test": "node --test", "search": "node bin/search.js" } }
FIXTURE
mkdir -p "$(dirname 'bin/search.js')"
cat > 'bin/search.js' <<'FIXTURE'
import { search } from "../src/search.js";
import { loadTools } from "../src/tools.js";

for (const tool of search(loadTools(), process.argv.slice(2).join(" "))) console.log(`${tool.number}  ${tool.name}`);
FIXTURE
mkdir -p "$(dirname 'data/calls.csv')"
cat > 'data/calls.csv' <<'FIXTURE'
typed,results,wanted
chainsaw,0,CH-410
cordless drill,0,CD-118
drill cordless,0,CD-118
saw,3,CS-330
jackhammer,0,DH-510
chain saw,0,CH-410
presure washer,0,PW-150
hd204,0,HD-204
drill,3,CD-118
HD 204,0,HD-204
Karcher,0,PW-150
jackhamer,0,DH-510
tile cuter,0,TC-600
bbq,0,GR-090
cement mixer,0,CM-140
concrete mixer ,0,CM-140
FIXTURE
mkdir -p "$(dirname 'data/tools.json')"
cat > 'data/tools.json' <<'FIXTURE'
[
  { "number": "WB-200", "name": "Workbench", "aka": [], "about": "Folds up, with clamps. Good for work with a saw or a drill.", "perDay": 900 },
  { "number": "CD-118", "name": "Cordless drill 18 V", "aka": ["battery drill", "cordless screwdriver"], "about": "With two batteries and a case.", "perDay": 1500 },
  { "number": "HD-204", "name": "Hammer drill", "aka": ["impact drill"], "about": "For brick and stone. Bits are not included.", "perDay": 1900 },
  { "number": "DH-510", "name": "Demolition hammer", "aka": ["jackhammer", "breaker"], "about": "15 kg, for concrete floors and walls.", "perDay": 4900 },
  { "number": "CS-330", "name": "Circular saw", "aka": ["skill saw"], "about": "Cuts boards up to 65 mm.", "perDay": 1800 },
  { "number": "CH-410", "name": "Chainsaw", "aka": [], "about": "With petrol engine. Only with a certificate.", "perDay": 3500 },
  { "number": "PW-150", "name": "Pressure washer", "aka": ["power washer", "karcher"], "about": "150 bar, for terraces and cars.", "perDay": 2900 },
  { "number": "FS-220", "name": "Floor sander", "aka": ["parquet sander"], "about": "For wooden floors. Paper is paid by the sheet.", "perDay": 3900 },
  { "number": "TC-600", "name": "Tile cutter", "aka": [], "about": "For tiles up to 60 cm.", "perDay": 1600 },
  { "number": "GR-090", "name": "Party grill", "aka": ["barbecue", "bbq"], "about": "Gas, for 30 people. The bottle is extra.", "perDay": 4500 },
  { "number": "LD-700", "name": "Ladder 7 m", "aka": [], "about": "Aluminium, in two parts.", "perDay": 1200 },
  { "number": "CM-140", "name": "Concrete mixer", "aka": ["cement mixer"], "about": "140 litres, runs on 230 V.", "perDay": 2700 }
]
FIXTURE
mkdir -p "$(dirname 'src/page.js')"
cat > 'src/page.js' <<'FIXTURE'
import { search } from "./search.js";

const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** The page with the results. Without a query it shows all machines. */
export function searchPage(tools, query) {
  const found = query.trim() === "" ? tools : search(tools, query);
  const items = found.map((tool) => `<li>${escape(tool.name)} (${tool.number}), ${(tool.perDay / 100).toFixed(2)} per day</li>`);
  const body = items.length ? `<ul>${items.join("")}</ul>` : `<p>Nothing found for "${escape(query)}". Call us!</p>`;
  return `<h1>Tools</h1>${body}`;
}
FIXTURE
mkdir -p "$(dirname 'src/search.js')"
cat > 'src/search.js' <<'FIXTURE'
/** The tools that fit a query, the best one first. */
export function search(tools, query) {
  return tools.filter((tool) => tool.name.includes(query) || tool.about.includes(query));
}
FIXTURE
mkdir -p "$(dirname 'src/tools.js')"
cat > 'src/tools.js' <<'FIXTURE'
import { readFileSync } from "node:fs";

/** All machines of the rental: [{ number, name, aka, about, perDay }], perDay in cents. */
export const loadTools = () => JSON.parse(readFileSync(new URL("../data/tools.json", import.meta.url), "utf8"));
FIXTURE
mkdir -p "$(dirname 'test/search.test.js')"
cat > 'test/search.test.js' <<'FIXTURE'
import assert from "node:assert/strict";
import { test } from "node:test";
import { searchPage } from "../src/page.js";
import { search } from "../src/search.js";
import { loadTools } from "../src/tools.js";

const tools = loadTools();

test("finds a tool by its name", () => {
  assert.deepEqual(search(tools, "Tile cutter").map((t) => t.number), ["TC-600"]);
});

test("a page without results says so and shows what was typed", () => {
  assert.equal(searchPage(tools, "<xyz>"), '<h1>Tools</h1><p>Nothing found for "&lt;xyz&gt;". Call us!</p>');
});

test("a page without a query shows all machines", () => {
  assert.equal(searchPage(tools, " ").match(/<li>/g).length, tools.length);
});
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
