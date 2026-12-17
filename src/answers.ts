export type Answer = {
  id: string;
  prompt: string;
  markdown: string;
};

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as UnknownRecord)
    : undefined;
}

function hasNoFailure(message: UnknownRecord): boolean {
  return (
    (message.error === undefined || message.error === null) &&
    (message.retry === undefined || message.retry === null)
  );
}

function completedAt(message: UnknownRecord): boolean {
  const time = record(message.time);
  return (
    time !== undefined &&
    typeof time.completed === "number" &&
    Number.isFinite(time.completed)
  );
}

function userPrompt(message: UnknownRecord): string | undefined {
  if (message.synthetic === true || typeof message.text !== "string") {
    return undefined;
  }

  return message.text.trim().length > 0 ? message.text : undefined;
}

function answerText(message: UnknownRecord): string | undefined {
  if (!Array.isArray(message.content)) return undefined;

  const parts: string[] = [];
  for (const part of message.content) {
    const item = record(part);
    if (item === undefined) return undefined;

    if (item.type === "text") {
      if (typeof item.text !== "string") return undefined;
      parts.push(item.text);
    } else if (item.type !== "reasoning" && item.type !== "tool") {
      return undefined;
    }
  }

  // Match the v2.6.1 transcript's built-in separator without trimming source indentation.
  const text = parts.join("\n");
  return text.trim().length > 0 ? text : undefined;
}

function completedAnswer(group: readonly UnknownRecord[]): Answer | undefined {
  let prompt: string | undefined;
  let promptIndex = -1;
  let latestPromptIndex = -1;
  let terminal: UnknownRecord | undefined;
  let terminalIndex = -1;
  let lastCompactionIndex = -1;
  let assistantSeen = false;

  for (let index = 0; index < group.length; index += 1) {
    const message = group[index];
    switch (message.type) {
      case "user": {
        if (message.synthetic === true) break;
        const text = userPrompt(message);
        if (text === undefined || (promptIndex === -1 && assistantSeen)) {
          return undefined;
        }
        if (promptIndex === -1) {
          prompt = text;
          promptIndex = index;
        }
        latestPromptIndex = index;
        break;
      }
      case "assistant":
        assistantSeen = true;
        terminal = message;
        terminalIndex = index;
        break;
      case "compaction":
        lastCompactionIndex = index;
        break;
      case "agent-switched":
      case "model-switched":
      case "location-switched":
      case "system":
      case "skill":
      case "shell":
      case "synthetic":
        // Known transcript records, but neither a user prompt nor assistant answer text.
        break;
      default:
        // Unknown/legacy records make the turn boundary or lineage uncertain.
        return undefined;
    }
  }

  if (
    prompt === undefined ||
    terminal === undefined ||
    promptIndex >= terminalIndex ||
    latestPromptIndex >= terminalIndex ||
    terminalIndex <= lastCompactionIndex ||
    terminalIndex < 0 ||
    terminal.type !== "assistant" ||
    terminal.finish !== "stop" ||
    !completedAt(terminal) ||
    !hasNoFailure(terminal)
  ) {
    return undefined;
  }

  const markdown = answerText(terminal);
  if (markdown === undefined || typeof terminal.id !== "string" || terminal.id.length === 0) {
    return undefined;
  }

  return { id: terminal.id, prompt, markdown };
}

/**
 * Select completed terminal answers from a contiguous, oldest-first message
 * listing. Idle markers bound turns; any trailing active turn is ignored.
 */
export function selectAnswers(messages: readonly unknown[]): Answer[] {
  const answers: Answer[] = [];
  let group: UnknownRecord[] = [];

  for (const value of messages) {
    const message = record(value);
    if (message === undefined) {
      // Retain a poison marker until the next idle boundary so malformed data
      // cannot make a partial group look complete.
      group.push({ type: "unknown" });
      continue;
    }

    if (message.type === "idle") {
      if (message.outcome === "succeeded") {
        const answer = completedAnswer(group);
        if (answer !== undefined) answers.push(answer);
      }
      group = [];
      continue;
    }

    group.push(message);
  }

  // The input is oldest-first, while the picker presents newest answers first.
  return answers.reverse();
}
