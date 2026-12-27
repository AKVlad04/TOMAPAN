import assert from "node:assert/strict";
import test from "node:test";
import { friendIds, readFriends, readPerson, relate, searchUsers } from "../src/social.js";
import { database } from "./database.js";

const ids = (list) => list.map((p) => p.id);
const relation = async (db, me, other, act) => (await relate(db, me, other, act, 1)).relation;

test("cerere, acceptare și eliminare: relația e la fel văzută din ambele părți", async () => {
  const db = database("ana", "dan");
  assert.equal(await relation(db, "ana", "dan", "add"), "sent");
  assert.equal(await relation(db, "ana", "dan", "accept"), "sent"); // nu își poate accepta singură cererea
  assert.deepEqual(await friendIds(db, "ana"), []);
  assert.deepEqual(ids((await readFriends(db, "dan")).incoming), ["ana"]);
  assert.equal(await relation(db, "dan", "ana", "accept"), "friend");
  assert.deepEqual([await friendIds(db, "ana"), await friendIds(db, "dan")], [["dan"], ["ana"]]);
  assert.equal(await relation(db, "ana", "dan", "remove"), null);
  assert.equal(db.rows("links"), 0);
  // Două cereri care se încrucișează devin prietenie la primul „acceptă”.
  await relate(db, "ana", "dan", "add", 1);
  assert.equal(await relation(db, "dan", "ana", "add"), "friend");
  assert.equal(await relate(db, "ana", "ana", "add", 1), null);
});

test("blocarea rupe prietenia, ascunde ambele conturi și nu se vede din partea celuilalt", async () => {
  const db = database("ana", "dan");
  await relate(db, "ana", "dan", "add", 1);
  await relate(db, "dan", "ana", "accept", 1);
  assert.equal(await relation(db, "ana", "dan", "block"), "blocked");
  assert.deepEqual([await friendIds(db, "ana"), await friendIds(db, "dan")], [[], []]);
  assert.deepEqual(await readPerson(db, "dan", "ana"), { id: "ana", closed: true, relation: null });
  assert.deepEqual([await searchUsers(db, "dan", "ana"), await searchUsers(db, "ana", "dan")], [[], []]);
  // Cererea lui rămâne „trimisă”, iar ea o vede abia dacă îl deblochează.
  assert.equal(await relation(db, "dan", "ana", "add"), "sent");
  assert.deepEqual((await readFriends(db, "ana")).incoming, []);
  assert.equal(await relation(db, "ana", "dan", "add"), "blocked");
  assert.equal(await relation(db, "ana", "dan", "unblock"), "incoming");
});

test("profilul ascuns îl văd doar prietenii, iar căutarea respectă setarea", async () => {
  const db = database("ana", "dan");
  await db.prepare("UPDATE users SET profile_visible = 0, searchable = 0 WHERE id = ?").bind("ana").all();
  assert.deepEqual(await readPerson(db, "dan", "ana"), { id: "ana", closed: true, relation: null });
  assert.deepEqual(await readPerson(db, "dan", "nimeni"), { id: "nimeni", closed: true, relation: null });
  assert.deepEqual(await searchUsers(db, "dan", "an"), []);
  await relate(db, "dan", "ana", "add", 1);
  assert.equal((await readFriends(db, "dan")).sent[0].username, null);
  await relate(db, "ana", "dan", "accept", 1);
  assert.equal((await readPerson(db, "dan", "ana")).username, "ana");
});
