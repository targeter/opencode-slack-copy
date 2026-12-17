ObjC.import("AppKit");
ObjC.import("Foundation");

const PLAIN_TYPE = "public.utf8-plain-text";
const HTML_TYPE = "public.html";

function fail() {
  throw new Error("Clipboard operation failed");
}

function readInput() {
  const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const string = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
  if (!string) fail();
  return ObjC.unwrap(string);
}

function parseInput() {
  let value;
  let raw;
  try {
    raw = readInput();
  } catch {
    fail();
  }
  try {
    value = JSON.parse(raw);
  } catch {
    fail();
  }

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    typeof value.text !== "string" ||
    (value.html !== undefined && typeof value.html !== "string") ||
    typeof value.privatePasteboard !== "boolean" ||
    Object.keys(value).some(
      (key) => !["text", "html", "privatePasteboard"].includes(key),
    )
  ) {
    fail();
  }

  return value;
}

function utf8Data(value) {
  const data = $.NSString.stringWithString(value).dataUsingEncoding(
    $.NSUTF8StringEncoding,
  );
  if (!data) fail();
  return data;
}

function verifyRepresentation(item, type, expectedData, expectedText) {
  const actualData = item.dataForType($(type));
  if (!actualData || !actualData.isEqualToData(expectedData)) fail();

  const decoded = $.NSString.alloc.initWithDataEncoding(
    actualData,
    $.NSUTF8StringEncoding,
  );
  if (!decoded || ObjC.unwrap(decoded) !== expectedText) fail();
}

function run() {
  const input = parseInput();
  const plainData = utf8Data(input.text);
  const expectedTypes = [PLAIN_TYPE];
  const expectedData = [plainData];
  const expectedText = [input.text];

  if (input.html !== undefined) {
    expectedTypes.push(HTML_TYPE);
    expectedData.push(utf8Data(input.html));
    expectedText.push(input.html);
  }

  const pasteboard = input.privatePasteboard
    ? $.NSPasteboard.pasteboardWithUniqueName
    : $.NSPasteboard.generalPasteboard;
  if (!pasteboard) fail();

  try {
    // Populate every representation before clearing the existing pasteboard.
    const item = $.NSPasteboardItem.alloc.init;
    for (let index = 0; index < expectedTypes.length; index += 1) {
      if (!item.setDataForType(expectedData[index], $(expectedTypes[index]))) {
        fail();
      }
    }

    pasteboard.clearContents;
    if (!pasteboard.writeObjects($.NSArray.arrayWithObject(item))) fail();

    const items = pasteboard.pasteboardItems;
    if (!items) fail();
    const nativeItems = ObjC.unwrap(items);
    if (!Array.isArray(nativeItems) || nativeItems.length !== 1) fail();
    const writtenItem = items.objectAtIndex(0);
    const actualTypes = ObjC.unwrap(writtenItem.types).map((type) =>
      ObjC.unwrap(type),
    );
    if (
      !Array.isArray(actualTypes) ||
      actualTypes.length !== expectedTypes.length ||
      expectedTypes.some((type) => !actualTypes.includes(type))
    ) {
      fail();
    }

    for (let index = 0; index < expectedTypes.length; index += 1) {
      verifyRepresentation(
        writtenItem,
        expectedTypes[index],
        expectedData[index],
        expectedText[index],
      );
    }
  } finally {
    if (input.privatePasteboard) pasteboard.releaseGlobally;
  }

  return "OK";
}
