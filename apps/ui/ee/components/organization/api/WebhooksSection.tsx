'use client'

import { WEBHOOK_MAX_ENDPOINTS } from '@rerun/contracts'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { PanelList, PanelRow } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import type { OrganizationWebhook } from '@/ee/services/organization-webhooks.service'
import { PlusIcon, Trash2Icon, WebhookIcon } from '@/lib/icons'

import { useHeldBy } from '../frame/WriteGuard'
import { LISTED } from '../page/listed'
import { Section } from '../parts'
import type { WriteBlock } from '../types'
import { CreateWebhookDialog, type CreateWebhook } from './CreateWebhookDialog'

type WebhooksSectionProps = { webhooks: OrganizationWebhook[]; brandName: string; block: WriteBlock | null; onCreate: CreateWebhook; onDelete: (webhook: OrganizationWebhook) => void }

export function WebhooksSection({ webhooks, brandName, block, onCreate, onDelete }: WebhooksSectionProps) {
    const t = useTranslations('organization.api.developers')
    const { guard } = useHeldBy(block)
    const [creating, setCreating] = useState(false)
    return (
        <Section
            title={t('title')}
            info={t('info')}
            description={t('line')}
            actions={
                <Button variant="outline" size="sm" onClick={guard(() => setCreating(true))}>
                    <PlusIcon />
                    {t('add')}
                </Button>
            }
        >
            <p className="px-1 text-xs text-muted-foreground">{t('webhooks')}</p>
            <PanelList>
                {webhooks.length === 0 && <p className="p-3 text-sm text-muted-foreground">{t('empty')}</p>}
                <AnimatedList appearOnMount={false}>
                    {webhooks.map(webhook => (
                        <AnimatedListItem key={webhook.id} className={LISTED}>
                            <WebhookRow webhook={webhook} block={block} onDelete={() => onDelete(webhook)} />
                        </AnimatedListItem>
                    ))}
                </AnimatedList>
            </PanelList>
            <p className="px-1 text-xs text-pretty text-muted-foreground">{t('webhooksLine', { max: WEBHOOK_MAX_ENDPOINTS })}</p>
            <CreateWebhookDialog open={creating} onOpenChange={setCreating} brandName={brandName} onCreate={onCreate} />
        </Section>
    )
}

function WebhookRow({ webhook: { name, url, events }, block, onDelete }: { webhook: OrganizationWebhook; block: WriteBlock | null; onDelete: () => void }) {
    const t = useTranslations('organization.api.developers')
    const { guard } = useHeldBy(block)
    const [deleting, setDeleting] = useState(false)
    return (
        <>
            <PanelRow
                leading={
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background ring-1 ring-border">
                        <WebhookIcon className="size-4 text-muted-foreground" />
                    </span>
                }
                title={name}
                description={
                    <span dir="ltr" className="font-mono break-all">
                        {url}
                    </span>
                }
                actions={
                    <>
                        <span className="text-xs text-muted-foreground tabular-nums">{t('events', { count: events.length })}</span>
                        <Button variant="ghost" size="icon-sm" aria-label={t('delete', { name })} className="text-muted-foreground" onClick={guard(() => setDeleting(true))}>
                            <Trash2Icon />
                        </Button>
                    </>
                }
            />
            <ConfirmDialog open={deleting} onOpenChange={setDeleting} title={t('deleteConfirm.title', { name })} description={t('deleteConfirm.line')} confirmLabel={t('deleteConfirm.confirm')} onConfirm={onDelete} />
        </>
    )
}
