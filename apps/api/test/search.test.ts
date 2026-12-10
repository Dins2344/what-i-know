import { randomUUID } from "node:crypto";
import { db, withUser } from "@app/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { search } from "../src/search";
import { axis, owner, seed } from "./helpers";

const alice = `test-search-a-${randomUUID()}`;
const bob = `test-search-b-${randomUUID()}`;

let ids: Record<string, string> = {};

beforeAll(async () => {
  for (const id of [alice, bob]) {
    await owner.query(
      `insert into "user" (id, name, email, email_verified, created_at, updated_at) values ($1, 'T', $1 || '@example.test', false, now(), now())`,
      [id],
    );
  }
  const [oldLease, newLease] = await seed(alice, "Lease.pdf", [
    { content: "Either party may terminate with 30 days notice.", vector: axis(0), current: false },
    { content: "Either party may terminate with 90 days notice.", vector: axis(0) },
  ]);
  // Tilted towards axis 0 so the policy is strictly nearer than the invoice: with equal distances the
  // index may return the two in either order, and this test failed intermittently.
  const tilted = axis(1).map((x, i) => (i === 0 ? 0.5 : x));
  const [policy] = await seed(alice, "Policy.pdf", [{ content: "Staff get 25 days of annual leave.", vector: tilted }]);
  const [invoice] = await seed(alice, "Invoice.pdf", [{ content: "Invoice INV-20931 totals 1,200.", vector: axis(2) }]);
  const [canary] = await seed(bob, "Bob.pdf", [{ content: "Bob's canary: terminate with 7 days notice.", vector: axis(0) }]);
  ids = { oldLease: oldLease!, newLease: newLease!, policy: policy!, invoice: invoice!, canary: canary! };
});

afterAll(async () => {
  await owner.query(`delete from "user" where id = any($1)`, [[alice, bob]]);
  await Promise.all([owner.end(), db.$client.end()]);
});

describe("search", () => {
  it("returns only the asking user's current chunks, nearest first", async () => {
    const found = await withUser(alice, (tx) => search(tx, { text: "terminate notice", vector: axis(0) }));
    expect(found.map((c) => c.id)).toEqual([ids.newLease, ids.policy, ids.invoice]);
    expect(found[0]).toMatchObject({ title: "Lease.pdf", versionNo: 2, page: 1, kind: "text" });
  });

  it("lifts an exact reference found by keyword above closer meanings, even in a wordy question", async () => {
    const found = await withUser(alice, (tx) => search(tx, { text: "What does invoice INV-20931 say?", vector: axis(0) }));
    expect(found[0]!.id).toBe(ids.invoice);
  });

  it("finds nothing when no user is set: isolation fails closed", async () => {
    expect(await db.transaction((tx) => search(tx, { text: "terminate", vector: axis(0) }))).toEqual([]);
  });
});
