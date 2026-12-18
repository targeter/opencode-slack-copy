import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import stringWidth from "string-width";

export type ClipboardPayload = { text: string; html?: string };

export type ShareFormat = {
  kind: "plain" | "inline" | "trailing" | "standalone";
  whole: ClipboardPayload;
  body?: ClipboardPayload;
  table?: ClipboardPayload;
};

type AstNode = {
  type: string;
  children?: AstNode[];
  value?: string;
  url?: string;
  alt?: string | null;
  lang?: string | null;
  ordered?: boolean | null;
  start?: number | null;
  checked?: boolean | null;
  depth?: number;
  identifier?: string;
  label?: string | null;
  title?: string | null;
};

type LinkDefinition = { url: string; title?: string | null };

// Conservative extraction bounds, not claims about clipboard acceptance.
const MAX_EXTRACTED_TABLE_ROWS = 100;
const MAX_EXTRACTED_TABLE_COLUMNS = 20;
const MAX_EXTRACTED_TABLE_CHARACTERS = 10_000;

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "\t": "&#9;",
  "\n": "&#10;",
  "\r": "&#13;",
};

function cleanText(value: string): string {
  return value.replace(CONTROL_CHARACTERS, "");
}

function escapeHtml(value: string): string {
  return cleanText(value).replace(/[&<>"'\t\n\r]/g, (character) => HTML_ESCAPES[character]);
}

function safeHref(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const url = cleanText(value).trim();
  if (!url || /\s/.test(url)) return undefined;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:" && parsed.protocol !== "mailto:") {
      return undefined;
    }
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && !parsed.hostname) {
      return undefined;
    }
    if (parsed.protocol === "mailto:" && !parsed.pathname) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

function children(node: AstNode): AstNode[] {
  return node.children ?? [];
}

function collectDefinitions(root: AstNode): Map<string, LinkDefinition> {
  const definitions = new Map<string, LinkDefinition>();
  const visit = (node: AstNode) => {
    if (node.type === "definition" && node.identifier && node.url && !definitions.has(node.identifier)) {
      definitions.set(node.identifier, { url: node.url, title: node.title });
    }
    for (const child of children(node)) visit(child);
  };
  visit(root);
  return definitions;
}

function resolveReferences(node: AstNode, definitions: Map<string, LinkDefinition>): void {
  if (node.type === "linkReference" || node.type === "imageReference") {
    const definition = node.identifier ? definitions.get(node.identifier) : undefined;
    if (definition) {
      node.type = node.type === "linkReference" ? "link" : "image";
      node.url = definition.url;
      node.title = definition.title;
    }
  }
  for (const child of children(node)) resolveReferences(child, definitions);
}

function hasSemanticContent(node: AstNode): boolean {
  if (node.type === "definition") return false;
  if (node.type === "thematicBreak" || node.type === "table" || node.type === "code") return true;
  if (node.type === "html" || node.type === "text" || node.type === "inlineCode") {
    return (node.value ?? "").length > 0;
  }
  if (node.type === "link") return Boolean(safeHref(node.url)) || children(node).some(hasSemanticContent);
  if (node.type === "image" || node.type === "imageReference") {
    return Boolean(node.alt || safeHref(node.url));
  }
  if (node.type === "listItem" && node.checked !== undefined && node.checked !== null) return true;
  if (node.value !== undefined) return node.value.length > 0;
  return children(node).some(hasSemanticContent);
}

function plainInline(node: AstNode): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "html":
      return cleanText(node.value ?? "");
    case "break":
      return "\n";
    case "image": {
      const label = cleanText(node.alt ?? "");
      const href = safeHref(node.url);
      return href && label && label !== href ? `${label} (${href})` : label || href || "";
    }
    case "link": {
      const label = children(node).map(plainInline).join("");
      const href = safeHref(node.url);
      return href && label && label !== href ? `${label} (${href})` : label || href || "";
    }
    default:
      if (node.value !== undefined) return cleanText(node.value);
      return children(node).map(plainInline).join("");
  }
}

function renderHtmlInline(node: AstNode): string {
  switch (node.type) {
    case "text":
    case "html":
      return escapeHtml(node.value ?? "");
    case "inlineCode":
      return `<code>${escapeHtml(node.value ?? "")}</code>`;
    case "break":
      return "<br>";
    case "emphasis":
      return `<em>${children(node).map(renderHtmlInline).join("")}</em>`;
    case "strong":
      return `<strong>${children(node).map(renderHtmlInline).join("")}</strong>`;
    case "delete":
      return `<del>${children(node).map(renderHtmlInline).join("")}</del>`;
    case "link": {
      const label = children(node).map(renderHtmlInline).join("");
      const href = safeHref(node.url);
      return href ? `<a href="${escapeHtml(href)}">${label || escapeHtml(href)}</a>` : label;
    }
    case "image": {
      // Keep image data inert while retaining the safe destination as visible text.
      const label = cleanText(node.alt ?? "");
      const href = safeHref(node.url);
      const text = href && label && label !== href ? `${label} (${href})` : label || href || "";
      return escapeHtml(text);
    }
    default:
      if (node.value !== undefined) return escapeHtml(node.value);
      return children(node).map(renderHtmlInline).join("");
  }
}

function normalizeCell(value: string): string {
  return cleanText(value).replace(/[\t\r\n\u2028\u2029]+/g, " ").trim();
}

function tableRows(table: AstNode): string[][] {
  const rows = children(table).map((row) => children(row).map((cell) => {
    return normalizeCell(children(cell).map(plainInline).join(""));
  }));
  let columnCount = 0;
  for (const row of rows) columnCount = Math.max(columnCount, row.length);
  return rows.map((row) => Array.from({ length: columnCount }, (_, index) => row[index] ?? ""));
}

function unicodeCharacterCount(value: string): number {
  let count = 0;
  for (const _character of value) count += 1;
  return count;
}

function tableWithinConservativeBounds(table: AstNode): boolean {
  const rows = tableRows(table);
  if (rows.length < 2 || rows.length > MAX_EXTRACTED_TABLE_ROWS) return false;

  const columns = rows[0]?.length ?? 0;
  if (columns < 2 || columns > MAX_EXTRACTED_TABLE_COLUMNS) return false;
  let characters = 0;
  for (const row of rows) {
    for (const cell of row) {
      characters += unicodeCharacterCount(cell);
      if (characters > MAX_EXTRACTED_TABLE_CHARACTERS) return false;
    }
  }
  return true;
}

function renderTableTsv(table: AstNode): string {
  return tableRows(table).map((row) => row.join("\t")).join("\r\n");
}

function renderTableAligned(table: AstNode): string {
  const rows = tableRows(table);
  if (rows.length === 0) return "";
  const widths = Array.from({ length: rows[0].length }, () => 3);
  for (const row of rows) {
    for (let column = 0; column < row.length; column += 1) {
      widths[column] = Math.max(widths[column], stringWidth(row[column]));
    }
  }
  const renderRow = (row: string[]) => row.map((cell, index) => {
    const padding = Math.max(0, widths[index] - stringWidth(cell));
    return index === row.length - 1 ? cell : `${cell}${" ".repeat(padding)}`;
  }).join(" | ");
  const separator = widths.map((width) => "-".repeat(width)).join("+");
  const lines = [renderRow(rows[0])];
  if (rows.length > 1) lines.push(separator);
  for (let index = 1; index < rows.length; index += 1) lines.push(renderRow(rows[index]));
  return lines.join("\n");
}

function renderListItemHtml(item: AstNode): string {
  const marker = item.checked === true
    ? '<input type="checkbox" disabled checked>'
    : item.checked === false
      ? '<input type="checkbox" disabled>'
      : "";
  return `<li>${marker}${renderHtmlBlocks(children(item))}</li>`;
}

function renderHtmlBlock(node: AstNode): string {
  const content = children(node);
  switch (node.type) {
    case "paragraph":
      return `<p>${content.map(renderHtmlInline).join("")}</p>`;
    case "heading": {
      const depth = Math.max(1, Math.min(6, node.depth ?? 1));
      return `<h${depth}>${content.map(renderHtmlInline).join("")}</h${depth}>`;
    }
    case "blockquote":
      return `<blockquote>${renderHtmlBlocks(content)}</blockquote>`;
    case "list": {
      const tag = node.ordered ? "ol" : "ul";
      const start = node.ordered && node.start && node.start !== 1 ? ` start="${node.start}"` : "";
      return `<${tag}${start}>${content.map(renderListItemHtml).join("")}</${tag}>`;
    }
    case "code": {
      const lang = node.lang && /^[A-Za-z0-9_+-]+$/.test(node.lang) ? node.lang : "";
      const className = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      return `<pre><code${className}>${escapeHtml(node.value ?? "")}</code></pre>`;
    }
    case "table":
      return `<pre><code>${escapeHtml(renderTableAligned(node))}</code></pre>`;
    case "thematicBreak":
      return "<hr>";
    case "html":
      return escapeHtml(node.value ?? "");
    case "definition":
      return "";
    default:
      if (node.value !== undefined) return escapeHtml(node.value);
      return renderHtmlBlocks(content);
  }
}

function renderHtmlBlocks(nodes: AstNode[]): string {
  return nodes.map(renderHtmlBlock).join("");
}

function longestBacktickRun(value: string): number {
  let longest = 0;
  for (const match of value.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
  return longest;
}

function renderCodePlain(node: AstNode): string {
  const value = cleanText(node.value ?? "");
  const fence = "`".repeat(Math.max(3, longestBacktickRun(value) + 1));
  const lang = node.lang && /^[A-Za-z0-9_+-]+$/.test(node.lang) ? node.lang : "";
  return `${fence}${lang}\n${value}\n${fence}`;
}

function renderListPlain(node: AstNode, depth: number): string {
  const ordered = Boolean(node.ordered);
  let number = node.start ?? 1;
  return children(node).map((item) => {
    const marker = item.checked === true ? "[x] " : item.checked === false ? "[ ] " : "";
    const prefix = `${"  ".repeat(depth)}${ordered ? `${number}. ` : "- "}${marker}`;
    number += 1;
    const blocks = children(item).map((child) => renderPlainBlock(child, depth + 1)).filter(Boolean);
    if (blocks.length === 0) return prefix.trimEnd();
    const [first, ...rest] = blocks;
    const continuationIndent = "  ".repeat(depth + 1);
    const firstLines = first.split("\n");
    const indentedFirst = firstLines.map((line, index) => index === 0 ? line : `${continuationIndent}${line}`).join("\n");
    const tail = rest.map((block) => block.split("\n").map((line) => `${continuationIndent}${line}`).join("\n"));
    return `${prefix}${indentedFirst}${tail.length ? `\n${tail.join("\n")}` : ""}`;
  }).join("\n");
}

function renderPlainBlock(node: AstNode, listDepth = 0): string {
  const content = children(node);
  switch (node.type) {
    case "paragraph":
    case "heading":
      return content.map(plainInline).join("");
    case "blockquote":
      return renderPlainBlocks(content).split("\n").map((line) => `> ${line}`).join("\n");
    case "list":
      return renderListPlain(node, listDepth);
    case "code":
      return renderCodePlain(node);
    case "table":
      return renderTableAligned(node);
    case "thematicBreak":
      return "---";
    case "html":
      return cleanText(node.value ?? "");
    case "definition":
      return "";
    default:
      if (node.value !== undefined) return cleanText(node.value);
      return renderPlainBlocks(content);
  }
}

function renderPlainBlocks(nodes: AstNode[]): string {
  return nodes.map((node) => renderPlainBlock(node)).filter((block) => block !== "").join("\n\n");
}

function payload(nodes: AstNode[]): ClipboardPayload {
  const text: string[] = [];
  const html: string[] = [];
  let previousParagraph = false;
  for (const node of nodes) {
    const plainBlock = renderPlainBlock(node);
    const htmlBlock = renderHtmlBlock(node);
    if (!plainBlock && !htmlBlock) continue;
    const paragraph = node.type === "paragraph";
    const separateParagraphs = previousParagraph && paragraph;
    if (plainBlock) text.push((text.length ? (separateParagraphs ? "\n\n\n" : "\n\n") : "") + plainBlock);
    // Whitespace between HTML tags collapses; use an explicit empty paragraph for rich paste.
    if (htmlBlock) html.push((separateParagraphs ? "<p><br></p>" : "") + htmlBlock);
    previousParagraph = paragraph;
  }
  return { text: text.join(""), html: html.join("") };
}

function containsTable(node: AstNode): boolean {
  return node.type === "table" || children(node).some(containsTable);
}

export function formatShare(markdown: string): ShareFormat {
  const root = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  }) as unknown as AstNode;
  const definitions = collectDefinitions(root);
  resolveReferences(root, definitions);
  const rootChildren = children(root).filter(hasSemanticContent);
  const hasTables = rootChildren.some(containsTable);

  // Count only consecutive root-level tables at the document end. A table in a
  // quote or list is always inline, as are multiple adjacent trailing tables.
  let trailingCount = 0;
  for (let index = rootChildren.length - 1; index >= 0 && rootChildren[index].type === "table"; index -= 1) {
    trailingCount += 1;
  }

  const hasOneTrailingRootTable = trailingCount === 1;
  const isStandalone = hasOneTrailingRootTable && rootChildren.length === 1;
  const bodyNodes = hasOneTrailingRootTable ? rootChildren.slice(0, -1) : [];
  const hasBody = bodyNodes.some(hasSemanticContent);
  const isTrailing = hasOneTrailingRootTable && !isStandalone && hasBody;

  if (isStandalone || isTrailing) {
    const table = rootChildren[rootChildren.length - 1];
    if (!tableWithinConservativeBounds(table)) {
      return { kind: "inline", whole: payload(rootChildren) };
    }
    if (isStandalone) {
      return { kind: "standalone", whole: payload(rootChildren), table: { text: renderTableTsv(table) } };
    }
    return {
      kind: "trailing",
      whole: payload(rootChildren),
      body: payload(bodyNodes),
      table: { text: renderTableTsv(table) },
    };
  }

  return {
    kind: hasTables ? "inline" : "plain",
    whole: payload(rootChildren),
  };
}
