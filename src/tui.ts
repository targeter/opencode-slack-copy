import { Plugin } from "@opencode/plugin/tui";
import type { Context } from "@opencode/plugin/tui/context";
import { createEffect, createRoot } from "solid-js";
import stringWidth from "string-width";
import { selectAnswers, type Answer } from "./answers.ts";
import { writeClipboard } from "./clipboard.ts";
import { formatShare, type ClipboardPayload } from "./formatter.ts";
import { ShareState } from "./workflow.ts";
import { reviewPage } from "./review.tsx";

type CopyAction = "body" | "table" | "whole";
type Action = CopyAction | "choose";

function sessionID(context: Context): string | undefined {
  const route = context.ui.router.current();
  return route.type === "session" ? route.sessionID : undefined;
}

async function readAnswers(context: Context, id: string, signal: AbortSignal): Promise<Answer[]> {
  // Start at the newest end. Never let the oldest partial turn into the picker.
  const pages: (readonly unknown[])[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 5; page++) {
    const result = await context.client.message.list(
      cursor ? { sessionID: id, cursor, limit: 100 } : { sessionID: id, order: "desc", limit: 100 },
      { signal },
    );
    pages.push(result.data);
    const next = result.cursor.next;
    if (next && next === cursor) throw new Error("Message pagination did not advance");
    cursor = next ?? undefined;
    if (!cursor) break;
  }
  const messages = pages.flat().reverse();
  if (!cursor) return selectAnswers(messages);
  const boundary = messages.findIndex(message => typeof message === "object" && message !== null && "type" in message && message.type === "idle");
  return boundary === -1 ? [] : selectAnswers(messages.slice(boundary + 1));
}

function safeDisplay(text: string): string {
  return text.replace(/\r\n?/gu, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu, "�");
}

function preview(text: string, limit: number): string {
  const chars = Array.from(safeDisplay(text).replace(/\s+/gu, " ").trim());
  return chars.length <= limit ? chars.join("") : chars.slice(0, limit - 1).join("") + "…";
}

function reviewPages(markdown: string): string[] {
  // Native confirm dialogs do not scroll. Paginate raw source instead of clipping it.
  const lines = safeDisplay(markdown).split("\n").flatMap(line => {
    const chunks: string[] = [];
    let chunk = "";
    let width = 0;
    const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(line);
    for (const { segment } of segments) {
      const size = segment === "\t" ? 8 : stringWidth(segment);
      if (width + size > 38 && chunk) {
        chunks.push(chunk);
        chunk = "";
        width = 0;
      }
      chunk += segment;
      width += size;
    }
    chunks.push(chunk);
    return chunks;
  });
  const pages: string[] = [];
  for (let i = 0; i < lines.length; i += 7) pages.push(lines.slice(i, i + 7).join("\n"));
  return pages;
}

function watchRoute(effect: () => void): () => void {
  return createRoot(dispose => {
    createEffect(effect);
    return dispose;
  });
}

export function setupSlackCopy(context: Context, write = writeClipboard, watch = watchRoute, review = reviewPage) {
    const state = new ShareState();
    let active: { id: string; abort: AbortController; dialog: boolean } | undefined;
    let disposed = false;
    const stopWatch = watch(() => {
      const current = sessionID(context);
      if (active && active.id !== current) {
        active.abort.abort();
        if (active.dialog) context.ui.dialog.clear();
      }
    });

    async function run() {
      const id = sessionID(context);
      if (disposed || active || !id) return;
      const operation = { id, abort: new AbortController(), dialog: false };
      active = operation;
      const valid = () => !disposed && !operation.abort.signal.aborted && sessionID(context) === id;
      const toast = (message: string, variant: "success" | "warning" | "error" = "warning") => {
        if (valid()) context.ui.toast.show({ message, variant });
      };
      async function dialog<T>(open: () => Promise<T>): Promise<T | undefined> {
        if (!valid()) return;
        operation.dialog = true;
        try {
          const result = await open();
          return valid() ? result : undefined;
        } finally {
          operation.dialog = false;
        }
      }

      async function copy(answer: Answer, action: CopyAction, payload: ClipboardPayload | undefined) {
        if (!payload || !valid()) return;
        if (!payload.text.trim() && !payload.html?.trim()) return toast("This answer has no copyable content.");
        // The messages API includes stored history. Don't copy from it while a transcript revert is staged.
        const session = await context.client.session.get({ sessionID: operation.id }, { signal: operation.abort.signal });
        if (!valid()) return;
        if (session.revert) return toast("Finish or cancel the staged undo before copying for Slack.");
        // A pending answer can outlive an undo that commits and deletes that answer.
        const current = await context.client.session.message.get({ sessionID: operation.id, messageID: answer.id }, { signal: operation.abort.signal });
        if (!valid()) return;
        if (current.type !== "assistant" || current.id !== answer.id) return toast("The selected answer is no longer available.");
        // Invocation is the commit boundary. A later route change cannot undo a native write.
        await write(payload);
        if (disposed) return;
        state.copied(operation.id, action, answer);
        toast(action === "body" ? "Body copied. Paste it in Slack, then reopen Copy for Slack for the table."
          : action === "table" ? "Table copied. Paste it in Slack to add the attachment." : "Answer copied for Slack.", "success");
      }

      try {
        if (process.platform !== "darwin") return toast("Copy for Slack requires macOS.");
        const session = await context.client.session.get({ sessionID: id }, { signal: operation.abort.signal });
        if (!valid()) return;
        if (session.revert) return toast("Finish or cancel the staged undo before copying for Slack.");
        const pending = state.pending(id);
        if (pending) {
          const actions = formatShare(pending.markdown);
          const action = await dialog(() => context.ui.dialog.select<Action>({
            title: "Resume Slack share",
            current: "table",
            options: [
              { title: "Copy table", value: "table", description: preview(pending.prompt, 70) },
              { title: "Copy whole answer inline", value: "whole" },
              { title: "Choose another answer", value: "choose" },
            ],
          }));
          if (action === "table" || action === "whole") {
            await copy(pending, action, action === "table" ? actions.table : actions.whole);
            return;
          }
          if (action !== "choose") return;
        }

        const answers = await readAnswers(context, id, operation.abort.signal);
        if (!valid()) return;
        if (!answers.length) return toast("No verified finished answers found in this session.");
        const answerID = await dialog(() => context.ui.dialog.select({
          title: "Choose an answer to share",
          options: answers.map(answer => ({
            title: preview(answer.markdown, 72),
            description: `Prompt: ${preview(answer.prompt, 70)}`,
            value: answer.id,
          })),
        }));
        const answer = answers.find(answer => answer.id === answerID);
        if (!answer) return;

        const share = formatShare(answer.markdown);
        const options: { title: string; value: CopyAction }[] = [];
        if (share.body) options.push({ title: "Copy body", value: "body" });
        if (share.table) options.push({ title: "Copy table", value: "table" });
        const whole = { title: share.kind === "plain" ? "Copy whole answer" : "Copy whole answer inline", value: "whole" } as const;
        options.push(whole);
        const chooseFormat = options.length > 1;

        const pages = reviewPages(answer.markdown);
        for (const [index, message] of pages.entries()) {
          const last = index === pages.length - 1;
          const title = `Review answer${pages.length > 1 ? ` (${index + 1}/${pages.length})` : ""}`;
          if (last && !chooseFormat) {
            if (!await dialog(() => context.ui.dialog.confirm({ title, message, label: { confirm: whole.title, cancel: "Cancel" } }))) return;
          } else {
            const choice = await dialog(() => review(context, { title, message, nextLabel: last ? "Choose copy format" : "Next page" }));
            if (!choice) return;
            if (choice === "copy") return await copy(answer, whole.value, share.whole);
          }
        }

        if (!chooseFormat) return await copy(answer, whole.value, share.whole);
        const action = await dialog(() => context.ui.dialog.select({
          title: "Choose what to copy",
          current: options[0]?.value,
          options,
        }));
        if (action) await copy(answer, action, share[action]);
      } catch {
        toast("Could not prepare or write the Slack clipboard. Nothing was sent.", "error");
      } finally {
        if (active === operation) active = undefined;
      }
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [{ id: "opencode.slack-copy.share", title: "Copy for Slack", group: "Sharing", palette: true, enabled: () => !!sessionID(context), run }],
    }));
    return () => {
      disposed = true;
      active?.abort.abort();
      stopWatch();
    };
}

export default Plugin.define({
  id: "opencode.slack-copy",
  setup: context => setupSlackCopy(context),
});
