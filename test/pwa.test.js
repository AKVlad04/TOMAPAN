import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";

test("service worker-ul ține toate modulele și doar fișiere care există", () => {
  const source = readFileSync("public/sw.js", "utf8"), files = [...source.split("];")[0].matchAll(/"(\/[^"]*)"/g)].map((m) => m[1]);
  for (const f of files) assert.ok(existsSync(`public${f === "/" ? "/index.html" : f}`), f);
  const modules = readdirSync("public", { recursive: true }).map((f) => `/${f.replaceAll("\\", "/")}`).filter((f) => f.endsWith(".js") && f !== "/sw.js" && f !== "/admin.js"); // panoul îl încarcă doar administratorul
  for (const f of modules) assert.ok(files.includes(f), `${f} lipsește din public/sw.js`);
});
