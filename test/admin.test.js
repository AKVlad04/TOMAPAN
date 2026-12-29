import test from "node:test";
import assert from "node:assert/strict";
import { accounts, digest } from "../src/accounts.js";
import { browse, clash, find, sizes } from "../src/library.js";
import { isOfficial, nameRefusal } from "../src/names.js";
import { extraOf, readWords, saveProposals } from "../src/words.js";
import { database } from "./database.js";

const ME = "00000000-0000-4000-8000-000000000001", OTHER = "00000000-0000-4000-8000-000000000002";
async function world() {
  const DB = database(ME, OTHER), token = { me: "a".repeat(64), other: "b".repeat(64) };
  for (const [id, t] of [[ME, token.me], [OTHER, token.other]]) await DB.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, 0, ?)").bind(await digest(t), id, Date.now() + 1e6).run();
  const guard = { take: async () => 0, clear: async () => {}, hash: async (p) => `hash:${p}`, verify: async () => false, browseWords: async (...a) => browse(...a), findWord: async (...a) => find(...a), clashWord: async (...a) => clash(...a), sizesOf: async (...a) => sizes(...a) };
  const env = { DB, ADMIN_ID: ME, GUARD: { getByName: () => guard }, PROPOSALS: { getByName: () => ({ list: async () => [], clear: async () => {} }) }, SOCIAL: { getByName: () => ({ drop: async () => {} }) } };
  const call = async (who, method, path, body) => {
    const url = new URL(`https://joc.test/api/account${path}`), headers = { Origin: url.origin, "Content-Type": "application/json", ...(who && { Cookie: `__Host-tomapan=${token[who]}` }) };
    const res = await accounts(new Request(url, { method, headers, body: body && JSON.stringify(body) }), env, url);
    return { status: res.status, ...(await res.json()) };
  };
  return { DB, env, call };
}

test("administrarea cere sesiunea contului cu ADMIN_ID, la fiecare operație", async () => {
  const { env, call } = await world();
  const ops = [["GET", "/admin/proposals"], ["GET", "/admin/users"], ["GET", "/admin/stats"], ["GET", "/admin/log"], ["POST", "/admin/proposals"], ["POST", "/admin/words"], ["POST", "/admin/categories"], ["POST", "/admin/undo"], ["POST", `/admin/users/${ME}`]];
  for (const [m, p] of ops) {
    assert.equal((await call(null, m, p, m === "POST" ? {} : undefined)).status, 401, `${m} ${p}`);
    assert.equal((await call("other", m, p, m === "POST" ? {} : undefined)).status, 403, `${m} ${p}`);
  }
  assert.equal((await call("me", "GET", "/admin/users")).status, 200);
  env.ADMIN_ID = undefined; // configurarea lipsă nu deschide panoul nimănui
  assert.equal((await call("me", "GET", "/admin/users")).status, 403);
});

test("o propunere intră în dicționar abia după aprobare, iar anularea o scoate", async () => {
  const { DB, call } = await world(), cat = "frigider", known = async () => extraOf(await readWords(DB, [cat]), cat)?.keys.has("borcandezburuc") ?? false;
  await saveProposals(DB, [{ category: cat, id: "borcandezburuc", name: "Borcan de zburuc", voted: true, game: "g1", n: 1, forms: ["Borcan de zburuc", "borcan de zburuc"] }], 1);
  assert.equal(await known(), false);
  const { list } = await call("me", "GET", "/admin/proposals");
  assert.deepEqual([list.length, list[0].seen, list[0].games], [1, 2, 1]);
  assert.equal((await call("me", "POST", "/admin/proposals", { act: "aproba", items: [{ cat, key: "borcandezburuc" }] })).done, 1);
  assert.equal(await known(), true);
  const { n } = (await call("me", "GET", "/admin/log")).list[0];
  assert.equal((await call("me", "POST", "/admin/undo", { n })).status, 200);
  assert.equal(await known(), false);
  assert.equal((await call("me", "GET", "/admin/proposals")).list.length, 1);
});

test("suspendarea și parola temporară scot contul de peste tot; parola nu rămâne în istoric", async () => {
  const { DB, call } = await world();
  const { password } = await call("me", "POST", `/admin/users/${OTHER}`, { act: "parola" });
  assert.ok(password.length >= 8);
  assert.equal((await DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").bind(OTHER).first()).n, 0);
  assert.ok(!JSON.stringify((await DB.prepare("SELECT * FROM admin_log").all()).results).includes(password));
  assert.equal((await call("me", "POST", `/admin/users/${OTHER}`, { act: "suspenda" })).status, 200);
  assert.ok((await DB.prepare("SELECT suspended_at FROM users WHERE id = ?").bind(OTHER).first()).suspended_at);
  assert.equal((await call("me", "POST", `/admin/users/${ME}`, { act: "suspenda" })).status, 400);
});

test("numele conturilor și cele oficiale nu pot fi luate de alții", async () => {
  const DB = database("vlad");
  for (const n of ["vlad", " VLAD ", "V l a d", "vlád", "vl\u200bad"]) assert.ok(await nameRefusal(DB, n, null, false), n);
  assert.ok(await nameRefusal(DB, "vlad", "altul", "vlad"));
  assert.equal(await nameRefusal(DB, "Vlad", "vlad", "vlad"), null);
  assert.equal(await nameRefusal(DB, "Admin", "vlad", "vlad"), null);
  assert.equal(await nameRefusal(DB, "Vlăduț", null, false), null);
  for (const n of ["Admin", "ADMINISTRATOR", "System", "T0MAPAN", "Аdmin"]) assert.ok(isOfficial(n), n);
  assert.ok(await nameRefusal(DB, "Admin", null, false));
});
