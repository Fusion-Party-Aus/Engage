import { ObjectId, type Db } from "mongodb";
import {
  buildActivityTimeline,
  type ActivityTimelineEvent,
  type ActivityTimelineGroup,
} from "./activity-timeline.ts";
import { listMembers } from "./members-store.ts";
import {
  canViewProposal,
  normalizeProposalDoc,
} from "./proposal-helpers.ts";
import {
  formatDisplayName,
  parseNameDisplayFormat,
  type NameDisplayFormat,
} from "./name-display.ts";
import type { MemberRecord, SessionUser } from "./types.ts";
import { PROPOSAL_VOTES } from "./vote-storage.ts";

export interface AdminMemberDetail {
  member: MemberRecord;
  nameDisplayFormat: NameDisplayFormat;
  publicName: string;
  bio: string;
  profileVisible: boolean;
  activity: ActivityTimelineGroup[];
  activityCount: number;
}

export interface AdminMemberDetailOptions {
  showIdentifiableBallots: boolean;
}

export async function loadAdminMemberDetail(
  db: Db,
  memberId: string,
  viewer: SessionUser,
  { showIdentifiableBallots }: AdminMemberDetailOptions,
): Promise<AdminMemberDetail | null> {
  if (!/^[a-f0-9]{24}$/.test(memberId)) return null;

  const [member, account] = await Promise.all([
    listMembers(db, "").then(
      (members) => members.find((row) => row.memberId === memberId) ?? null,
    ),
    db.collection("user").findOne(
      { _id: new ObjectId(memberId) },
      { projection: { name: 1, nameDisplayFormat: 1, bio: 1, profileVisible: 1 } },
    ),
  ]);
  if (!member || !account) return null;

  const nameDisplayFormat = parseNameDisplayFormat(account.nameDisplayFormat);
  const canonicalName = member.name || String(account.name ?? "");
  const publicName = formatDisplayName(canonicalName, nameDisplayFormat) || "Member";

  const [comments, proposals, amendments, votes] = await Promise.all([
    db
      .collection("comments")
      .find({ memberId, deletedAt: { $exists: false } })
      .project({ commentId: 1, proposalId: 1, createdAt: 1, stance: 1 })
      .toArray(),
    db
      .collection("proposals")
      .find({ authorId: memberId })
      .project({ proposalId: 1, slug: 1, title: 1, stage: 1, createdAt: 1 })
      .toArray(),
    db
      .collection("amendments")
      .find({ authorId: memberId })
      .project({ amendmentId: 1, proposalId: 1, title: 1, createdAt: 1 })
      .toArray(),
    showIdentifiableBallots
      ? db
          .collection(PROPOSAL_VOTES)
          .find({ memberId })
          .project({ proposalId: 1, updatedAt: 1, ballotId: 1 })
          .toArray()
      : Promise.resolve([]),
  ]);

  const proposalIds = [
    ...new Set(
      [
        ...comments.map((row) => String(row.proposalId ?? "")),
        ...proposals.map((row) => String(row.proposalId ?? "")),
        ...amendments.map((row) => String(row.proposalId ?? "")),
        ...votes.map((row) => String(row.proposalId ?? "")),
      ].filter(Boolean),
    ),
  ];
  const proposalDocs = proposalIds.length
    ? await db
        .collection("proposals")
        .find({ proposalId: { $in: proposalIds } })
        .project({
          proposalId: 1,
          slug: 1,
          title: 1,
          stage: 1,
          publicationScope: 1,
          originatingBranchId: 1,
          jurisdictionBranchId: 1,
          authorId: 1,
        })
        .toArray()
    : [];
  const visibleProposals = new Map(
    proposalDocs
      .map((row) => normalizeProposalDoc(row))
      .filter((proposal) => canViewProposal(proposal, viewer))
      .map((proposal) => [proposal.proposalId, proposal]),
  );
  const linkFor = (proposalId: string) => {
    const proposal = visibleProposals.get(proposalId);
    return proposal?.slug ? `/proposals/${proposal.slug}/` : undefined;
  };
  const titleFor = (proposalId: string) =>
    visibleProposals.get(proposalId)?.title ?? proposalId;

  const events: ActivityTimelineEvent[] = [];
  for (const proposal of proposals) {
    const proposalId = String(proposal.proposalId ?? "");
    if (!visibleProposals.has(proposalId)) continue;
    const date = proposal.createdAt instanceof Date ? proposal.createdAt : null;
    if (!date) continue;
    events.push({
      id: `proposal-${proposalId}`,
      date,
      actor: publicName,
      action: "submitted",
      target: titleFor(proposalId),
      href: linkFor(proposalId),
      kind: "proposal",
    });
  }
  for (const comment of comments) {
    const proposalId = String(comment.proposalId ?? "");
    if (!visibleProposals.has(proposalId)) continue;
    const date = comment.createdAt instanceof Date ? comment.createdAt : null;
    if (!date) continue;
    const href = linkFor(proposalId);
    events.push({
      id: `comment-${String(comment.commentId)}`,
      date,
      actor: publicName,
      action: "contributed to",
      target: titleFor(proposalId),
      href: href ? `${href}#deliberation` : undefined,
      kind: "contribution",
      badge: String(comment.stance ?? ""),
    });
  }
  for (const amendment of amendments) {
    const proposalId = String(amendment.proposalId ?? "");
    if (!visibleProposals.has(proposalId)) continue;
    const date = amendment.createdAt instanceof Date ? amendment.createdAt : null;
    if (!date) continue;
    events.push({
      id: `amendment-${String(amendment.amendmentId)}`,
      date,
      actor: publicName,
      action: "suggested an amendment to",
      target: titleFor(proposalId),
      href: linkFor(proposalId),
      kind: "amendment",
    });
  }
  for (const vote of votes) {
    const proposalId = String(vote.proposalId ?? "");
    if (!visibleProposals.has(proposalId)) continue;
    const date = vote.updatedAt instanceof Date ? vote.updatedAt : null;
    if (!date) continue;
    events.push({
      id: `vote-${String(vote.ballotId ?? proposalId)}-${memberId}`,
      date,
      actor: publicName,
      action: "voted on",
      target: titleFor(proposalId),
      href: linkFor(proposalId),
      kind: "vote",
    });
  }

  return {
    member,
    nameDisplayFormat,
    publicName,
    bio: typeof account.bio === "string" ? account.bio : "",
    profileVisible: account.profileVisible !== false,
    activity: buildActivityTimeline(events),
    activityCount: events.length,
  };
}
