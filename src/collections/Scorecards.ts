import type { CollectionConfig } from "payload";

import { revalidateScorecards } from "@/lib/revalidate";
import { computeScorecardTotals } from "@/lib/scoring";
import { generateLiveBlogPosts } from "@/lib/live-blog/generate";
import { syncChampionshipStatsAfterScoreChange } from "@/lib/data/championship-stats";
import { recordScoreChanges } from "@/lib/scoring/record-score-changes";
import type { Venue, Player, Championship, TeeTimeRound } from "@/payload-types";

/** From this championship onwards a hole carries a real recordedAt; before it, the round is timed from its tee sheet (see round-timeline.ts). */
const FIRST_TIMED_YEAR = 2027;

export const Scorecards: CollectionConfig = {
  slug: "scorecards",
  labels: { singular: "Scorecard", plural: "Scorecards" },
  admin: {
    useAsTitle: "id",
    defaultColumns: ["player", "teeTime", "championship", "grossTotal", "nettTotal", "stablefordTotal", "holesCompleted", "noReturn", "scoreUpdatedAt"],
    description:
      "One scorecard per player per championship (or per practice round). Enter gross strokes hole by hole — Nett Strokeplay (Main), Stableford (Secondary) and Gross Strokeplay (Third) are all calculated automatically from this single entry. Type \"X\" instead of a number for a hole the player picked up on (no return) — that disqualifies Main and Scratch for the round (shown as NR) but Stableford keeps going, scoring 0 for that hole. Sort by Tee Time to cluster players from the same group together.",
  },
  access: {
    read: () => true,
  },
  fields: [
    { name: "player", type: "relationship", relationTo: "players", required: true },
    {
      name: "championship",
      type: "relationship",
      relationTo: "championships",
      admin: { description: "Leave blank for a practice-round scorecard -- those link to Tee Time Round below instead." },
      validate: (value: unknown, { data }: { data?: { teeTimeRound?: unknown } }) => {
        if (!value && !data?.teeTimeRound) return "Either Championship or a linked practice round is required.";
        return true;
      },
    },
    {
      name: "teeTimeRound",
      type: "relationship",
      relationTo: "tee-time-rounds",
      admin: {
        readOnly: true,
        description: "Set automatically for a practice-round scorecard -- links back to that day's tee times instead of a Championship.",
      },
    },
    {
      name: "teeTime",
      type: "text",
      admin: {
        readOnly: true,
        description: "Set automatically from the player's Championship-round tee time. Sort this column to group players by tee time.",
      },
    },
    {
      name: "holes",
      type: "array",
      labels: { singular: "Hole", plural: "Holes" },
      maxRows: 18,
      defaultValue: Array.from({ length: 18 }, (_, i) => ({ holeNumber: i + 1 })),
      admin: {
        description: "Hole number fills in automatically — just enter the gross strokes taken on each hole as they're played.",
        components: {
          Field: "/components/admin/ScorecardHolesField#ScorecardHolesField",
        },
      },
      fields: [
        {
          type: "row",
          fields: [
            {
              name: "holeNumber",
              label: "Hole",
              type: "number",
              admin: { readOnly: true, width: "30%", description: "Set automatically from the row's position." },
            },
            { name: "strokes", type: "number", min: 1, max: 20, admin: { width: "70%" } },
          ],
        },
        {
          name: "noReturn",
          label: "No Return (X)",
          type: "checkbox",
          defaultValue: false,
          admin: {
            hidden: true,
            description: "Set via typing \"X\" in the Strokes box above — not normally edited directly.",
          },
        },
        {
          name: "recordedAt",
          label: "Recorded",
          type: "date",
          admin: {
            hidden: true,
            readOnly: true,
            description:
              "When this hole was first posted. Stamped once and never moved by a later correction -- a corrected score changes what the player took, not when they played it. Rounds before 2027 have none, and the leaderboard timeline falls back to the tee sheet for those.",
          },
        },
        {
          type: "row",
          fields: [
            {
              name: "fairwayHit",
              label: "Fairway Hit",
              type: "checkbox",
              admin: { width: "33%", description: "Optional -- powers Driving stats. Ignored on Par 3s." },
            },
            {
              name: "greenInRegulation",
              label: "Green in Regulation",
              type: "checkbox",
              admin: { width: "33%", description: "Optional -- powers Approach stats." },
            },
            { name: "putts", label: "Putts", type: "number", min: 0, max: 10, admin: { width: "34%", description: "Optional -- powers Putting stats." } },
          ],
        },
      ],
    },
    {
      name: "playingHandicap",
      label: "Playing Handicap",
      type: "number",
      admin: {
        description:
          "The handicap this card was actually scored off. Filled in automatically the first time a score is entered and left alone after that, so a finished championship keeps its own numbers when the player's handicap later moves -- which it does every time a new year is set up. Editable because a few old cards cannot be recovered exactly and may need correcting by hand; clear it to have it re-captured from the player on the next save.",
      },
    },
    {
      name: "scoreUpdatedAt",
      label: "Score Last Saved",
      type: "date",
      admin: {
        readOnly: true,
        date: { pickerAppearance: "dayAndTime", displayFormat: "dd/MM/yyyy HH:mm:ss" },
        description: "Set automatically whenever this player's hole-by-hole strokes actually change — not touched by unrelated edits (e.g. tee time updates).",
      },
    },
    {
      type: "row",
      fields: [
        { name: "holesCompleted", label: "Thru", type: "number", admin: { readOnly: true, hidden: true, width: "16%" } },
        { name: "grossTotal", label: "Gross Total", type: "number", admin: { readOnly: true, hidden: true, width: "16%" } },
        { name: "nettTotal", label: "Nett Total", type: "number", admin: { readOnly: true, hidden: true, width: "16%" } },
        { name: "stablefordTotal", label: "Stableford Points", type: "number", admin: { readOnly: true, hidden: true, width: "16%" } },
        { name: "toParGross", label: "Gross To Par", type: "number", admin: { readOnly: true, hidden: true, width: "16%" } },
        { name: "toParNett", label: "Nett To Par", type: "number", admin: { readOnly: true, hidden: true, width: "16%" } },
      ],
    },
    {
      name: "noReturn",
      label: "NR (Main/Scratch)",
      type: "checkbox",
      admin: {
        readOnly: true,
        description: "Set automatically when any hole is marked \"X\" — disqualifies this card from Main and Scratch. Stableford is unaffected.",
      },
    },
    {
      name: "withdrawn",
      label: "WD (Withdrawn)",
      type: "checkbox",
      admin: {
        description:
          "The player left the course without finishing — injury, illness or similar. Unlike a no return, this is not a scoring decision, so it applies to every competition including Stableford, and sorts below the no returns rather than among them. Set by hand; nothing infers it, because a withdrawal and a card full of pick-ups look identical in the hole data.",
      },
    },
    // Sign-off. Set by /api/scoring/sign when the scorer confirms the finished card on the phone;
    // from then on the phone can't change it and only an admin can. Clearing Signed reopens the card
    // to the phone.
    {
      name: "signedAt",
      label: "Signed",
      type: "date",
      admin: {
        position: "sidebar",
        date: { pickerAppearance: "dayAndTime", displayFormat: "dd/MM/yyyy HH:mm" },
        description: "When the card was confirmed on the phone. Once set, phones can no longer change this card. Clear it to let the scorer edit again.",
      },
    },
    { name: "signedBy", label: "Signed by", type: "text", admin: { position: "sidebar", readOnly: true } },
    { name: "signedByPlayer", type: "relationship", relationTo: "players", admin: { position: "sidebar", readOnly: true, hidden: true } },
    { name: "signedDevice", type: "text", admin: { position: "sidebar", readOnly: true, hidden: true } },
    // Marker scoring (a round set to "Each player marked by a partner"): the player marking this card,
    // claimed from the phone. A second phone can't claim it while it's set.
    {
      name: "marker",
      type: "relationship",
      relationTo: "players",
      admin: {
        position: "sidebar",
        description: "Marker scoring only: who is marking this card, set from their phone. Clear it to let someone else mark it.",
      },
    },
    { name: "markerDevice", type: "text", admin: { position: "sidebar", readOnly: true, hidden: true } },
  ],
  hooks: {
    beforeValidate: [
      async ({ data, req, originalDoc, context }) => {
        if (!data) return data;

        if (Array.isArray(data.holes)) {
          data.holes = data.holes.map((hole: Record<string, unknown>, index: number) => ({ ...hole, holeNumber: index + 1 }));

          const incomingStrokes = data.holes.map((hole: { strokes?: number; noReturn?: boolean }) => `${hole.strokes ?? ""}:${hole.noReturn ?? false}`);
          const originalStrokes = (originalDoc?.holes ?? []).map(
            (hole: { strokes?: number | null; noReturn?: boolean | null }) => `${hole.strokes ?? ""}:${hole.noReturn ?? false}`,
          );
          const strokesChanged =
            incomingStrokes.length !== originalStrokes.length ||
            incomingStrokes.some((value: string, index: number) => value !== originalStrokes[index]);
          if (strokesChanged) {
            data.scoreUpdatedAt = new Date().toISOString();
          }

          // Stamp each hole at the moment its score is first ENTERED, so the leaderboard can be
          // rebuilt as it actually stood rather than inferred from the tee sheet. Stamped once on
          // purpose: a correction entered an hour later changes the score, not the time the player
          // walked off the green, and moving the stamp would drag their whole round forwards
          // through the timeline.
          //
          // "First entered" has to mean the hole went from blank to scored in THIS save. The first
          // version stamped any scored hole that lacked a stamp, which is every hole of a backdated
          // round -- so re-saving an old card for something unrelated retro-stamped the entire
          // championship with today's date. Fixing 2026's handicaps did exactly that on 1 October:
          // all 648 holes acquired timestamps spanning the twenty minutes of the edit, and because
          // round-timeline.ts prefers a stamp over the tee sheet, the largest-lead record was
          // recomputed off them and changed from Findlay by 4 after the 5th to Leisegang by 2 after
          // the 18th. A round played in September does not acquire a timeline in October.
          //
          // Stripping them again has to be explicit. Passing recordedAt: null would be resurrected
          // by the originalDoc fallback below, so admin-clear-recorded-at says what it means.
          // Only from FIRST_TIMED_YEAR. Before that the club times a round from its tee sheet, so
          // a stamp is not merely unnecessary, it overrides the tee sheet in holeClock and gives a
          // worse answer. Replaying a backdated championship scores every hole blank-to-scored,
          // which is exactly the case the rule above stamps -- so without this, every replay
          // re-creates the problem admin-clear-recorded-at exists to undo.
          const championshipRef = data.championship ?? originalDoc?.championship;
          const championshipYear =
            typeof championshipRef === "object" && championshipRef
              ? (championshipRef as { year?: number }).year
              : championshipRef != null
                ? (await req.payload.findByID({ collection: "championships", id: String(championshipRef), depth: 0, req }).catch(() => undefined))?.year
                : undefined;
          const timedRound = typeof championshipYear === "number" && championshipYear >= FIRST_TIMED_YEAR;

          if ((context as { clearRecordedAt?: boolean } | undefined)?.clearRecordedAt === true || !timedRound) {
            data.holes = data.holes.map((hole: Record<string, unknown>) => ({ ...hole, recordedAt: null }));
          } else {
            const now = new Date().toISOString();
            const wasScoredBefore = (index: number): boolean => {
              const before = originalDoc?.holes?.[index];
              return Boolean(before) && (before.strokes != null || before.noReturn === true);
            };
            data.holes = data.holes.map((hole: Record<string, unknown>, index: number) => {
              const existing = hole.recordedAt ?? originalDoc?.holes?.[index]?.recordedAt;
              if (existing) return { ...hole, recordedAt: existing };
              const scored = hole.strokes != null || hole.noReturn === true;
              return scored && !wasScoredBefore(index) ? { ...hole, recordedAt: now } : hole;
            });
          }
        }

        const playerId = typeof data.player === "object" ? (data.player as { id?: string })?.id : data.player;
        const championshipId =
          typeof data.championship === "object" ? (data.championship as { id?: string })?.id : data.championship;
        const teeTimeRoundId =
          typeof data.teeTimeRound === "object" ? (data.teeTimeRound as { id?: string })?.id : data.teeTimeRound;

        if (playerId && (championshipId || teeTimeRoundId)) {
          const existing = await req.payload.find({
            collection: "scorecards",
            where: championshipId
              ? { and: [{ player: { equals: playerId } }, { championship: { equals: championshipId } }] }
              : { and: [{ player: { equals: playerId } }, { teeTimeRound: { equals: teeTimeRoundId } }] },
            limit: 2,
          });
          const conflict = existing.docs.find((doc) => doc.id !== originalDoc?.id);
          if (conflict) {
            throw new Error(
              championshipId ? "This player already has a scorecard for this championship." : "This player already has a scorecard for this practice round.",
            );
          }

          if (championshipId) {
            const teeTimeRounds = await req.payload.find({
              collection: "tee-time-rounds",
              where: { and: [{ championship: { equals: championshipId } }, { round: { equals: "Championship" } }] },
              limit: 50,
              depth: 0,
            });
            let teeTime = "";
            for (const round of teeTimeRounds.docs) {
              for (const group of round.groups ?? []) {
                const inGroup = (group.players ?? []).some((p) => (typeof p === "object" ? p.id : p) == playerId);
                if (inGroup) {
                  teeTime = group.time;
                  break;
                }
              }
              if (teeTime) break;
            }
            data.teeTime = teeTime;
          } else {
            const round = (await req.payload.findByID({ collection: "tee-time-rounds", id: teeTimeRoundId, depth: 0, req }).catch(() => undefined)) as
              | TeeTimeRound
              | undefined;
            const group = round?.groups?.find((g) => (g.players ?? []).some((p) => (typeof p === "object" ? p.id : p) == playerId));
            data.teeTime = group?.time ?? "";
          }
        }

        if (playerId && (championshipId || teeTimeRoundId) && Array.isArray(data.holes)) {
          const player = (await req.payload.findByID({ collection: "players", id: playerId })) as Player;

          let venue: Venue | null = null;
          if (championshipId) {
            const championship = (await req.payload.findByID({
              collection: "championships",
              id: championshipId,
            })) as Championship;
            const venueId = typeof championship.venue === "object" ? championship.venue?.id : championship.venue;
            venue = venueId ? ((await req.payload.findByID({ collection: "venues", id: venueId })) as Venue) : null;
          } else {
            const round = (await req.payload.findByID({ collection: "tee-time-rounds", id: teeTimeRoundId, req })) as TeeTimeRound;
            const venueId = typeof round.venue === "object" ? round.venue?.id : round.venue;
            venue = venueId ? ((await req.payload.findByID({ collection: "venues", id: venueId })) as Venue) : null;
          }
          const venueHoles = venue?.holes ?? [];

          const holeInfos = data.holes.map((_: unknown, index: number) => ({
            par: venueHoles[index]?.par ?? 4,
            si: venueHoles[index]?.si ?? index + 1,
          }));
          const strokes = data.holes.map((hole: { strokes?: number }) => hole.strokes ?? null);
          const noReturn = data.holes.map((hole: { noReturn?: boolean }) => hole.noReturn ?? false);
          // Championship cards play off Championship Handicap, practice cards off Practice
          // Handicap -- the two are calculated separately (see Players.ts) precisely so a
          // player's practice-day scoring never touches or depends on their live championship number.
          // Practice cards play off Practice Handicap, championship cards off Championship
          // Handicap. Practice falls back to the championship number rather than straight to 0:
          // practiceHandicap is only populated once a player is saved *and* the practice venue has
          // its Course Rating/Slope/Par filled in, so an unconfigured practice round would
          // otherwise silently score the whole field off scratch -- a 22 handicap posting ~10
          // Stableford points instead of ~36, with nothing on screen looking wrong.
          // Captured once. A card scored in 2016 must keep 2016's handicap even after the player's
          // own figure is re-derived for a later championship -- otherwise every historic
          // leaderboard silently rewrites itself, which is exactly what was happening.
          const fromPlayer = championshipId
            ? (player.championshipHandicap ?? 0)
            : (player.practiceHandicap ?? player.championshipHandicap ?? 0);
          const alreadyStamped = data.playingHandicap ?? originalDoc?.playingHandicap;
          const handicap = typeof alreadyStamped === "number" ? alreadyStamped : fromPlayer;
          data.playingHandicap = handicap;
          const totals = computeScorecardTotals(strokes, noReturn, holeInfos, handicap);

          data.holesCompleted = totals.holesCompleted;
          data.grossTotal = totals.grossTotal;
          data.nettTotal = totals.nettTotal;
          data.stablefordTotal = totals.stablefordTotal;
          data.toParGross = totals.toParGross;
          data.toParNett = totals.toParNett;
          data.noReturn = totals.noReturn;
        }

        return data;
      },
    ],
    afterChange: [recordScoreChanges, generateLiveBlogPosts, syncChampionshipStatsAfterScoreChange, revalidateScorecards],
    afterDelete: [revalidateScorecards],
  },
};
