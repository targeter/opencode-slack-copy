import { describe, expect, test } from "bun:test";
import { writeClipboard } from "../src/clipboard.ts";

describe("writeClipboard private pasteboard transport", () => {
  test("writes and verifies exact plain-text and HTML representations", async () => {
    await expect(
      writeClipboard(
        {
          text: "Heading\nCafé — 日本語\n\"quoted\" & <tag>",
          html: '<h1>Heading</h1><p>Café — 日本語 "quoted" &amp; &lt;tag&gt;</p>',
        },
        { privatePasteboard: true },
      ),
    ).resolves.toBeUndefined();
  });

  test("keeps tabular text plain-only", async () => {
    await expect(
      writeClipboard(
        { text: "Name\tValue\r\nα\t42" },
        { privatePasteboard: true },
      ),
    ).resolves.toBeUndefined();
  });

  test("rejects malformed input before starting the helper", async () => {
    await expect(
      writeClipboard({ text: "bad\ud800" }),
    ).rejects.toThrow("Invalid clipboard payload");
    await expect(
      writeClipboard({ text: "valid" }, { privatePasteboard: false } as never),
    ).rejects.toThrow("Invalid clipboard options");
  });
});
