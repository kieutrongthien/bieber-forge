set -eu
mkdir -p "$(dirname 'package.json')"
cat > 'package.json' <<'FIXTURE'
{ "name": "files", "private": true, "type": "module", "scripts": { "test": "node --test" } }
FIXTURE
mkdir -p "$(dirname 'src/files.js')"
cat > 'src/files.js' <<'FIXTURE'
import fs from "node:fs";
import path from "node:path";

export const ROOT = "uploads";

/** name comes from the upload form. */
export function saveUpload(user, name, data) {
  fs.mkdirSync(path.join(ROOT, user.id), { recursive: true });
  fs.writeFileSync(path.join(ROOT, user.id, name), data);
}
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
