
// ==================================================
// CSV SERIALIZATION
// ==================================================

export const CSV_TEXT_COLUMNS =
  Object.freeze([
    "content_id",
    "platform_post_id",
    "platform_cid",
    "media_format",
  ]);

// Additive export columns; numeric fields must not be text columns.
// ==================================================
// SPREADSHEET SAFETY
// ==================================================

export function protectSpreadsheetText(
  value
) {
  if (typeof value !== "string") {
    return value;
  }

  // Protect text that spreadsheet applications
  // might otherwise interpret as a formula.

  if (
    /^[\s\uFEFF]*[=+\-@]/u.test(value) ||
    /^[\t\r\n]/u.test(value)
  ) {
    return `'${value}`;
  }

  return value;
}

// ==================================================
// CSV FIELD ENCODING
// ==================================================

export function encodeCsvField(
  value,
  {
    spreadsheetSafe = true,
  } = {}
) {
  if (
    value === null ||
    value === undefined
  ) {
    return "";
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return "";
    }

    return String(value);
  }

  if (typeof value === "boolean") {
    return value
      ? "true"
      : "false";
  }

  let text = String(value);

  if (spreadsheetSafe) {
    text =
      protectSpreadsheetText(text);
  }

  // Quote string fields and escape quotation
  // marks by doubling them.

  return `"${text.replace(/"/g, '""')}"`;
}

// ==================================================
// COMPLETE CSV DOCUMENT
// ==================================================

export function toCsv(
  rows,
  columns,
  {
    spreadsheetSafe = true,
    includeBom = false,
  } = {}
) {
  if (!Array.isArray(rows)) {
    throw new Error(
      "CSV rows must be an array."
    );
  }

  if (
    !Array.isArray(columns) ||
    columns.length === 0 ||
    columns.some(
      (column) =>
        typeof column !== "string" ||
        !column.trim()
    )
  ) {
    throw new Error(
      "CSV columns must be nonempty strings."
    );
  }

  if (
    new Set(columns).size !== columns.length
  ) {
    throw new Error(
      "CSV columns must be unique."
    );
  }

  const lines = [];

  lines.push(
    columns.map(
      (column) =>
        encodeCsvField(
          column,
          { spreadsheetSafe }
        )
    ).join(",")
  );

  for (const row of rows) {
    if (
      !row ||
      typeof row !== "object" ||
      Array.isArray(row)
    ) {
      throw new Error(
        "CSV row must be an object."
      );
    }

    lines.push(
      columns.map(
        (column) => {
          let value = row[column];

          // Preserve identifier strings exactly.
          // CSV itself has no portable data types,
          // so import identifier columns as text
          // when opening in spreadsheet software.

          if (
            CSV_TEXT_COLUMNS.includes(column) &&
            value !== null &&
            value !== undefined
          ) {
            value = String(value);
          }

          return encodeCsvField(
            value,
            { spreadsheetSafe }
          );
        }
      ).join(",")
    );
  }

  const prefix =
    includeBom
      ? "\uFEFF"
      : "";

  return (
    prefix +
    lines.join("\r\n") +
    "\r\n"
  );
}
