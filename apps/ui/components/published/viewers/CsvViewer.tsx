import { useTranslations } from 'next-intl'
import { parseCsv } from '@/lib/published/csv'
import { TableIcon } from '@/lib/icons'
import { ViewerPage, ViewerTopBar } from './ViewerChrome'
import { ViewerTable } from './ViewerTable'

const MAX_CSV_ROWS = 5000
const MAX_CSV_COLUMNS = 256
const MAX_CSV_CELLS = 20 * (MAX_CSV_ROWS + 1)

export function CsvViewer({ slug, name, text, textTruncated }: { slug: string; name: string; text: string; textTruncated: boolean }) {
    const t = useTranslations('published.csv')
    const { rows, truncated, columnsTruncated } = parseCsv(text, { maxRows: MAX_CSV_ROWS + 1, maxColumns: MAX_CSV_COLUMNS, maxCells: MAX_CSV_CELLS })
    const width = Math.max(0, ...rows.map(row => row.length))
    const rowCount = Math.max(0, rows.length - 1)
    const cut = truncated || textTruncated
    const meta = t('meta', { rows: rowCount, truncated: String(cut), columns: width, columnsTruncated: String(columnsTruncated) })

    return (
        <ViewerPage slug={slug} bar={<ViewerTopBar icon={TableIcon} name={name} meta={meta} />} className="pb-20">
            <ViewerTable rows={rows} width={width} />
            {cut && <p className="px-4 py-3 text-xs text-muted-foreground">{t('truncated', { rows: rowCount })}</p>}
            {columnsTruncated && <p className="px-4 py-3 text-xs text-muted-foreground">{t('columnsTruncated', { columns: width })}</p>}
        </ViewerPage>
    )
}
