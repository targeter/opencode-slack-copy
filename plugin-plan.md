# OpenCode → Slack clipboard plugin

Design confirmed in interview. See the [glossary](GLOSSARY.md), [installation and usage](README.md), and [Slack paste evidence](slack-table-research.md).

## Scope

One **Copy for Slack** palette command for the OpenCode V2 macOS TUI. Prepare a publishable package with usage, install, upgrade, uninstall, and tested-version documentation. Verify with the installed v2.6.1 first, and pack and test locally. Do not publish, change OpenCode’s existing copy action, or require Slack credentials. Copy only on explicit actions; never paste or send automatically.

## Choose what to share

- Show a newest-first picker of whole final-answer candidates from the current session, with a short answer preview and its prompt for context. Make the exact candidate text reviewable before copying; the contextual prompt is never copied. Earlier finished answers remain selectable while a new answer is streaming.
- Use saved Markdown, not highlighted terminal text or the built-in “Copy last assistant message.” The [v2.6.1 TUI plugin types](https://github.com/anomalyco/opencode/blob/v2.6.1/packages/plugin/src/tui/context.ts#L495-L547) don't expose a supported transcript selection-to-source mapping.
- Use terminal, successful assistant responses only; exclude separate progress/tool steps, reasoning, empty responses, failed or interrupted turns, and compaction summaries. In the [v2.6.1 schema](https://github.com/anomalyco/opencode/blob/v2.6.1/packages/schema/src/session-message.ts#L189-L316), `text`, `reasoning`, and `tool` parts are distinct, but there is no semantic final-answer label within a text part. Keep the terminal response's eligible text as-is; don't strip sentences by heuristic. Prove how success, turn boundaries, and legacy history are exposed before finalizing the candidate adapter.

## Choose how to copy it

| Selected answer | Default copy | Other actions |
| --- | --- | --- |
| No table | **Copy whole answer** as rich HTML with a plain-text fallback. | None needed. |
| Embedded tables, no trailing table | **Copy whole answer inline**. Tables appear as aligned code blocks in the original order. | No embedded-table extraction in v1. |
| One trailing table with other content | **Copy body**. Omit only the trailing table; keep any embedded tables inline. Paste the body in Slack, then resume and **Copy table**. Paste into the same draft to add the native attachment. | **Copy whole answer inline** for one paste; **Copy table** if only the trailing table is wanted. |
| One standalone table | **Copy table** as TSV for a native attachment. | **Copy whole answer inline** for a code-block version. |
| Multiple trailing tables | **Copy whole answer inline**. Preserve all tables and their order. | No multiple-native-attachment workflow unless verified separately. |

Rendered table cells preserve both link label and destination; native paste does not guarantee clickable labels. Separating a trailing table is deliberate: Slack puts it in an attachment below the body. Never silently move an embedded table there. Degenerate or unusually large grids stay inline without truncation rather than assuming Slack will recognize their TSV.

### Two-paste state

- Only a successful **Copy body** starts a pending share. Hold the selected answer for that session in memory, stable even when a new turn finishes or the user switches tabs and returns. Don't persist it across TUI runs or expose it in another session.
- On reopening **Copy for Slack** in that session, put **Copy table** first and offer **Choose another answer**. Allow choosing the whole-answer inline alternative instead. When choosing another answer, replace the pending share only after a new copy succeeds; dismissing the picker changes nothing.
- A successful table or whole-answer copy clears that session’s pending share. Cancelling or a failed clipboard write doesn't advance it. The plugin tracks clipboard actions, not whether Slack received a paste. To repeat a table copy after clearing, select the answer again.

## Implementation order

1. **Prove the v2.6.1 integration.** In a disposable local TUI configuration, register one palette command, identify the active session through the public route API, and prove a selectable answer appears for a tool-using turn. Capture only sanitized fixture metadata. Confirm the plugin runtime can invoke a local helper and that a local TUI-only package loads. If the supported runtime can't read the required data or write locally, stop and surface the blocker; don't scrape the screen or move clipboard work server-side. Start from the [TUI plugin docs](https://opencode.ai/docs/build/plugins/cli) and [CLI loading docs](https://opencode.ai/docs/cli/plugins).
2. **Build the share formatter.** Parse the saved Markdown once with a GFM-capable parser. Classify tables by position in document order, not line matching. Build a rich body and a readable plain-text alternative, reliably preserving code indentation and embedded tables. Escape raw HTML; allow only safe link schemes. Extract the eligible table as tab-delimited plain text with CRLF row separators and no final newline. Preserve empty cells and normalize internal tabs/newlines so they can't create extra rows or columns. Keep URLs as text where rendered links aren't available.
3. **Build the macOS clipboard adapter.** Write HTML and plain text as representations of one pasteboard item, or use only plain text for TSV. Try a bundled AppKit helper via `/usr/bin/osascript`, with payload as data on stdin, not interpolated code or shell arguments. Verify helper status, report failure without logging payloads, and support a private pasteboard for tests.
4. **Wire the picker and actions.** Use the supported TUI palette, dialog, and toast APIs. Validate the route before a write, compute the payload before changing the clipboard, and handle the pending share as scoped state. Report no eligible content or clipboard failure without implying success.
5. **Prepare, but don't publish, the package.** Check package metadata, included files, dependencies, plugin entrypoint, and compatibility claims. Build a local package artifact, install it in a clean temporary configuration, and check upgrade/removal instructions. Don't publish without separate authorization.

## Verification

| Claim | Evidence and owner |
| --- | --- |
| Picker selects the proper answer | Implementer: targeted fixtures and disposable v2.6.1 TUI runs for a plain answer, tool-using turn, mixed text in a terminal response, active turn with earlier completed answers, and failed/interrupted/compacted or legacy history. Inspect what the command actually offers and copies. |
| Content and order survive formatting | Implementer: exact-output fixtures for prose and headings, links, lists, raw HTML, escaped pipes, fences, whitespace, empty cells, an embedded table plus a trailing table, multiple trailing tables, and table-only answers. Check both body variants and exact TSV output. |
| Pending share never switches answers | Implementer: exercise newer turns, tab switching and return, failed writes, cancellation, choosing another answer, and successful completion. Verify the table is from the selected answer, or no write occurs. |
| macOS clipboard and install boundaries work | Implementer: private pasteboard round-trips for both clipboard modes; inspect the local package and load it through a disposable TUI config. Record commands, exit statuses, and evidence without payloads. |
| The actual Slack result matches the UX | User in Slack: verify one-paste rich formatting and embedded table placement; then use **Copy body** and **Copy table** from the same selection, paste both in a self-DM, and inspect the sent attachment and absence of an inline duplicate. The same-draft behavior was already verified with a scratch fixture; sending plugin output closes the remaining evidence gap. |
