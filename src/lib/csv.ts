// One CSV cell. Shared by the roster and tax-receipt exports.
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v)
  // Stop spreadsheet apps from treating user-entered text as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
