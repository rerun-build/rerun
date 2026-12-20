'use client'

import { useCallback, useEffect, useState } from 'react'

import { WEBHOOK_RETRY_MINUTES, WEBHOOK_SIGNATURE_HEADER } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import {
    createWebhookAction,
    deleteWebhookAction,
    getWebhookAction,
    listWebhooksAction,
    redeliverWebhookAction,
    rotateWebhookSecretAction,
    sendTestWebhookAction,
    setWebhookEnabledAction,
    updateWebhookAction,
    type WebhookDeliveryView,
    type WebhookDetail,
    type WebhookInput,
    type WebhookView,
} from '@/app/api/_actions/webhooks.actions'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DocsLink } from '@/components/ui/docs-link'
import { PanelSection } from '@/components/ui/panel-list'
import { PanelSteps } from '@/components/ui/panel-steps'
import { useErrorText, type Refusal } from '@/hooks/useErrorText'
import { PlusIcon, SendIcon, WebhookIcon } from '@/lib/icons'
import { sameEntries } from '@/lib/utils'
import { UnsavedChangesBar } from '@rerun/ui/forms'
import { useSettingsSubPage } from '@/components/settings/settings-sub-page'

import { CoworkerSelect } from './CoworkerSelect'
import { DeliveryLog } from './DeliveryLog'
import { EventPicker } from './EventPicker'
import { NewWebhookForm } from './NewWebhookForm'
import { SigningSecret } from './SigningSecret'
import { WebhookList, WebhookListSkeleton } from './WebhookList'

type Page = { key: 'list' } | { key: 'new' } | { key: 'detail'; id: string }

// A delivery still being sent shows its answer a moment later: the log is read again until it has one.
const PENDING_REFRESH_MS = 2500

const RETRY_HOURS = Math.round(WEBHOOK_RETRY_MINUTES.reduce((sum, minutes) => sum + minutes, 0) / 60)

// The Webhooks tab of the API & MCP page. The signing secret shown in clear goes away with the page,
// like a fresh API key.
export function WebhooksPage() {
    const t = useTranslations('dialogs.webhooks')
    const errorText = useErrorText()
    const [page, setPage] = useState<Page>({ key: 'list' })
    const [webhooks, setWebhooks] = useState<WebhookView[]>([])
    const [loading, setLoading] = useState(true)
    const [detail, setDetail] = useState<WebhookDetail | null>(null)
    const [busy, setBusy] = useState(false)
    const [confirming, setConfirming] = useState<'delete' | 'rotate' | null>(null)

    const refreshList = useCallback(async () => {
        const result = await listWebhooksAction()
        setLoading(false)
        if (!result.ok) {
            toast.error(errorText(result))
            return
        }
        setWebhooks(result.webhooks)
    }, [errorText])

    const refreshDetail = useCallback(
        async (id: string) => {
            const result = await getWebhookAction(id)
            if (!result.ok) {
                toast.error(errorText(result))
                return
            }
            setDetail(result.webhook)
        },
        [errorText],
    )

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the list once as the page opens
        void refreshList()
    }, [refreshList])

    const detailId = page.key === 'detail' ? page.id : null
    const sending = detail?.deliveries.some(delivery => delivery.status === 'pending') ?? false
    useEffect(() => {
        if (!detailId || !sending) return
        const timer = setTimeout(() => void refreshDetail(detailId), PENDING_REFRESH_MS)
        return () => clearTimeout(timer)
    }, [detailId, sending, detail, refreshDetail])

    const openDetail = (id: string) => {
        setDetail(null)
        setPage({ key: 'detail', id })
        void refreshDetail(id)
    }

    const backToList = () => {
        setPage({ key: 'list' })
        setDetail(null)
        void refreshList()
    }

    const create = async (input: WebhookInput) => {
        const result = await createWebhookAction(input)
        if (!result.ok) {
            toast.error(errorText(result))
            return
        }
        toast.success(t('new.created', { name: input.name.trim() }))
        void refreshList()
        openDetail(result.id)
    }

    const toggle = async (webhook: WebhookView, enabled: boolean) => {
        setWebhooks(current => current.map(row => (row.id === webhook.id ? { ...row, enabled } : row)))
        const result = await setWebhookEnabledAction(webhook.id, enabled)
        if (!result.ok) {
            toast.error(errorText(result))
            return refreshList()
        }
        toast.success(t(enabled ? 'resumed' : 'paused', { name: webhook.name }))
    }

    const run = async (action: () => Promise<{ ok: true } | ({ ok: false } & Refusal)>, success?: string) => {
        if (busy) return false
        setBusy(true)
        const result = await action()
        setBusy(false)
        if (!result.ok) {
            toast.error(errorText(result))
            return false
        }
        if (success) toast.success(success)
        return true
    }

    const depth = page.key === 'list' ? 0 : 1
    useSettingsSubPage(
        page.key === 'list'
            ? null
            : {
                  key: page.key === 'detail' ? `detail-${page.id}` : 'new',
                  icon: WebhookIcon,
                  title: page.key === 'new' ? t('new.title') : (detail?.name ?? t('title')),
                  description: page.key === 'new' ? t('new.description') : (detail?.url ?? ''),
                  onBack: backToList,
                  backLabel: t('title'),
              }
    )

    return (
        <>
            <PanelSteps stepKey={page.key} depth={depth}>
                {/* The detail lays out its own padding: its unsaved changes bar floats across the whole page. */}
                {page.key === 'detail' && detail ? (
                    <WebhookDetailPage
                        key={detail.id}
                        webhook={detail}
                        busy={busy}
                        onRotate={() => setConfirming('rotate')}
                        onDelete={() => setConfirming('delete')}
                        onSendTest={() => void run(() => sendTestWebhookAction(detail.id), t('detail.testSent')).then(ok => {
                                if (ok) void refreshDetail(detail.id)
                            })}
                        onRedeliver={(delivery: WebhookDeliveryView) => void run(() => redeliverWebhookAction(delivery.id), t('detail.redelivered')).then(ok => {
                                if (ok) void refreshDetail(detail.id)
                            })}
                        onSave={async (input: Pick<WebhookInput, 'events' | 'agentIds'>) => {
                            const result = await updateWebhookAction(detail.id, input)
                            if (!result.ok) return errorText(result)
                            await refreshDetail(detail.id)
                            return null
                        }}
                    />
                ) : (
                    <div className="flex min-w-0 flex-col gap-6 p-4">
                        {page.key === 'new' ? (
                            <NewWebhookForm onCancel={backToList} onCreate={create} />
                        ) : page.key === 'detail' ? (
                            <WebhookListSkeleton rows={4} />
                        ) : (
                            <PanelSection
                                label={t('endpointsSection')}
                                description={t('endpointsDescription')}
                                aside={
                                    <Button size="sm" variant="outline" onClick={() => setPage({ key: 'new' })}>
                                        <PlusIcon />
                                        {t('new.open')}
                                    </Button>
                                }
                            >
                                {loading ? <WebhookListSkeleton /> : <WebhookList webhooks={webhooks} onOpen={webhook => openDetail(webhook.id)} onToggle={(webhook, enabled) => void toggle(webhook, enabled)} />}
                                <div className="flex justify-end px-1">
                                    <DocsLink path="/api/outgoing-webhooks">{t('docsLink')}</DocsLink>
                                </div>
                            </PanelSection>
                        )}
                    </div>
                )}
            </PanelSteps>

            {detail && (
                <>
                    <ConfirmDialog
                        open={confirming === 'delete'}
                        onOpenChange={next => !next && setConfirming(null)}
                        title={t('delete.title')}
                        description={t('delete.description', { name: detail.name })}
                        confirmLabel={t('delete.confirm')}
                        pending={busy}
                        onConfirm={event => {
                            event.preventDefault()
                            void run(() => deleteWebhookAction(detail.id), t('delete.done', { name: detail.name })).then(ok => {
                                setConfirming(null)
                                if (ok) backToList()
                            })
                        }}
                    />
                    <ConfirmDialog
                        open={confirming === 'rotate'}
                        onOpenChange={next => !next && setConfirming(null)}
                        title={t('rotate.title')}
                        description={t('rotate.description')}
                        confirmLabel={t('rotate.confirm')}
                        pending={busy}
                        onConfirm={event => {
                            event.preventDefault()
                            void run(() => rotateWebhookSecretAction(detail.id), t('rotate.done')).then(ok => {
                                setConfirming(null)
                                if (ok) void refreshDetail(detail.id)
                            })
                        }}
                    />
                </>
            )}
        </>
    )
}

function WebhookDetailPage({
    webhook,
    busy,
    onRotate,
    onDelete,
    onSendTest,
    onRedeliver,
    onSave,
}: {
    webhook: WebhookDetail
    busy: boolean
    onRotate: () => void
    onDelete: () => void
    onSendTest: () => void
    onRedeliver: (delivery: WebhookDeliveryView) => void
    // Resolves with the refusal to show, or null once saved.
    onSave: (input: Pick<WebhookInput, 'events' | 'agentIds'>) => Promise<string | null>
}) {
    const t = useTranslations('dialogs.webhooks.detail')
    const tEvents = useTranslations('dialogs.webhooks.events')
    const [events, setEvents] = useState(webhook.events)
    const [scope, setScope] = useState(webhook.agentIds)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const dirty = !sameEntries(events, webhook.events) || (scope === null || webhook.agentIds === null ? scope !== webhook.agentIds : !sameEntries(scope, webhook.agentIds))

    const save = async () => {
        setSaving(true)
        setError(null)
        setError(await onSave({ events, agentIds: scope }))
        setSaving(false)
    }

    const discard = () => {
        setEvents(webhook.events)
        setScope(webhook.agentIds)
        setError(null)
    }

    return (
        <>
            <div className="flex min-w-0 flex-col gap-6 p-4">
                <PanelSection
                    label={t('secretSection')}
                    description={t.rich('secretHelp', { header: WEBHOOK_SIGNATURE_HEADER, mono: chunks => <span className="font-mono">{chunks}</span> })}
                >
                    <SigningSecret secret={webhook.secret} onRotate={onRotate} />
                </PanelSection>
                <PanelSection
                    label={t('deliveriesSection')}
                    description={t('deliveriesDescription', { hours: RETRY_HOURS })}
                    aside={
                        <Button size="sm" variant="outline" disabled={busy} onClick={onSendTest}>
                            <SendIcon />
                            {t('sendTest')}
                        </Button>
                    }
                >
                    {/* Keyed by the newest delivery: one that just arrived opens, like the first one shown. */}
                    <DeliveryLog key={webhook.deliveries[0]?.id ?? 'none'} deliveries={webhook.deliveries} onRedeliver={onRedeliver} />
                </PanelSection>
                <PanelSection label={t('coworkersSection')} description={t('coworkersDescription')}>
                    <CoworkerSelect value={scope} onChange={setScope} />
                </PanelSection>
                <PanelSection label={t('eventsSection')} description={t('eventsDescription')}>
                    <EventPicker selected={events} onChange={setEvents} />
                </PanelSection>
                <PanelSection
                    label={t('deleteTitle')}
                    description={t('deleteDescription')}
                    aside={
                        <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" disabled={busy} onClick={onDelete}>
                            {t('delete')}
                        </Button>
                    }
                />
            </div>
            <UnsavedChangesBar dirty={dirty} saving={saving} error={error} disabledReason={events.length === 0 ? tEvents('needsOne') : undefined} onSave={() => void save()} onDiscard={discard} />
        </>
    )
}
