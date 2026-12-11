import type { Db } from "mongodb";

const ATTRIBUTION_COLLECTIONS = [
  { collection: "comments", memberField: "memberId" },
  { collection: "proposals", memberField: "authorId" },
  { collection: "proposal_votes", memberField: "memberId" },
  { collection: "pending_vote_preferences", memberField: "memberId" },
  { collection: "sense_comments", memberField: "memberId" },
] as const;

type FeedbackEntry = Record<string, unknown> & {
  updatedBy?: unknown;
  updatedByName?: unknown;
};

export async function propagateMemberDisplayName(
  db: Db,
  memberId: string,
  previousName: string,
  nextName: string,
): Promise<void> {
  if (!previousName || previousName === nextName) return;

  await Promise.all(
    ATTRIBUTION_COLLECTIONS.map(async ({ collection, memberField }) => {
      const col = db.collection(collection);
      const rows = await col
        .find({ [memberField]: memberId, authorName: previousName })
        .project({ _id: 1, authorName: 1 })
        .toArray();
      await Promise.all(
        rows.map((row) =>
          col.updateOne(
            { _id: row._id },
            { $set: { authorName: nextName } },
          ),
        ),
      );
    }),
  );

  const comments = db.collection("comments");
  const rows = await comments
    .find({})
    .project({ _id: 1, feedback: 1, feedbackHistory: 1 })
    .toArray();
  for (const row of rows) {
    const changes: Record<string, unknown> = {};
    const feedback = row.feedback as FeedbackEntry | undefined;
    if (
      feedback &&
      feedback.updatedBy === memberId &&
      feedback.updatedByName === previousName
    ) {
      changes.feedback = { ...feedback, updatedByName: nextName };
    }
    const history = row.feedbackHistory as FeedbackEntry[] | undefined;
    if (
      Array.isArray(history) &&
      history.some(
        (entry) =>
          entry?.updatedBy === memberId &&
          entry?.updatedByName === previousName,
      )
    ) {
      changes.feedbackHistory = history.map((entry) =>
        entry?.updatedBy === memberId &&
        entry?.updatedByName === previousName
          ? { ...entry, updatedByName: nextName }
          : entry,
      );
    }
    if (Object.keys(changes).length > 0) {
      await comments.updateOne({ _id: row._id }, { $set: changes });
    }
  }
}
