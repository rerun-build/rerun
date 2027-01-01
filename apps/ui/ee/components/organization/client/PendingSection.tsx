import { ReadError } from '@/components/ui/read-error'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import type { ActionRead } from '@/hooks/useActionRead'

import { Section } from '../parts'

// A section of the page before its own read answers, or once it failed.
export function PendingSection({ title, description, rows, read }: { title: string; description?: string; rows: number; read: Pick<ActionRead<unknown>, 'error' | 'retry'> }) {
    return (
        <Section title={title} description={description}>
            {read.error ? <ReadError error={read.error} onRetry={read.retry} /> : <SkeletonPanelRows rows={rows} leading className="p-0" />}
        </Section>
    )
}
