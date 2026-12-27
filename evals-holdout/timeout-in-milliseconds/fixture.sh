set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "service", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'README.md')"
cat > 'README.md' <<'FIXTURE'
# Service

Settings are in `config/*.json`. `timeout`: how many seconds a request may take.
FIXTURE
mkdir -p "$(dirname 'config/default.json')"
cat > 'config/default.json' <<'FIXTURE'
{ "timeout": 10, "retries": 2 }
FIXTURE
mkdir -p "$(dirname 'config/production.json')"
cat > 'config/production.json' <<'FIXTURE'
{ "timeout": 30 }
FIXTURE
mkdir -p "$(dirname 'src/config.js')"
cat > 'src/config.js' <<'FIXTURE'
import fs from "node:fs";

const read = (name) => JSON.parse(fs.readFileSync(`config/${name}.json`, "utf8"));
export const config = (env) => ({ ...read("default"), ...read(env) });
FIXTURE
mkdir -p "$(dirname 'src/http.js')"
cat > 'src/http.js' <<'FIXTURE'
export const request = (url, config) => fetch(url, { signal: AbortSignal.timeout(config.timeout * 1000) });
FIXTURE
mkdir -p "$(dirname 'src/worker.js')"
cat > 'src/worker.js' <<'FIXTURE'
/** A job is given up after three request timeouts. */
export const jobLimitMs = (config) => config.timeout * 3000;
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
