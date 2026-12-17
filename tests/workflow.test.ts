import { describe, expect, test } from "bun:test";
import { ShareState } from "../src/workflow";
import type { Answer } from "../src/answers";

describe("ShareState", () => {
  test("captures a defensive immutable answer per session after body copy", () => {
    const state = new ShareState();
    const answer: Answer = {
      id: "answer-1",
      prompt: "Question",
      markdown: "Body and trailing table",
    };

    expect(state.pending("session-a")).toBeUndefined();
    state.copied("session-a", "body", answer);
    const pending = state.pending("session-a");

    expect(pending).toEqual(answer);
    expect(pending).not.toBe(answer);
    expect(Object.isFrozen(pending)).toBe(true);

    answer.id = "changed";
    answer.markdown = "changed";
    expect(state.pending("session-a")).toEqual({
      id: "answer-1",
      prompt: "Question",
      markdown: "Body and trailing table",
    });
  });

  test("keeps sessions isolated and clears pending state after whole/table copy", () => {
    const state = new ShareState();
    const first: Answer = { id: "first", prompt: "P1", markdown: "M1" };
    const second: Answer = { id: "second", prompt: "P2", markdown: "M2" };

    state.copied("session-a", "body", first);
    state.copied("session-b", "body", second);
    expect(state.pending("session-a")).toEqual(first);
    expect(state.pending("session-b")).toEqual(second);

    state.copied("session-a", "table", first);
    expect(state.pending("session-a")).toBeUndefined();
    expect(state.pending("session-b")).toEqual(second);

    state.copied("session-b", "whole", second);
    expect(state.pending("session-b")).toBeUndefined();
  });

  test("a successful replacement body replaces only that session's pending answer", () => {
    const state = new ShareState();
    const oldAnswer: Answer = { id: "old", prompt: "Old", markdown: "Old body" };
    const newAnswer: Answer = { id: "new", prompt: "New", markdown: "New body" };

    state.copied("session-a", "body", oldAnswer);
    state.copied("session-a", "body", newAnswer);

    expect(state.pending("session-a")).toEqual(newAnswer);
  });
});
