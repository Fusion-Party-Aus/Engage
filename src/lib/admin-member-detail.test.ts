import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ObjectId } from "mongodb";
import { loadAdminMemberDetail } from "./admin-member-detail.ts";
import { createMemoryDb } from "./db.ts";
import type { SessionUser } from "./types.ts";

const memberId = new ObjectId().toHexString();
const now = new Date("2026-12-10T09:00:00Z");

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

const viewer: SessionUser = {
  memberId: new ObjectId().toHexString(),
  name: "Verifier",
  email: "verifier@example.org",
  role: "moderator",
  status: "verified",
  canParticipate: true,
  isStaff: true,
  isAdmin: false,
};

async function seed(db: ReturnType<typeof createMemoryDb>) {
  await db.collection("user").insertOne({
    _id: new ObjectId(memberId),
    name: "Ada Middle Lovelace",
    nameDisplayFormat: "first",
    email: "ada@example.org",
    createdAt: now,
  });
  await db.collection("proposals").insertOne({
    proposalId: "p1",
    slug: "housing",
    title: "Housing",
    authorId: memberId,
    stage: "decide",
    createdAt: now,
  });
  await db.collection("proposals").insertOne({
    proposalId: "p2",
    slug: "private-draft",
    title: "Private draft",
    authorId: memberId,
    stage: "propose",
    publicationScope: "private",
    createdAt: now,
  });
  await db.collection("comments").insertOne({
    commentId: "c1",
    proposalId: "p1",
    memberId,
    authorName: "Ada",
    stance: "support",
    createdAt: now,
  });
  await db.collection("amendments").insertOne({
    amendmentId: "a1",
    proposalId: "p1",
    authorId: memberId,
    title: "Amendment",
    createdAt: now,
  });
  await db.collection("proposal_votes").insertOne({
    ballotId: "proposal:p1",
    proposalId: "p1",
    memberId,
    authorName: "Ada",
    choice: "approve",
    reason: "a private reason",
    updatedAt: now,
  });
}

describe("admin member detail", () => {
  it("shows the full name for identity and the chosen format for public activity", async () => {
    const db = createMemoryDb();
    await seed(db);

    const detail = await loadAdminMemberDetail(db, memberId, admin, {
      showIdentifiableBallots: true,
    });

    assert.ok(detail);
    assert.equal(detail.member.name, "Ada Middle Lovelace");
    assert.equal(detail.nameDisplayFormat, "first");
    assert.equal(detail.publicName, "Ada");
    const serialized = JSON.stringify(detail.activity);
    assert.equal(serialized.includes("Ada Middle Lovelace"), false);
    assert.equal(serialized.includes("a private reason"), false);
    assert.equal(serialized.includes("approve"), false);
    assert.equal(detail.activityCount, 5);
  });

  it("omits vote activity without identifiable-ballot permission", async () => {
    const db = createMemoryDb();
    await seed(db);

    const detail = await loadAdminMemberDetail(db, memberId, viewer, {
      showIdentifiableBallots: false,
    });

    assert.equal(detail?.activityCount, 4);
    assert.equal(
      JSON.stringify(detail?.activity).includes("voted on"),
      false,
    );
  });

  it("hides private proposals from viewers who cannot open them", async () => {
    const db = createMemoryDb();
    await seed(db);
    const restricted: SessionUser = { ...viewer, isStaff: false, role: "member" };

    const detail = await loadAdminMemberDetail(db, memberId, restricted, {
      showIdentifiableBallots: false,
    });

    assert.equal(JSON.stringify(detail?.activity).includes("Private draft"), false);
  });

  it("returns null for an unknown account", async () => {
    const db = createMemoryDb();
    assert.equal(
      await loadAdminMemberDetail(db, new ObjectId().toHexString(), admin, {
        showIdentifiableBallots: true,
      }),
      null,
    );
  });
});
