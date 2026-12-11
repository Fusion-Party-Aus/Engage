import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ObjectId } from "mongodb";
import { createMemoryDb } from "./db.ts";
import { propagateMemberDisplayName } from "./member-name-propagation.ts";
import { saveMember } from "./members-store.ts";
import type { SessionUser } from "./types.ts";

const memberId = new ObjectId().toHexString();
const otherId = new ObjectId().toHexString();
const oldName = "Ada Middle Lovelace";
const newName = "Ada Lovelace";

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

const member: SessionUser = {
  memberId,
  name: oldName,
  email: "ada@example.org",
  role: "member",
  status: "verified",
  canParticipate: true,
  isStaff: false,
  isAdmin: false,
};

async function seed(db: ReturnType<typeof createMemoryDb>) {
  await db.collection("user").insertOne({
    _id: new ObjectId(admin.memberId),
    name: admin.name,
    email: admin.email,
  });
  await db.collection("user").insertOne({
    _id: new ObjectId(memberId),
    name: oldName,
    email: member.email,
  });
  await db.collection("comments").insertOne({
    commentId: "c1",
    memberId,
    authorName: oldName,
  });
  await db.collection("comments").insertOne({
    commentId: "c2",
    memberId: otherId,
    authorName: oldName,
  });
  await db.collection("comments").insertOne({
    commentId: "c3",
    memberId: otherId,
    authorName: "Other Member",
    feedback: {
      status: "incorporated",
      updatedBy: memberId,
      updatedByName: oldName,
    },
    feedbackHistory: [
      { action: "incorporated", updatedBy: memberId, updatedByName: oldName },
      { action: "considered", updatedBy: otherId, updatedByName: "Other Member" },
    ],
  });
  await db.collection("proposals").insertOne({
    proposalId: "p1",
    authorId: memberId,
    authorName: oldName,
    ballotRevisionId: "rev-1",
  });
  await db.collection("proposal_votes").insertOne({
    ballotId: "proposal:p1",
    proposalId: "p1",
    revisionId: "rev-1",
    memberId,
    authorName: oldName,
    choice: "approve",
  });
  await db.collection("proposal_votes").insertOne({
    ballotId: "proposal:p1",
    proposalId: "p1",
    revisionId: "rev-1",
    voteEnvelope: { payload: "sealed" },
    voterBlindIndex: "blind-1",
  });
  await db.collection("pending_vote_preferences").insertOne({
    ballotId: "proposal:p1",
    proposalId: "p1",
    memberId,
    authorName: oldName,
    choice: "abstain",
  });
  await db.collection("sense_comments").insertOne({
    commentId: "s1",
    memberId,
    authorName: oldName,
  });
  await db.collection("sense_comments").insertOne({
    commentId: "s2",
    memberId: otherId,
    authorName: oldName,
  });
}

describe("member display name propagation", () => {
  it("updates historical public attributions for the renamed member only", async () => {
    const db = createMemoryDb();
    await seed(db);

    await propagateMemberDisplayName(db, memberId, oldName, newName);

    const comments = await db.collection("comments").find({}).toArray();
    assert.equal(comments[0]?.authorName, newName);
    assert.equal(comments[1]?.authorName, oldName);
    assert.equal((comments[2]?.feedback as { updatedByName: string }).updatedByName, newName);
    const history = comments[2]?.feedbackHistory as Array<{ updatedByName: string }>;
    assert.equal(history[0]?.updatedByName, newName);
    assert.equal(history[1]?.updatedByName, "Other Member");

    assert.equal(
      (await db.collection("proposals").findOne({ proposalId: "p1" }))?.authorName,
      newName,
    );
    assert.equal(
      (await db.collection("proposals").findOne({ proposalId: "p1" }))?.ballotRevisionId,
      "rev-1",
    );

    const votes = await db.collection("proposal_votes").find({}).toArray();
    const plaintext = votes.find((vote) => vote.memberId === memberId);
    assert.equal(plaintext?.authorName, newName);
    assert.equal(plaintext?.choice, "approve");
    assert.equal(plaintext?.revisionId, "rev-1");
    const encrypted = votes.find((vote) => vote.voteEnvelope);
    assert.equal(encrypted?.authorName, undefined);
    assert.equal(encrypted?.memberId, undefined);

    const pending = await db.collection("pending_vote_preferences").findOne({ memberId });
    assert.equal(pending?.authorName, newName);
    assert.equal(pending?.choice, "abstain");

    const senseComments = await db.collection("sense_comments").find({}).toArray();
    assert.equal(senseComments.find((row) => row.commentId === "s1")?.authorName, newName);
    assert.equal(senseComments.find((row) => row.commentId === "s2")?.authorName, oldName);
  });

  it("does nothing when the displayed name is unchanged", async () => {
    const db = createMemoryDb();
    await seed(db);

    await propagateMemberDisplayName(db, memberId, oldName, oldName);

    assert.equal(
      (await db.collection("comments").findOne({ commentId: "c1" }))?.authorName,
      oldName,
    );
  });

  it("renames through member administration without altering ballot records", async () => {
    const db = createMemoryDb();
    await seed(db);

    await saveMember(db, admin, { memberId, name: newName }, false);

    const account = await db.collection("user").findOne({ _id: new ObjectId(memberId) });
    assert.equal(account?.name, newName);
    assert.equal(
      (await db.collection("comments").findOne({ commentId: "c1" }))?.authorName,
      newName,
    );
    const vote = await db.collection("proposal_votes").findOne({ memberId });
    assert.equal(vote?.authorName, newName);
    assert.equal(vote?.choice, "approve");
    assert.equal(vote?.ballotId, "proposal:p1");
  });

  it("rejects a rename from an administrator without member verification permission", async () => {
    const db = createMemoryDb();
    await seed(db);

    await assert.rejects(
      () => saveMember(db, member, { memberId, name: newName }, false),
      /Member verification permission required/,
    );
    assert.equal(
      (await db.collection("user").findOne({ _id: new ObjectId(memberId) }))?.name,
      oldName,
    );
  });
});
