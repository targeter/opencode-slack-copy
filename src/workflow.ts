import type { Answer } from "./answers";

export class ShareState {
  private readonly pendingAnswers = new Map<string, Answer>();

  pending(sessionID: string): Answer | undefined {
    return this.pendingAnswers.get(sessionID);
  }

  copied(
    sessionID: string,
    action: "body" | "whole" | "table",
    answer: Answer,
  ): void {
    if (action !== "body") {
      this.pendingAnswers.delete(sessionID);
      return;
    }

    // Capture only primitive fields and freeze the copy: callers can keep
    // mutating their selected answer without changing the pending table.
    const captured = Object.freeze({
      id: answer.id,
      prompt: answer.prompt,
      markdown: answer.markdown,
    });
    this.pendingAnswers.set(sessionID, captured);
  }
}
