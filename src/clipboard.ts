import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

type ClipboardPayload = { text: string; html?: string };
type ClipboardOptions = { privatePasteboard?: true };

const HELPER_PATH = fileURLToPath(new URL("./pasteboard.js", import.meta.url));
const HELPER_TIMEOUT_MS = 15_000;
const HELPER_SUCCESS = "OK";

const INVALID_PAYLOAD = "Invalid clipboard payload";
const INVALID_OPTIONS = "Invalid clipboard options";
const WRITE_FAILED = "Clipboard write failed";
const HELPER_TIMEOUT = "Clipboard helper timed out";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWellFormedUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function validatePayload(value: unknown): ClipboardPayload {
  if (!isRecord(value) || !Object.hasOwn(value, "text")) {
    throw new Error(INVALID_PAYLOAD);
  }

  if (Object.keys(value).some((key) => key !== "text" && key !== "html")) {
    throw new Error(INVALID_PAYLOAD);
  }

  const { text, html } = value;
  if (
    typeof text !== "string" ||
    !isWellFormedUnicode(text) ||
    (html !== undefined &&
      (typeof html !== "string" || !isWellFormedUnicode(html)))
  ) {
    throw new Error(INVALID_PAYLOAD);
  }

  return html === undefined ? { text } : { text, html };
}

function validateOptions(value: unknown): ClipboardOptions {
  if (value === undefined) return {};
  if (
    !isRecord(value) ||
    Object.keys(value).some((key) => key !== "privatePasteboard") ||
    (value.privatePasteboard !== undefined && value.privatePasteboard !== true)
  ) {
    throw new Error(INVALID_OPTIONS);
  }

  return value.privatePasteboard === true ? { privatePasteboard: true } : {};
}

function runHelper(input: string): Promise<void> {
  if (process.platform !== "darwin") {
    return Promise.reject(new Error("Clipboard writing is only supported on macOS"));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let output = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let child: ReturnType<typeof spawn> | undefined;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (error) {
        child?.kill("SIGKILL");
        reject(error);
      } else {
        resolve();
      }
    };

    try {
      child = spawn("/usr/bin/osascript", ["-l", "JavaScript", HELPER_PATH], {
        shell: false,
        stdio: ["pipe", "pipe", "ignore"],
      });
    } catch {
      reject(new Error(WRITE_FAILED));
      return;
    }

    if (!child) {
      reject(new Error(WRITE_FAILED));
      return;
    }
    const processChild = child;
    const stdin = processChild.stdin;
    const stdout = processChild.stdout;
    if (!stdin || !stdout) {
      finish(new Error(WRITE_FAILED));
      return;
    }

    processChild.once("error", () => finish(new Error(WRITE_FAILED)));
    processChild.once("close", (code) => {
      if (code === 0 && output.trim() === HELPER_SUCCESS) {
        finish();
      } else {
        finish(new Error(WRITE_FAILED));
      }
    });
    stdout.on("data", (chunk: Buffer | string) => {
      // The helper has a fixed, tiny success response. Do not retain unexpected output.
      if (output !== "\u0000") {
        const text = chunk.toString();
        output = output.length + text.length <= HELPER_SUCCESS.length + 8
          ? output + text
          : "\u0000";
      }
    });
    stdin.once("error", () => finish(new Error(WRITE_FAILED)));

    timer = setTimeout(() => {
      finish(new Error(HELPER_TIMEOUT));
    }, HELPER_TIMEOUT_MS);

    try {
      stdin.end(input, "utf8");
    } catch {
      finish(new Error(WRITE_FAILED));
    }
  });
}

export async function writeClipboard(
  payload: { text: string; html?: string },
  options?: { privatePasteboard?: true },
): Promise<void> {
  const checkedPayload = validatePayload(payload);
  const checkedOptions = validateOptions(options);
  const input = JSON.stringify({
    ...checkedPayload,
    privatePasteboard: checkedOptions.privatePasteboard === true,
  });

  await runHelper(input);
}
