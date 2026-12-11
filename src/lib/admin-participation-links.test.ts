import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadAdminParticipation } from "./admin-participation.ts";
import { buildActivityTimeline } from "./activity-timeline.ts";
import { createMemoryDb } from "./db.ts";

const now = new Date("2026-12-10T09:00:00Z");
const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
const proposals = [
  {
    proposalId: "p1",
    slug: "housing",
    title: "Housing",
    authorId: "author-1",
    authorName: "Author One",
    createdAt: now.toISOString(),
  },
];

async function seed(db: ReturnType<typeof createMemoryDb>) {
  await db.collection("proposal_votes").insertOne({
    ballotId: "proposal:p1",
    proposalId: "p1",
    memberId: "voter-1",
    authorName: "Voting Member",
    choice: "approve",
    updatedAt: now,
  });
  await db.collection("proposal_votes").insertOne({
    ballotId: "proposal:p1",
    proposalId: "p1",
    voterBlindIndex: "blind-1",
    voteEnvelope: { payload: "sealed" },
    updatedAt: now,
  });
  await db.collection("comments").insertOne({
    commentId: "c1",
    proposalId: "p1",
    memberId: "commenter-1",
    authorName: "Commenting Member",
    createdAt: now,
  });
}

describe("admin participation member links", () => {
  it("links identifiable actors and leaves anonymous votes unlinked", async () => {
    const db = createMemoryDb();
    await seed(db);
    const linked: string[] = [];

    const result = await loadAdminParticipation(db, proposals, {
      showIdentifiableBallots: true,
      windowStart,
      memberHref: (memberId) => {
        linked.push(memberId);
        return `/admin/members/${memberId}/`;
      },
    });

    const byActor = new Map(result.events.map((event) => [event.actor, event]));
    assert.equal(
      byActor.get("Voting Member")?.actorHref,
      "/admin/members/voter-1/",
    );
    assert.equal(
      byActor.get("Commenting Member")?.actorHref,
      "/admin/members/commenter-1/",
    );
    assert.equal(
      byActor.get("Author One")?.actorHref,
      "/admin/members/author-1/",
    );
    assert.equal(byActor.get("A member")?.actorHref, undefined);
    assert.deepEqual(linked.sort(), ["author-1", "commenter-1", "voter-1"]);

    const timeline = buildActivityTimeline(result.events);
    assert.equal(
      timeline[0]?.events.find((event) => event.actor === "Voting Member")
        ?.actorHref,
      "/admin/members/voter-1/",
    );
  });

  it("renders no member links without directory permission", async () => {
    const db = createMemoryDb();
    await seed(db);

    const result = await loadAdminParticipation(db, proposals, {
      showIdentifiableBallots: true,
      windowStart,
    });

    assert.equal(result.events.length > 0, true);
    assert.equal(
      result.events.some((event) => event.actorHref !== undefined),
      false,
    );
  });
});
