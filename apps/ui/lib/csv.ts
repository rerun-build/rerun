// A cell a spreadsheet would run as a formula (a name starting with "=", "+", "-", "@") is read as text.
export function csvCell(value: string | number | null): string {
    if (value === null) return ''
    const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value)
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
