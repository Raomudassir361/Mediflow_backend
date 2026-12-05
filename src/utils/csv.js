export function toCsv(rows, columns) {
  const escape = (value) => {
    const text = value == null ? "" : String(value);
    return `"${text.replaceAll('"', '""')}"`;
  };
  const header = columns.map((column) => escape(column.label)).join(",");
  const body = rows.map((row) => columns.map((column) => escape(
    typeof column.value === "function" ? column.value(row) : row[column.value]
  )).join(",")).join("\n");
  return `${header}\n${body}`;
}
