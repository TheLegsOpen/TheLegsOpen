import type { CollectionConfig } from "payload";

/**
 * One row per hole-score change, written by the scoring code and never by hand: Scorecards'
 * afterChange hook logs every change that lands (phone, the scorecard admin field, the Group Scoring
 * tool), and /api/scoring/save logs a phone's change it refused -- a clash with another phone or an
 * admin, or a card already signed.
 *
 * The organiser reads it as a list: filter by player or championship for a card's history, or by
 * Outcome = Conflict and Resolved = off for the scores that need a decision. Resolving means
 * correcting the scorecard if needed, then ticking Resolved here.
 *
 * Admin-only, like the live-blog trigger log. lockDocuments is off so this collection needs no
 * column on payload_locked_documents_rels -- nobody edits these rows side by side.
 */
export const ScoreChanges: CollectionConfig = {
  slug: "score-changes",
  labels: { singular: "Score Change", plural: "Score Changes" },
  lockDocuments: false,
  admin: {
    useAsTitle: "id",
    defaultColumns: ["changedAt", "player", "holeNumber", "before", "after", "outcome", "scorer", "source", "resolved"],
    listSearchableFields: ["scorer"],
    description:
      "Every change to a hole score: who, when, and from what to what. Conflict means a phone sent a different score from one already saved by someone else -- the saved score was kept, and the phone's is shown under After. Filter Outcome = Conflict to see what needs checking; correct the scorecard if needed, then tick Resolved.",
  },
  access: {
    read: ({ req }) => Boolean(req.user),
    create: ({ req }) => Boolean(req.user),
    update: ({ req }) => Boolean(req.user),
    delete: ({ req }) => Boolean(req.user),
  },
  defaultSort: "-changedAt",
  fields: [
    { name: "scorecard", type: "relationship", relationTo: "scorecards", required: true, admin: { readOnly: true } },
    { name: "player", type: "relationship", relationTo: "players", admin: { readOnly: true } },
    { name: "championship", type: "relationship", relationTo: "championships", admin: { readOnly: true } },
    { name: "teeTimeRound", type: "relationship", relationTo: "tee-time-rounds", admin: { readOnly: true, description: "Set for a practice-round card." } },
    { name: "holeNumber", label: "Hole", type: "number", required: true, admin: { readOnly: true } },
    { name: "before", type: "text", admin: { readOnly: true, description: "The score before the change: a number, NR, or – for blank." } },
    { name: "after", type: "text", admin: { readOnly: true, description: "The score after the change -- or, for a conflict or a signed card, the score the phone tried to save." } },
    {
      name: "outcome",
      type: "select",
      required: true,
      defaultValue: "applied",
      admin: { readOnly: true },
      options: [
        { label: "Saved", value: "applied" },
        { label: "Conflict (not saved)", value: "conflict" },
        { label: "Card signed (not saved)", value: "rejected-signed" },
      ],
    },
    {
      name: "source",
      type: "select",
      required: true,
      admin: { readOnly: true },
      options: [
        { label: "Phone", value: "phone" },
        { label: "Admin", value: "admin" },
        { label: "Group Scoring tool", value: "admin-tool" },
      ],
    },
    { name: "scorer", label: "Who", type: "text", admin: { readOnly: true } },
    { name: "scorerPlayer", label: "Who (player)", type: "relationship", relationTo: "players", admin: { readOnly: true } },
    { name: "deviceId", label: "Phone", type: "text", admin: { readOnly: true, description: "A random id kept on the phone, so two phones under the same name can be told apart." } },
    {
      name: "changedAt",
      label: "When",
      type: "date",
      required: true,
      defaultValue: () => new Date().toISOString(),
      admin: { readOnly: true, date: { pickerAppearance: "dayAndTime", displayFormat: "dd/MM/yyyy HH:mm:ss" } },
    },
    { name: "resolved", type: "checkbox", defaultValue: false, admin: { description: "Tick once a conflict has been checked." } },
  ],
};
