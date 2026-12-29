// Builds dist/wait-<version>.zip for the Chrome Web Store.
// The store assigns its own ID and rejects a manifest with "key", so the copy goes without it.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const out = join(root, "dist"), stage = join(out, "stage");
rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const item of ["_locales", "content", "fonts", "icons", "pages", "shared", "worker.js", "LICENSE"]) {
  cpSync(join(root, item), join(stage, item), { recursive: true, filter: (f) => !f.endsWith("icon.svg") });
}
delete manifest.key;
writeFileSync(join(stage, "manifest.json"), JSON.stringify(manifest, null, 2));
const zip = join(out, `wait-${manifest.version}.zip`);
execFileSync("python3", ["-c", "import shutil,sys; shutil.make_archive(sys.argv[1][:-4],'zip',sys.argv[2])", zip, stage]);
rmSync(stage, { recursive: true });
console.log(zip);
