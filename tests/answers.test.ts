import { describe, expect, test } from "bun:test";
import { selectAnswers } from "../src/answers";

function user(id: string, text: string, extra: Record<string, unknown> = {}) {
  return { id, type: "user", text, ...extra };
}

function assistant(
  id: string,
  content: unknown[],
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    type: "assistant",
    content,
    finish: "stop",
    time: { completed: 123 },
    ...extra,
  };
}

function text(value: string) {
  return { type: "text", text: value };
}

function idle(outcome = "succeeded") {
  return { type: "idle", outcome };
}

describe("selectAnswers", () => {
  test("returns complete turns newest-first with the first real prompt", () => {
    const messages = [
      user("u1", "Original prompt"),
      user("u2", "Steered prompt"),
      assistant("a1", [text("Earlier answer")]),
      idle(),
      user("u3", "Next prompt"),
      assistant("a2", [text("Next answer")]),
      idle(),
      user("u4", "Still running"),
      assistant("a3", [text("Partial answer")], { finish: "tool-calls" }),
    ];

    expect(selectAnswers(messages)).toEqual([
      { id: "a2", prompt: "Next prompt", markdown: "Next answer" },
      { id: "a1", prompt: "Original prompt", markdown: "Earlier answer" },
    ]);
  });

  test("uses only text parts from the terminal assistant without rewriting them", () => {
    const messages = [
      user("u1", "Prompt"),
      assistant("progress", [text("not final")], { finish: "tool-calls" }),
      assistant("final", [
        { type: "reasoning", text: "not shared" },
        text("# Final"),
        { type: "tool", callID: "tool-1" },
        text("\nKeep this sentence.\n"),
      ]),
      idle(),
    ];

    expect(selectAnswers(messages)).toEqual([
      {
        id: "final",
        prompt: "Prompt",
        markdown: "# Final\n\nKeep this sentence.\n",
      },
    ]);
  });

  test("fails closed for failed, interrupted, incomplete, and legacy turns", () => {
    const messages = [
      user("u0", "Keep this"),
      assistant("a0", [text("Successful")]),
      idle(),
      user("u1", "Failed"),
      assistant("a1", [text("No")]),
      idle("failed"),
      user("u2", "Interrupted"),
      assistant("a2", [text("No")]),
      idle("interrupted"),
      user("u3", "Retry"),
      assistant("a3", [text("No")], { retry: 1 }),
      idle(),
      user("u4", "Error"),
      assistant("a4", [text("No")], { error: { name: "Error" } }),
      idle(),
      user("u5", "No completion time"),
      assistant("a5", [text("No")], { time: { created: 1 } }),
      idle(),
      user("u6", "Legacy"),
      { id: "a6", type: "assistant", content: [text("No finish")], time: { completed: 1 } },
      idle(),
      user("u7", "Active"),
      assistant("a7", [text("No idle marker")]),
    ];

    expect(selectAnswers(messages)).toEqual([
      { id: "a0", prompt: "Keep this", markdown: "Successful" },
    ]);
  });

  test("does not select administrative or automated records as prompt or answer text", () => {
    const messages = [
      { type: "agent-switched" },
      user("prompt", "Real prompt"),
      { type: "system", text: "not copied" },
      { type: "skill", text: "not copied" },
      { type: "synthetic", text: "not copied" },
      assistant("answer", [text("One"), text("Two")]),
      idle(),
      { type: "synthetic", text: "No real prompt" },
      assistant("automated", [text("Automated answer")]),
      idle(),
    ];
    expect(selectAnswers(messages)).toEqual([{ id: "answer", prompt: "Real prompt", markdown: "One\nTwo" }]);
  });

  test("excludes synthetic prompts and compaction summaries", () => {
    const messages = [
      user("synthetic", "Generated context", { synthetic: true }),
      { id: "compact", type: "compaction", summary: "Summary is not an answer" },
      user("real", "Original question"),
      assistant("answer", [text("Actual answer")]),
      idle(),
      user("u2", "Prompt without a trustworthy post-compaction answer"),
      assistant("summary", [text("Do not select")]),
      { id: "compact2", type: "compaction", summary: "Summary" },
      idle(),
    ];

    expect(selectAnswers(messages)).toEqual([
      { id: "answer", prompt: "Original question", markdown: "Actual answer" },
    ]);
  });

  test("skips groups without a real prompt or with malformed records", () => {
    const messages = [
      assistant("orphan", [text("No prompt")]),
      idle(),
      user("synthetic", "Generated", { synthetic: true }),
      assistant("generated", [text("No real prompt")]),
      idle(),
      user("u1", "Prompt"),
      null,
      assistant("a1", [text("Uncertain group")]),
      idle(),
      assistant("partial", [text("Started before the available prompt")]),
      user("late-prompt", "Unreliable lineage"),
      assistant("late-answer", [text("Do not select")]),
      idle(),
      user("u2", "A later prompt"),
      assistant("early-answer", [text("Do not select")]),
      user("u3", "Prompt after the apparent answer"),
      idle(),
    ];

    expect(selectAnswers(messages)).toEqual([]);
  });
});
