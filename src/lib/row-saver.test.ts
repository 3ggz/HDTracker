import { describe, expect, it, vi } from "vitest";
import { createRowSaver, type WriteResult } from "./row-saver";

type Item = { id: string; done: boolean; note: string };

function setup() {
  let rows: Item[] = [
    { id: "a", done: false, note: "" },
    { id: "b", done: false, note: "" },
  ];
  const server = new Map(rows.map((r) => [r.id, r]));
  const replies: (() => void)[] = [];
  const onError = vi.fn();
  let failNext = false;
  const saver = createRowSaver<Item>({
    write: (id, patch) =>
      new Promise<WriteResult<Item>>((resolve) => {
        const fail = failNext;
        failNext = false;
        replies.push(() => {
          if (fail) return resolve({ ok: false, error: "offline" });
          const row = { ...server.get(id)!, ...patch };
          server.set(id, row);
          resolve({ ok: true, row });
        });
      }),
    replaceRow: (id, update) => {
      rows = rows.map((r) => (r.id === id ? update(r) : r));
    },
    onError,
  });
  const row = (id: string) => rows.find((r) => r.id === id)!;
  const reply = async () => {
    await vi.waitFor(() => expect(replies.length).toBeGreaterThan(0));
    replies.shift()!();
    await new Promise((r) => setTimeout(r));
  };
  return {
    saver,
    row,
    reply,
    onError,
    failNextWrite: () => {
      failNext = true;
    },
  };
}

describe("createRowSaver", () => {
  it("shows an optimistic change before the server replies", () => {
    const t = setup();
    void t.saver.save(t.row("a"), { done: true }, { optimistic: true });
    expect(t.row("a").done).toBe(true);
  });

  it("keeps quick taps on different rows", async () => {
    const t = setup();
    void t.saver.save(t.row("a"), { done: true }, { optimistic: true });
    void t.saver.save(t.row("b"), { done: true }, { optimistic: true });
    await t.reply();
    await t.reply();
    expect([t.row("a").done, t.row("b").done]).toEqual([true, true]);
  });

  it("doesn't flicker back when the same row is tapped twice", async () => {
    const t = setup();
    void t.saver.save(t.row("a"), { done: true }, { optimistic: true });
    void t.saver.save(t.row("a"), { done: false }, { optimistic: true });
    await t.reply();
    expect(t.row("a").done).toBe(false);
    expect(t.saver.isSaving("a")).toBe(true);
    await t.reply();
    expect(t.row("a").done).toBe(false);
    expect(t.saver.isSaving("a")).toBe(false);
  });

  it("rolls a failed optimistic change back and reports it", async () => {
    const t = setup();
    t.failNextWrite();
    void t.saver.save(t.row("a"), { done: true }, { optimistic: true });
    await t.reply();
    expect(t.row("a").done).toBe(false);
    expect(t.onError).toHaveBeenCalledWith("offline");
  });
});
