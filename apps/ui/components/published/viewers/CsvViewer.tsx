import { useTranslations } from 'next-intl'
import { readCsvTable } from '@/lib/published/csv'
import { TableIcon } from '@/lib/icons'
import { CsvTable } from './CsvTable'
import { ViewerPage, ViewerTopBar } from './ViewerChrome'

export function CsvViewer({ slug, name, text, textTruncated }: { slug: string; name: string; text: string; textTruncated: boolean }) {
    const t = useTranslations('published.csv')
    const table = readCsvTable(text, textTruncated)
    const meta = t('meta', { rows: table.rowCount, truncated: String(table.cut), columns: table.width, columnsTruncated: String(table.columnsTruncated) })

    return (
        <ViewerPage slug={slug} bar={<ViewerTopBar icon={TableIcon} name={name} meta={meta} />} className="pb-20">
            <CsvTable {...table} />
        </ViewerPage>
    )
}
