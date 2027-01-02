import { useTranslations } from 'next-intl'

import type { CsvTableData } from '@/lib/published/csv'

import { ViewerTable } from './ViewerTable'

// A table, and under it what it leaves out: its rows or its columns cut short are said, never silent.
export function CsvTable({ rows, width, rowCount, cut, columnsTruncated }: CsvTableData) {
    const t = useTranslations('published.csv')
    return (
        <>
            <ViewerTable rows={rows} width={width} />
            {cut && <p className="px-4 py-3 text-xs text-muted-foreground">{t('truncated', { rows: rowCount })}</p>}
            {columnsTruncated && <p className="px-4 py-3 text-xs text-muted-foreground">{t('columnsTruncated', { columns: width })}</p>}
        </>
    )
}
