# Sharing OpenCode answers in Slack

The language used to describe what someone shares from an OpenCode conversation and how tables appear in Slack.

## Language

**Final answer**:
The text of the assistant's successful terminal response to a turn, not its separate progress steps, reasoning, or tool output. If the terminal response itself contains progress-like sentences, those sentences remain part of the answer.
_Avoid_: Transcript, all assistant output

**Selected answer**:
The whole final answer the user chooses to share from the current conversation. A selected answer may come from an earlier turn.
_Avoid_: Highlighted text, latest reply

**Share**:
One selected answer and the pieces the user copies from it for a Slack message. A share may take more than one paste; selecting a newer answer is a different share.
_Avoid_: Send, post

**Native table attachment**:
A structured grid of rows and columns attached to a Slack message, separate from the message body.
_Avoid_: Inline table, code block

**Inline table**:
A table displayed as aligned monospace text in the Slack message body, not as a separate attachment.
_Avoid_: Native table

**Embedded table**:
A table in a final answer that is followed by non-table content in that answer. Moving it to an attachment changes the reading order.
_Avoid_: Inline table (which describes the Slack rendering, not the source position)

**Trailing table**:
A table at the end of a final answer, with no non-table content following it. An answer may end with more than one trailing table.
