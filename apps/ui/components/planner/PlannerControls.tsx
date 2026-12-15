import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { SearchIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import type { Planner } from './usePlanner'

export function SearchEntries({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
    const t = useTranslations('workspace.planner')
    return (
        <div className="relative">
            <SearchIcon className="pointer-events-none absolute start-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" className="h-9 ps-9" aria-label={label} title={t('search')} placeholder={label} value={value} onChange={event => onChange(event.target.value)} />
        </div>
    )
}

export function PlannerFailure({ failure }: Pick<Planner, 'failure'>) {
    const t = useTranslations('workspace.planner')
    const common = useTranslations('common')
    if (!failure) return null
    return (
        <Alert variant="danger" className="mx-4 mt-3 w-auto">
            <AlertDescription>{failure === 'error' ? common('somethingWentWrong') : t(failure)}</AlertDescription>
        </Alert>
    )
}

export function ConfirmEntry({ action, name, pending, onCancel, onConfirm }: {
    action: 'delete' | 'discard' | null
    name: string
    pending: boolean
    onCancel: () => void
    onConfirm: () => void
}) {
    const t = useTranslations('workspace.planner')
    const discard = useTranslations('files.editor')
    const remove = useTranslations('dialogs.confirm')
    return (
        <ConfirmDialog
            open={action !== null}
            onOpenChange={open => !open && onCancel()}
            title={action === 'delete' ? t('deleteTitle', { title: name }) : discard('discardTitle')}
            description={action === 'delete' ? t('deleteHint') : discard('discardDescription', { name })}
            confirmLabel={action === 'delete' ? remove('confirm') : discard('discard')}
            pending={pending}
            onConfirm={event => { event.preventDefault(); onConfirm() }}
        />
    )
}
