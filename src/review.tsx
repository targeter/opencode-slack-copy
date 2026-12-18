/** @jsxImportSource @opentui/solid */
import type { Context } from "@opencode/plugin/tui/context";

export type ReviewChoice = "next" | "copy";
export type ReviewOptions = { title: string; message: string; nextLabel: string };

export function reviewPage(context: Context, { title, message, nextLabel }: ReviewOptions): Promise<ReviewChoice | undefined> {
  return new Promise(resolve => {
    let choice: ReviewChoice | undefined;
    let closed = false;
    const choose = (value: ReviewChoice) => {
      if (closed || choice) return;
      choice = value;
      context.ui.dialog.clear();
    };

    context.ui.dialog.show(() => {
      context.keymap.layer(() => ({
        mode: "global",
        enabled: () => !closed && !choice,
        commands: [
          { title: nextLabel, bind: "return", run: () => choose("next") },
          { title: "Copy now", bind: "ctrl+y", run: () => choose("copy") },
        ],
      }));
      return (
        <box padding={1} gap={1} flexDirection="column">
          <text fg={context.theme.text.base}><b>{title}</b></text>
          <text fg={context.theme.text.muted}>{message}</text>
          <box flexDirection="row" flexWrap="wrap" gap={2}>
            <text fg={context.theme.text.base} onMouseUp={() => choose("next")}>[Enter] {nextLabel}</text>
            <text fg={context.theme.text.base} onMouseUp={() => choose("copy")}>[Ctrl+Y] Copy now</text>
            <text fg={context.theme.text.muted} onMouseUp={() => context.ui.dialog.clear()}>[Esc] Cancel</text>
          </box>
        </box>
      );
    }, () => {
      closed = true;
      resolve(choice);
    });
  });
}
