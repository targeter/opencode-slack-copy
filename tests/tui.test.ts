import { describe, expect, test } from "bun:test";
import type { Context } from "@opencode/plugin/tui/context";
import { setupSlackCopy } from "../src/tui.ts";
import type { ReviewChoice } from "../src/review.tsx";
import type { ClipboardPayload } from "../src/formatter.ts";

const initial = "**Fixture**\n\n| Check | Result |\n| --- | --- |\n| Tests | Passed |";
const later = "**Later**\n\n| Name | Count |\n| --- | --- |\n| Bikes | 4 |";
function history(markdown: string) {
  return [
    { id: "idle", type: "idle", outcome: "succeeded" },
    { id: "answer", type: "assistant", finish: "stop", time: { completed: 1 }, content: [{ type: "text", text: markdown }] },
    { id: "prompt", type: "user", text: "Context only" },
  ];
}

function harness(markdown = initial) {
  let session = "one";
  let routeEffect = () => {};
  function setSession(next: string) {
    session = next;
    routeEffect();
  }
  let rows = history(markdown);
  let invoke: () => Promise<void>;
  let current: { title: string; options: { value: string }[]; resolve(value: unknown): void } | undefined;
  const writes: ClipboardPayload[] = [];
  const confirmLabels: string[] = [];
  let fail = false;
  let revert = false;
  function open<T>(title: string, options: { value: string }[] = []) {
    return new Promise<T>(resolve => { current = { title, options, resolve: value => resolve(value as T) }; });
  }
  function answer(value?: unknown) {
    if (!current) throw new Error("No open dialog");
    const dialog = current;
    current = undefined;
    dialog.resolve(value);
  }
  const mock = {
    client: {
      message: { list: async () => ({ data: rows, cursor: {} }) },
      session: {
        get: async () => ({ revert: revert ? { messageID: "answer" } : undefined }),
        message: { get: async () => ({ type: "assistant", id: "answer" }) },
      },
    },
    keymap: { layer: (f: () => { commands: { run: typeof invoke }[] }) => { invoke = f().commands[0].run; } },
    ui: {
      router: { current: () => ({ type: "session", sessionID: session }) },
      toast: { show: () => {} },
      dialog: {
        select: ({ title, options }: { title: string; options: { value: string }[] }) => open(title, options),
        confirm: ({ title, label }: { title: string; label: { confirm: string } }) => {
          confirmLabels.push(label.confirm);
          return open(title);
        },
        clear: () => { if (current) answer(); },
      },
    },
  } as unknown as Context;
  const dispose = setupSlackCopy(mock, async data => {
    if (fail) throw new Error("test failure");
    writes.push(data);
  }, effect => {
    routeEffect = effect;
    effect();
    return () => { routeEffect = () => {}; };
  }, (_context, { title }) => open<ReviewChoice | undefined>(title));
  async function expectDialog(title: string) {
    for (let i = 0; i < 20 && !current; i++) await Promise.resolve();
    expect(current?.title).toBe(title);
  }
  async function body() {
    const run = invoke();
    await expectDialog("Choose an answer to share");
    answer("answer");
    await expectDialog("Review answer");
    answer("next");
    await expectDialog("Choose what to copy");
    expect(current?.options.map(option => option.value)).toEqual(["body", "table", "whole"]);
    answer("body");
    await run;
  }
  return { dispose, setSession, answer, body, expectDialog, writes, confirmLabels, run: () => invoke(), later: () => { rows = history(later); }, fail: (value: boolean) => { fail = value; }, stageUndo: () => { revert = true; } };
}

describe.skipIf(process.platform !== "darwin")("TUI copy flow", () => {
  test.each([
    ["**Fixture**", "Copy whole answer", "Fixture"],
    ["| A | B |\n| - | - |\n| x | y |\n\nAfter the table.", "Copy whole answer inline", "After the table."],
  ])("skips the format picker when the only action is to copy the whole answer", async (markdown, label, expected) => {
    const h = harness(markdown);
    try {
      for (const confirm of [false, true]) {
        const run = h.run();
        await h.expectDialog("Choose an answer to share");
        h.answer("answer");
        await h.expectDialog("Review answer");
        expect(h.confirmLabels.at(-1)).toBe(label);
        expect(h.writes).toEqual([]);
        h.answer(confirm);
        await run;
        expect(h.writes).toHaveLength(confirm ? 1 : 0);
      }
      expect(h.writes[0].text).toContain(expected);
    } finally { h.dispose(); }
  });

  test("pending share stays with the selected answer and session until successful table copy", async () => {
    const h = harness();
    try {
      await h.body();
      expect(h.writes).toEqual([{ text: "Fixture", html: "<p><strong>Fixture</strong></p>" }]);
      h.later();
      h.setSession("two");
      const other = h.run();
      await h.expectDialog("Choose an answer to share");
      h.answer();
      await other;
      h.setSession("one");
      h.fail(true);
      const failed = h.run();
      await h.expectDialog("Resume Slack share");
      h.answer("table");
      await failed;
      expect(h.writes).toHaveLength(1);
      h.fail(false);
      const resumed = h.run();
      await h.expectDialog("Resume Slack share");
      h.answer("table");
      await resumed;
      expect(h.writes[1]).toEqual({ text: "Check\tResult\r\nTests\tPassed" });
      const cleared = h.run();
      await h.expectDialog("Choose an answer to share");
      h.answer();
      await cleared;
    } finally { h.dispose(); }
  });

  test("copy now on the first preview page copies the entire answer without asking for a format", async () => {
    const markdown = "Text before the table.\n\n" + initial + "\n| Lint | Passed |";
    const h = harness(markdown);
    try {
      for (const choice of [undefined, "copy"]) {
        const run = h.run();
        await h.expectDialog("Choose an answer to share");
        h.answer("answer");
        await h.expectDialog("Review answer (1/2)");
        expect(h.writes).toEqual([]);
        h.answer(choice);
        await run;
      }
      expect(h.writes).toHaveLength(1);
      expect(h.writes[0].html).toContain("<pre><code>");
      expect(h.writes[0].text).toContain("Lint  | Passed");
      const again = h.run();
      await h.expectDialog("Choose an answer to share");
      h.answer();
      await again;
    } finally { h.dispose(); }
  });

  test("single-flight and route-away cancellation cannot write a stale answer", async () => {
    const h = harness();
    try {
      const original = h.run();
      await h.expectDialog("Choose an answer to share");
      await h.run();
      h.answer("answer");
      await h.expectDialog("Review answer");
      h.answer("next");
      await h.expectDialog("Choose what to copy");
      h.setSession("two");
      h.setSession("one");
      await original;
      expect(h.writes).toEqual([]);
    } finally { h.dispose(); }
  });

  test("an undo staged after review blocks the clipboard write", async () => {
    const h = harness();
    try {
      const original = h.run();
      await h.expectDialog("Choose an answer to share");
      h.answer("answer");
      await h.expectDialog("Review answer");
      h.answer("next");
      await h.expectDialog("Choose what to copy");
      h.stageUndo();
      h.answer("body");
      await original;
      expect(h.writes).toEqual([]);
    } finally { h.dispose(); }
  });
});
