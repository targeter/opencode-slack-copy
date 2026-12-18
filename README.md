# OpenCode Slack Copy

**Copy for Slack** is an OpenCode V2 terminal plugin for macOS. Copying directly from the terminal can lose formatting or leave Markdown tables hard to read in Slack. Pick a completed assistant answer and copy it with formatting such as bold text, links, lists, and code blocks intact. Tables stay readable as aligned code blocks, or you can paste a standalone or single trailing table as a native Slack attachment. The plugin uses your local clipboard, needs no Slack credentials, and never pastes or sends for you.

[View on npm](https://www.npmjs.com/package/opencode-slack-copy)

## Install

```sh
opencode plugin add opencode-slack-copy
```

This installs the package and adds it to `cli.json` as a TUI-only plugin. To pin a release, append its version to the package name, for example `opencode-slack-copy@0.1.3`. If you've previously installed from a local path, remove that old entry from `cli.json` to avoid loading two copies. Run `/reload` if needed.

The plugin requires macOS and a Bun runtime available to the OpenCode V2 TUI plugin host. OpenCode supplies the plugin SDK, OpenTUI, and Solid runtimes; you don't need to install them separately. The plugin was developed on OpenCode **v2.6.1**; the v0.1.3 install and preview were verified on **v2.6.3** on Apple Silicon.

## Use it

From a session, open the OpenCode command palette (`Ctrl+P` by default), choose **Copy for Slack**, then select and review an answer. The prompt is shown for context in the picker but is not copied. Older finished answers are available while a new answer is streaming.

Choose **Copy now** (or press **Ctrl+Y**) to skip the remaining preview and copy the whole answer with tables inline. Press **Enter** to keep reviewing, or **Esc** to cancel. If there's only one way to copy the answer, confirming the last page copies it directly instead of opening a format picker.

- **Copy whole answer** preserves rich formatting. Tables shown inline use aligned code blocks, in the original order.
- If the answer has one trailing table, **Copy body** omits that table. Paste the body in Slack, return to the same OpenCode session, open **Copy for Slack** again, and choose **Copy table**. Paste into the same Slack draft to add a native table attachment. For a one-paste alternative, choose **Copy whole answer inline** instead.
- A standalone table defaults to **Copy table**. Multiple trailing tables and unusually small or large grids stay inline. Native table cells retain link destinations as text, but Slack may not render them as clickable links.

The plugin keeps an unfinished two-paste share only in the originating session and current TUI run. It clears that selection after a successful table or whole-answer copy. A clipboard write doesn't mean that Slack received a paste.

## Install from source

For local development or testing an unpublished change, run these commands from the repository:

```sh
npm ci --ignore-scripts
pwd
```

Add the printed absolute path to the existing `plugins` array in `~/.config/opencode/cli.json` (or `$XDG_CONFIG_HOME/opencode/cli.json`), keeping unrelated entries:

```json
{
  "plugins": ["/absolute/path/to/opencode-slack-copy"]
}
```

Reload OpenCode if the command does not appear. If the plugin host can't find Bun, set `OPENCODE_BUN` to the absolute path to the Bun executable before starting OpenCode. The plugin must run on the Mac where you want to paste, not in an SSH session on a remote machine.

To stop loading the local plugin, remove its entry and run `/reload`.

## Verify locally

Run `npm run verify` for the typecheck and tests. Clipboard tests use a private macOS pasteboard; they do not overwrite the general clipboard. For the manual Slack check, paste a whole answer and then a body plus its native table into a self-DM. The source checkout includes the verification plan and paste research.

The npm overrides for `glob`, `minimatch`, and `tar` apply only to the OpenCode SDK dependency tree used for local development. The plugin uses OpenCode's runtime SDK, not these npm packages. Remove the overrides once the SDK's own dependency tree resolves to patched versions and `npm audit` passes without them.

Limitations: legacy turns without a verified successful completion marker and turns with only file attachments as the prompt are excluded. The picker reads up to 500 recent transcript messages. Separate progress and tool steps are excluded, but prose inside the completed answer itself is kept as written. Footnote links aren't preserved. Finish or cancel an OpenCode undo before copying if a revert is staged.

## License

[MIT](LICENSE)
