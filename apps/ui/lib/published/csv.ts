export type CsvDelimiter = ',' | ';' | '\t'

const CANDIDATES: readonly CsvDelimiter[] = [',', ';', '\t']

// The delimiter that splits the first line into the most cells, quotes respected. A European export
// separates with `;`, a spreadsheet copy with tabs; a comma wins every tie.
export function sniffDelimiter(text: string): CsvDelimiter {
    const firstLine = firstRecord(text)
    let best: CsvDelimiter = ','
    let bestCount = 0
    for (const delimiter of CANDIDATES) {
        let count = 0
        let quoted = false
        for (const char of firstLine) {
            if (char === '"') quoted = !quoted
            else if (!quoted && char === delimiter) count++
        }
        if (count > bestCount) {
            best = delimiter
            bestCount = count
        }
    }
    return best
}

function firstRecord(text: string): string {
    let quoted = false
    for (let i = 0; i < text.length; i++) {
        const char = text[i]
        if (char === '"') quoted = !quoted
        else if (!quoted && (char === '\n' || char === '\r')) return text.slice(0, i)
    }
    return text
}

export type ParsedCsv = { rows: string[][]; truncated: boolean; columnsTruncated: boolean }

// RFC 4180: a quoted field may hold the delimiter, line breaks and doubled quotes; records end at
// LF, CRLF or a lone CR. Parsing stops once `maxRows` records are read, header included, and a row
// keeps its first `maxColumns` cells. It also stops before the row that would take the table past
// `maxCells`, every row counted as wide as the widest one: that is how a table is drawn.
export function parseCsv(input: string, { delimiter, maxRows = Infinity, maxColumns = Infinity, maxCells = Infinity }: { delimiter?: CsvDelimiter; maxRows?: number; maxColumns?: number; maxCells?: number } = {}): ParsedCsv {
    const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
    const sep = delimiter ?? sniffDelimiter(text)
    const rows: string[][] = []
    let row: string[] = []
    let field = ''
    let quoted = false
    let width = 0
    let rowCut = false
    let columnsTruncated = false
    let i = 0

    const pushField = () => {
        if (row.length >= maxColumns) rowCut = true
        else row.push(field)
        field = ''
    }

    const keepRecord = (): boolean => {
        pushField()
        const widest = Math.max(width, row.length)
        if ((rows.length + 1) * widest > maxCells) return false
        rows.push(row)
        width = widest
        columnsTruncated ||= rowCut
        row = []
        rowCut = false
        return true
    }

    while (i < text.length) {
        const char = text[i]
        if (quoted) {
            if (char === '"') {
                if (text[i + 1] === '"') {
                    field += '"'
                    i += 2
                    continue
                }
                quoted = false
            } else {
                field += char
            }
            i++
            continue
        }
        if (char === '"' && field === '') {
            quoted = true
        } else if (char === sep) {
            pushField()
        } else if (char === '\n' || char === '\r') {
            if (!keepRecord()) return { rows, truncated: true, columnsTruncated }
            if (char === '\r' && text[i + 1] === '\n') i++
            if (rows.length >= maxRows) return { rows, truncated: i + 1 < text.length, columnsTruncated }
        } else {
            field += char
        }
        i++
    }
    const truncated = (field !== '' || row.length > 0) && !keepRecord()
    return { rows, truncated, columnsTruncated }
}

const MAX_ROWS = 5000
const MAX_COLUMNS = 256
const MAX_CELLS = 20 * (MAX_ROWS + 1)

export type CsvTableData = { rows: string[][]; width: number; rowCount: number; cut: boolean; columnsTruncated: boolean }

// A file as the table a screen draws, within what a browser lays out at once. `textTruncated`: the text
// is itself only the beginning of the file.
export function readCsvTable(text: string, textTruncated: boolean): CsvTableData {
    const { rows, truncated, columnsTruncated } = parseCsv(text, { maxRows: MAX_ROWS + 1, maxColumns: MAX_COLUMNS, maxCells: MAX_CELLS })
    return { rows, width: Math.max(0, ...rows.map(row => row.length)), rowCount: Math.max(0, rows.length - 1), cut: truncated || textTruncated, columnsTruncated }
}

const NUMERIC = /^[-+]?[$€£¥]?\s?[-+]?(\d{1,3}([ ,.  ]\d{3})*|\d+)([.,]\d+)?\s?(%|[$€£¥]|[kKmMbB])?$/

export function isNumericCell(cell: string): boolean {
    const value = cell.trim()
    return value !== '' && NUMERIC.test(value)
}

// A column reads as numeric when every non-empty cell under the header does.
export function numericColumns(rows: readonly (readonly string[])[]): boolean[] {
    const width = Math.max(0, ...rows.map(row => row.length))
    return Array.from({ length: width }, (_, column) => {
        const cells = rows.map(row => row[column] ?? '').filter(cell => cell.trim() !== '')
        return cells.length > 0 && cells.every(isNumericCell)
    })
}
