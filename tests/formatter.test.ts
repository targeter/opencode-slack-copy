import { describe, expect, test } from "bun:test";
import { formatShare } from "../src/formatter.ts";

describe("formatShare", () => {
  test("plain answer: prose, heading, links, lists, and fenced code", () => {
    const result = formatShare(
      "# Status\n\nHello **team**: [guide](https://example.test/a?x=1&y=2).\n\n- one\n- two\n\n```ts\nconst n = 1;\n```\n",
    );

    expect(result.kind).toBe("plain");
    expect(result.whole).toEqual({
      text: "Status\n\nHello team: guide (https://example.test/a?x=1&y=2).\n\n- one\n- two\n\n```ts\nconst n = 1;\n```",
      html: '<h1>Status</h1><p>Hello <strong>team</strong>: <a href="https://example.test/a?x=1&amp;y=2">guide</a>.</p><ul><li><p>one</p></li><li><p>two</p></li></ul><pre><code class="language-ts">const n = 1;</code></pre>',
    });
    expect(result.body).toBeUndefined();
    expect(result.table).toBeUndefined();
  });

  test("embedded table stays inline and only the single trailing table is extracted", () => {
    const result = formatShare(
      "Start.\n\n| E | V |\n| - | - |\n| a | b |\n\nMiddle.\n\n| T | X |\n| - | - |\n| c | d |",
    );

    expect(result.kind).toBe("trailing");
    expect(result.body).toEqual({
      text: "Start.\n\nE   | V\n---+---\na   | b\n\nMiddle.",
      html: '<p>Start.</p><pre><code>E   | V&#10;---+---&#10;a   | b</code></pre><p>Middle.</p>',
    });
    expect(result.table).toEqual({ text: "T\tX\r\nc\td" });
    expect(result.whole).toEqual({
      text: "Start.\n\nE   | V\n---+---\na   | b\n\nMiddle.\n\nT   | X\n---+---\nc   | d",
      html: '<p>Start.</p><pre><code>E   | V&#10;---+---&#10;a   | b</code></pre><p>Middle.</p><pre><code>T   | X&#10;---+---&#10;c   | d</code></pre>',
    });
  });

  test("adds blank space between prose paragraphs in both body and whole copy without changing tables", () => {
    const result = formatShare(
      "**First.**\n\nSecond.\n\n- One\n- Two\n\n| A | B |\n| - | - |\n| x | y |",
    );

    expect(result.body).toEqual({
      text: "First.\n\n\nSecond.\n\n- One\n- Two",
      html: "<p><strong>First.</strong></p><p><br></p><p>Second.</p><ul><li><p>One</p></li><li><p>Two</p></li></ul>",
    });
    expect(result.whole.text).toBe(result.body?.text + "\n\nA   | B\n---+---\nx   | y");
    expect(result.whole.html).toBe(result.body?.html + "<pre><code>A   | B&#10;---+---&#10;x   | y</code></pre>");
    expect(result.table).toEqual({ text: "A\tB\r\nx\ty" });
  });

  test("TSV preserves empty cells and normalizes tabs and line breaks inside cells", () => {
    const result = formatShare(
      "Lead.\n\n| A | B | C |\n| - | - | - |\n| x&#9;y&#10;z | [site](https://example.test) |  |\n|  | second | end |",
    );

    expect(result.kind).toBe("trailing");
    expect(result.body?.text).toBe("Lead.");
    expect(result.table?.text).toBe(
      "A\tB\tC\r\nx y z\tsite (https://example.test)\t\r\n\tsecond\tend",
    );
    expect(result.table?.text.endsWith("\n")).toBe(false);
    expect(result.whole.text.endsWith("\n")).toBe(false);
  });

  test("one standalone table has TSV and an inline whole-answer alternative", () => {
    const result = formatShare("| A | B |\n| - | - |\n| 1 | 2 |\n");

    expect(result.kind).toBe("standalone");
    expect(result.table).toEqual({ text: "A\tB\r\n1\t2" });
    expect(result.whole).toEqual({
      text: "A   | B\n---+---\n1   | 2",
      html: "<pre><code>A   | B&#10;---+---&#10;1   | 2</code></pre>",
    });
  });

  test("Unicode columns align by terminal display width", () => {
    const result = formatShare(
      "| Key | Café |\n| --- | --- |\n| 界 | é |\n| 👩‍👩‍👧‍👦 | 🙂 |",
    );

    expect(result.kind).toBe("standalone");
    expect(result.table?.text).toBe("Key\tCafé\r\n界\té\r\n👩‍👩‍👧‍👦\t🙂");
    expect(result.whole.text).toBe(
      "Key | Café\n---+----\n界  | é\n👩‍👩‍👧‍👦  | 🙂",
    );
    expect(result.whole.html).toBe(
      "<pre><code>Key | Café&#10;---+----&#10;界  | é&#10;👩‍👩‍👧‍👦  | 🙂</code></pre>",
    );
  });

  test("oversized standalone tables fall back inline without truncation", () => {
    const dataRows = Array.from({ length: 100 }, (_, index) => `| row-${index} | ${index} |`);
    const result = formatShare(`| Name | Number |\n| --- | --- |\n${dataRows.join("\n")}`);

    expect(result.kind).toBe("inline");
    expect(result.body).toBeUndefined();
    expect(result.table).toBeUndefined();
    expect(result.whole.text).toContain("row-0");
    expect(result.whole.text).toContain("row-99");
  });

  test("trailing oversized tables fall back inline without truncation", () => {
    const dataRows = Array.from({ length: 100 }, (_, index) => `| row-${index} | ${index} |`);
    const large = formatShare(`Body.\n\n| Name | Number |\n| --- | --- |\n${dataRows.join("\n")}`);

    expect(large.kind).toBe("inline");
    expect(large.body).toBeUndefined();
    expect(large.table).toBeUndefined();
    expect(large.whole.text).toContain("row-0");
    expect(large.whole.text).toContain("row-99");
  });

  test("one-column and one-row tables fall back inline with all content", () => {
    const oneColumn = formatShare("| Value |\n| --- |\n| one |\n");
    expect(oneColumn.kind).toBe("inline");
    expect(oneColumn.table).toBeUndefined();
    expect(oneColumn.whole.text).toBe("Value\n-----\none");

    const oneRow = formatShare("| A | B |\n| --- | --- |\n");
    expect(oneRow.kind).toBe("inline");
    expect(oneRow.table).toBeUndefined();
    expect(oneRow.whole.text).toBe("A   | B");
  });

  test("escaped pipes stay within their cell and table links keep label plus URL", () => {
    const result = formatShare(
      "Notes.\n\n| Left | Right |\n| --- | --- |\n| a\\|b | [Docs](https://example.test/docs) |",
    );

    expect(result.kind).toBe("trailing");
    expect(result.table).toEqual({ text: "Left\tRight\r\na|b\tDocs (https://example.test/docs)" });
  });

  test("reference links resolve in prose and cells; first normalized definition wins", () => {
    const result = formatShare(
      "Text [manual][Guide] and [again][guide].\n\n| Link | Note |\n| --- | --- |\n| [in cell][GUIDE] | preserved |\n\n[guide]: https://first.example/?a=1&b=2\n[GUIDE]: https://second.example/",
    );

    expect(result.kind).toBe("trailing");
    expect(result.body?.text).toBe(
      "Text manual (https://first.example/?a=1&b=2) and again (https://first.example/?a=1&b=2).",
    );
    expect(result.table?.text).toBe("Link\tNote\r\nin cell (https://first.example/?a=1&b=2)\tpreserved");
    expect(result.whole.html).toContain(
      '<a href="https://first.example/?a=1&amp;b=2">manual</a>',
    );
    expect(result.whole.html).not.toContain("second.example");
    expect(result.whole.text).not.toContain("[guide]");
  });

  test("ancestor and root definitions resolve globally and definitions render nothing", () => {
    const result = formatShare(
      "> [r]: https://ancestor.example\n> [inside][r]\n\n[after][r]\n\n[r]: https://later.example",
    );

    expect(result.whole).toEqual({
      text: "> inside (https://ancestor.example)\n\nafter (https://ancestor.example)",
      html: '<blockquote><p><a href="https://ancestor.example">inside</a></p></blockquote><p><a href="https://ancestor.example">after</a></p>',
    });
    expect(formatShare("[only]: https://example.test").whole).toEqual({ text: "", html: "" });
  });

  test("multiple consecutive trailing tables remain inline", () => {
    const result = formatShare(
      "Body.\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n| C | D |\n| - | - |\n| 3 | 4 |",
    );

    expect(result.kind).toBe("inline");
    expect(result.body).toBeUndefined();
    expect(result.table).toBeUndefined();
    expect(result.whole.text).toBe(
      "Body.\n\nA   | B\n---+---\n1   | 2\n\nC   | D\n---+---\n3   | 4",
    );
  });

  test("tables nested in blockquotes are walked and kept inline", () => {
    const result = formatShare("> | A | B |\n> | - | - |\n> | x | y |\n");

    expect(result.kind).toBe("inline");
    expect(result.whole).toEqual({
      text: "> A   | B\n> ---+---\n> x   | y",
      html: "<blockquote><pre><code>A   | B&#10;---+---&#10;x   | y</code></pre></blockquote>",
    });
  });

  test("raw HTML and unsafe links are inert; images never load", () => {
    const result = formatShare(
      '<script>alert(1)</script>\n\n[bad](javascript:alert%281%29) and [ok](https://example.test/?q=%22x%22).\n\n![remote](https://img.example.test/a.png)',
    );

    expect(result.kind).toBe("plain");
    expect(result.whole.text).toBe(
      "<script>alert(1)</script>\n\nbad and ok (https://example.test/?q=%22x%22).\n\n\nremote (https://img.example.test/a.png)",
    );
    expect(result.whole.html).toBe(
      '&lt;script&gt;alert(1)&lt;/script&gt;<p>bad and <a href="https://example.test/?q=%22x%22">ok</a>.</p><p><br></p><p>remote (https://img.example.test/a.png)</p>',
    );
    expect(result.whole.html).not.toContain("<script>");
    expect(result.whole.html).not.toContain("javascript:");
    expect(result.whole.html).not.toContain("<img");
  });

  test("images show safe destinations as inert text and empty links show their URL", () => {
    const result = formatShare(
      "![Diagram](https://img.example.test/diagram.png?a=1&b=2) ![](https://img.example.test/empty.png) [](https://example.test/empty-link)\n\n![Reference][art] ![][blank]\n\n[art]: https://img.example.test/reference.png\n[blank]: https://img.example.test/blank-reference.png",
    );

    expect(result.whole.text).toBe(
      "Diagram (https://img.example.test/diagram.png?a=1&b=2) https://img.example.test/empty.png https://example.test/empty-link\n\n\nReference (https://img.example.test/reference.png) https://img.example.test/blank-reference.png",
    );
    expect(result.whole.html).toBe(
      '<p>Diagram (https://img.example.test/diagram.png?a=1&amp;b=2) https://img.example.test/empty.png <a href="https://example.test/empty-link">https://example.test/empty-link</a></p><p><br></p><p>Reference (https://img.example.test/reference.png) https://img.example.test/blank-reference.png</p>',
    );
    expect(result.whole.html).not.toContain("<img");
    expect(result.whole.html).not.toContain('<a href="https://img.example.test');
  });

  test("code indentation and inline backticks survive, while HTML contains no controls", () => {
    const result = formatShare("```js\n\tconst value = `x`;\n  done\n```\n");

    expect(result.whole.text).toBe("```js\n\tconst value = `x`;\n  done\n```");
    expect(result.whole.html).toBe(
      '<pre><code class="language-js">&#9;const value = `x`;&#10;  done</code></pre>',
    );
    expect(result.whole.html).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
  });

  test("CRLF input is normalized and output has no final newline", () => {
    const result = formatShare("First.\r\n\r\nSecond.\r\n");

    expect(result.kind).toBe("plain");
    expect(result.whole.text).toBe("First.\n\n\nSecond.");
    expect(result.whole.html).toBe("<p>First.</p><p><br></p><p>Second.</p>");
    expect(result.whole.text.endsWith("\n")).toBe(false);
  });
});
