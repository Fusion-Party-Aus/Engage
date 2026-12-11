import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ObjectId } from "mongodb";
import { createMemoryDb } from "./db.ts";
import {
  formatDisplayName,
  parseNameDisplayFormat,
  validNameDisplayFormat,
} from "./name-display.ts";
import { saveMemberProfile } from "./member-profile.ts";
import { saveMember } from "./members-store.ts";
import type { SessionUser } from "./types.ts";

const memberId = new ObjectId().toHexString();
const fullName = "Ada Middle Lovelace";

const admin: SessionUser = {
  memberId: new ObjectId().toHexString(),
  name: "Admin User",
  email: "admin@example.org",
  role: "administrator",
  status: "verified",
  canParticipate: true,
  isStaff: true,
  isAdmin: true,
};

const owner: SessionUser = {
  memberId,
  name: fullName,
  email: "ada@example.org",
  role: "member",
  status: "verified",
  canParticipate: true,
  isStaff: false,
  isAdmin: false,
};

async function seed(db: ReturnType<typeof createMemoryDb>) {
  await db.collection("user").insertOne({
    _id: new ObjectId(memberId),
    name: fullName,
    nameDisplayFormat: "full",
    email: owner.email,
  });
  await db.collection("comments").insertOne({
    commentId: "c1",
    memberId,
    authorName: fullName,
  });
}

describe("name display formatting", () => {
  it("formats each option from the same full name", () => {
    assert.equal(formatDisplayName(fullName, "full"), fullName);
    assert.equal(formatDisplayName(fullName, "first"), "Ada");
    assert.equal(formatDisplayName(fullName, "initialLast"), "A. Lovelace");
    assert.equal(formatDisplayName("Ada", "initialLast"), "Ada");
    assert.equal(formatDisplayName("  Ada   Middle  ", "full"), "Ada Middle");
  });

  it("defaults unknown stored values to the full name", () => {
    assert.equal(parseNameDisplayFormat("first"), "first");
    assert.equal(parseNameDisplayFormat(undefined), "full");
    assert.equal(parseNameDisplayFormat("nickname"), "full");
    assert.equal(validNameDisplayFormat("nickname"), null);
  });

  it("propagates a member's chosen format to stored attributions", async () => {
    const db = createMemoryDb();
    await seed(db);

    const saved = await saveMemberProfile(db, owner, {
      nameDisplayFormat: "first",
    });

    assert.equal(saved.nameDisplayFormat, "first");
    assert.equal(
      (await db.collection("comments").findOne({ commentId: "c1" }))?.authorName,
      "Ada",
    );
    const account = await db.collection("user").findOne({ _id: new ObjectId(memberId) });
    assert.equal(account?.name, fullName);
    assert.equal(account?.nameDisplayFormat, "first");
  });

  it("uses the chosen format when an administrator renames a member", async () => {
    const db = createMemoryDb();
    await seed(db);
    await db.collection("user").updateOne(
      { _id: new ObjectId(memberId) },
      { $set: { nameDisplayFormat: "initialLast" } },
    );
    await db.collection("comments").updateOne(
      { commentId: "c1" },
      { $set: { authorName: "A. Lovelace" } },
    );

    await saveMember(db, admin, { memberId, name: "Grace Middle Hopper" }, false);

    assert.equal(
      (await db.collection("comments").findOne({ commentId: "c1" }))?.authorName,
      "G. Hopper",
    );
    assert.equal(
      (await db.collection("user").findOne({ _id: new ObjectId(memberId) }))?.name,
      "Grace Middle Hopper",
    );
  });
});
