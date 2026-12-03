'use client'

import { AUDIT_EVENTS_LIMIT, type AuditEvent, auditCategoryOf } from '@rerun/contracts'
import { EmptyState, ScrollFade, Skeleton } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { readWorkspaceAuditAction, type WorkspaceAuditResult } from '@/app/api/_actions/audit.actions'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Dialog } from '@/components/ui/dialog'
import { PanelSteps } from '@/components/ui/panel-steps'
import { ScrollTextIcon, ServerIcon } from '@/lib/icons'

import { AuditEventDetail } from './AuditEventDetail'
import { AuditEventsTable } from './AuditEventsTable'
import { AuditFilterBar, useAuditFilters } from './AuditFilterBar'
import { CATEGORY_ICONS, useAuditExport, useAuditText } from './audit-shared'

// `truncated`: the machine kept more events than it sends back, the oldest are left out.
type AuditLogProps = { events: AuditEvent[]; workspaceName: string; now: number; loading?: boolean; truncated?: boolean }

// The filters cover a year at most: the log is read once, as the dialog opens, and filtered here.
const LOADED_DAYS = 365
const DAY_MS = 86_400_000

type Loaded = { result: WorkspaceAuditResult; now: number }

export function AuditLogDialog({ open, onOpenChange, workspaceName }: { open: boolean; onOpenChange: (open: boolean) => void; workspaceName: string }) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <PanelDialogContent showCloseButton className="sm:h-[min(56rem,94dvh)] sm:max-w-[min(64rem,96vw)]">
                <WorkspaceAuditLog workspaceName={workspaceName} />
            </PanelDialogContent>
        </Dialog>
    )
}

// Mounted each time the dialog opens, so every opening reads the log afresh.
function WorkspaceAuditLog({ workspaceName }: { workspaceName: string }) {
    const [loaded, setLoaded] = useState<Loaded | null>(null)

    useEffect(() => {
        let current = true
        const now = Date.now()
        readWorkspaceAuditAction({ from: new Date(now - LOADED_DAYS * DAY_MS).toISOString(), to: new Date(now).toISOString() })
            .catch((): WorkspaceAuditResult => ({ ok: false, reason: 'unreachable' }))
            .then(result => current && setLoaded({ result, now }))
        return () => {
            current = false
        }
    }, [])

    if (!loaded) return <AuditLogPanel events={[]} workspaceName={workspaceName} now={0} loading />
    if (!loaded.result.ok) return <AuditLogUnavailable reason={loaded.result.reason} />
    return <AuditLogPanel events={loaded.result.events} workspaceName={workspaceName} now={loaded.now} truncated={loaded.result.truncated} />
}

function AuditLogUnavailable({ reason }: { reason: 'noEngine' | 'unreachable' | 'outdated' }) {
    const t = useTranslations('dialogs.auditLog')
    return (
        <>
            <DialogHeaderBar icon={ScrollTextIcon} title={t('title')} description={t('description')} />
            <EmptyState icon={ServerIcon} title={t(`error.${reason}.title`)} description={t(`error.${reason}.description`)} className="py-24" />
        </>
    )
}

// The Usage dialog's bar and table, on the events of the workspace: who changed what, day by day.
export function AuditLogPanel({ events, workspaceName, now, loading, truncated }: AuditLogProps) {
    const text = useAuditText()
    const api = useAuditFilters(events, now)
    const exportCsv = useAuditExport()
    const [openId, setOpenId] = useState<string | null>(null)
    const open = openId ? events.find(event => event.id === openId) : undefined

    return (
        <>
            <DialogHeaderBar
                icon={open ? CATEGORY_ICONS[auditCategoryOf(open)] : ScrollTextIcon}
                title={open ? text.actorName(open.actor) : text.t('title')}
                description={open ? text.sentence(open) : text.t('description')}
                onBack={open ? () => setOpenId(null) : undefined}
                backLabel={text.t('title')}
                page={{ key: open?.id ?? 'log', depth: open ? 1 : 0 }}
            />
            <div className="flex min-h-0 flex-1 flex-col">
                <PanelSteps stepKey={open ? 'event' : 'log'} depth={open ? 1 : 0}>
                    <ScrollFade className="@container min-h-0 flex-1">
                        {loading ? (
                            <AuditLogSkeleton />
                        ) : open ? (
                            <div className="p-4">
                                <AuditEventDetail event={open} />
                            </div>
                        ) : !events.length ? (
                            <EmptyState icon={ScrollTextIcon} title={text.t('empty.title')} description={text.t('empty.description')} className="py-24" />
                        ) : (
                            <div className="flex flex-col gap-5 p-4">
                                <AuditFilterBar api={api} events={events} now={now} onExport={() => exportCsv(api.filtered, workspaceName)} />
                                {truncated && <p className="text-xs text-muted-foreground">{text.t('truncated', { limit: AUDIT_EVENTS_LIMIT })}</p>}
                                <AuditEventsTable events={api.filtered} onOpen={event => setOpenId(event.id)} />
                            </div>
                        )}
                    </ScrollFade>
                </PanelSteps>
            </div>
        </>
    )
}

function AuditLogSkeleton() {
    return (
        <div className="flex flex-col gap-5 p-4">
            <div className="flex flex-wrap gap-2">
                {[32, 20, 20, 20].map((width, i) => (
                    <Skeleton key={i} className="h-9 rounded-lg" style={{ width: `${width * 4}px` }} />
                ))}
            </div>
            <Skeleton className="h-8 w-40 rounded-lg" />
            <div className="space-y-px overflow-hidden rounded-xl">
                {Array.from({ length: 8 }, (_, i) => (
                    <Skeleton key={i} className="h-11 rounded-none" />
                ))}
            </div>
        </div>
    )
}
