import { describe, expect, it, vi } from "vitest";

import { recordScoreChanges } from "./record-score-changes";

type HookArgs = Parameters<typeof recordScoreChanges>[0];

function run(create: ReturnType<typeof vi.fn>) {
  const req = { payload: { create }, user: null };
  const args = {
    doc: { id: 374, holes: [{ strokes: 3 }] },
    previousDoc: { id: 374, holes: [{ strokes: null }] },
    req,
    operation: "update",
    context: { scoreActor: { source: "phone", name: "Mark Alston" } },
  } as unknown as HookArgs;
  return { req, result: recordScoreChanges(args) };
}

describe("recordScoreChanges", () => {
  it("writes the log row inside the scorecard save's own transaction", async () => {
    const create = vi.fn().mockResolvedValue({});
    const { req, result } = run(create);
    await result;
    expect(create).toHaveBeenCalledTimes(1);
    // Without req the row's foreign key waits on the save's uncommitted update, and the save waits on this hook.
    expect(create.mock.calls[0][0].req).toBe(req);
  });

  it("lets a failed log write fail the save instead of hiding it", async () => {
    const create = vi.fn().mockRejectedValue(new Error("insert failed"));
    await expect(run(create).result).rejects.toThrow("insert failed");
  });
});
