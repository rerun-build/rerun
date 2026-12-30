'use client'

import { numericColumns } from '@/lib/published/csv'
import { VIEWER_DOCUMENT_READY } from '@/lib/published/marker'
import { cn } from '@/lib/utils'

export function TableGrid({ rows, width }: { rows: string[][]; width: number }) {
    const [header = [], ...body] = rows
    const numeric = numericColumns(body)
    return (
        <table {...{ [VIEWER_DOCUMENT_READY]: '' }} className="min-w-full border-separate border-spacing-0 text-sm">
            <thead>
                <tr>
                    <th className="sticky top-0 start-0 z-20 w-10 border-e border-b bg-muted px-2 py-2 text-end font-mono text-[11px] font-normal text-muted-foreground">#</th>
                    {Array.from({ length: width }, (_, c) => (
                        <th key={c} className={cn('sticky top-0 z-10 border-b bg-muted px-3 py-2 text-start font-medium whitespace-nowrap', numeric[c] && 'text-end')}>
                            {header[c] ?? ''}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {body.map((row, r) => (
                    <tr key={r} className="hover:bg-muted/40">
                        <td className="sticky start-0 border-e border-b bg-background px-2 py-2 text-end font-mono text-[11px] text-muted-foreground">{r + 1}</td>
                        {Array.from({ length: width }, (_, c) => (
                            <td key={c} className={cn('max-w-[28rem] truncate border-b px-3 py-2 whitespace-nowrap', numeric[c] && 'text-end tabular-nums')} title={row[c]}>
                                {row[c] ?? ''}
                            </td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    )
}
