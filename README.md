# OpenCode Slack Copy

**Copy for Slack** is an OpenCode V2 terminal plugin for macOS. Pick a completed assistant answer and copy it to the local clipboard for pasting into Slack. The plugin has no Slack credentials and never pastes or sends for you.

## Use it

From a session, open the OpenCode command palette (`Ctrl+P` by default), choose **Copy for Slack**, then select and review an answer. The prompt is shown for context in the picker but is not copied. Older finished answers are available while a new answer is streaming.

Choose **Copy now** (or press **Ctrl+Y**) to skip the remaining preview and copy the whole answer with tables inline. Press **Enter** to keep reviewing, or **Esc** to cancel. If there's only one way to copy the answer, confirming the last page copies it directly instead of opening a format picker.

- **Copy whole answer** preserves rich formatting. Tables shown inline use aligned code blocks, in the original order.
- If the answer has one trailing table, **Copy body** omits that table. Paste the body in Slack, return to the same OpenCode session, open **Copy for Slack** again, and choose **Copy table**. Paste into the same Slack draft to add a native table attachment. For a one-paste alternative, choose **Copy whole answer inline** instead.
- A standalone table defaults to **Copy table**. Multiple trailing tables and unusually small or large grids stay inline. Native table cells retain link destinations as text, but Slack may not render them as clickable links.

The plugin keeps an unfinished two-paste share only in the originating session and current TUI run. It clears that selection after a successful table or whole-answer copy. A clipboard write doesn't mean that Slack received a paste.

## Install a local package

Requirements: macOS, OpenCode V2, and Bun available to OpenCode's TUI plugin host. The first compatibility target is OpenCode **v2.6.1**; other releases haven't been verified. The plugin is not published to npm.

From this repository, build and unpack a local release artifact into a location you control:

```sh
npm ci --ignore-scripts
npm pack
install_dir="$HOME/.local/share/opencode/slack-copy/0.1.3"
mkdir -p "$install_dir"
tar -xzf opencode-slack-copy-0.1.3.tgz -C "$install_dir" --strip-components 1
npm --prefix "$install_dir" install --omit=dev --ignore-scripts
```

Add the absolute path to that installation directory to the existing `plugins` array in `~/.config/opencode/cli.json` (or `$XDG_CONFIG_HOME/opencode/cli.json`), leaving the other entries in place:

```json
{
  "plugins": ["/Users/you/.local/share/opencode/slack-copy/0.1.3"]
}
```

Reload OpenCode if the command does not appear. If the plugin host can't find Bun, set `OPENCODE_BUN` to the absolute path to the Bun executable before starting OpenCode. The plugin must run on the Mac where you want to paste, not in an SSH session on a remote machine.

To upgrade, unpack and install the new version in a new directory and replace the old entry. To uninstall, remove the entry, reload, and delete only that version's install directory.

## Verify locally

Run `npm run verify` for the typecheck and tests. Clipboard tests use a private macOS pasteboard; they do not overwrite the general clipboard. For the manual Slack check, paste a whole answer and then a body plus its native table into a self-DM. The source checkout includes the verification plan and paste research.

Limitations: legacy turns without a verified successful completion marker and turns with only file attachments as the prompt are excluded. The picker reads up to 500 recent transcript messages. Separate progress and tool steps are excluded, but prose inside the completed answer itself is kept as written. Footnote links aren't preserved. Finish or cancel an OpenCode undo before copying if a revert is staged. Choose a license before public release if you want to grant reuse rights; the local package does not grant them.
