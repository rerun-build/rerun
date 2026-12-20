'use client'

import { urlHost, WEBHOOK_MAX_ATTEMPTS } from '@rerun/contracts'
import { timeAgo } from '@rerun/i18n/format'
import { Badge, Skeleton, type BadgeTone } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import type { WebhookHealth, WebhookView } from '@/app/api/_actions/webhooks.actions'
import { PanelList } from '@/components/ui/panel-list'
import { PANEL_ROW_SEPARATOR, PanelRow } from '@/components/ui/panel-row'
import { Switch } from '@/components/ui/switch'
import { ChevronRightIcon, WebhookIcon } from '@/lib/icons'
import { shortUntil } from '@/lib/time'
import { cn } from '@/lib/utils'

import { useWorkspaceCoworkers } from './CoworkerSelect'
import { WebhookBlock } from './WebhookBlock'

const HEALTH_TONE: Record<WebhookHealth | 'paused', BadgeTone> = { ok: 'green', failing: 'red', never: 'neutral', paused: 'neutral' }

function HealthBadge({ webhook }: { webhook: Pick<WebhookView, 'enabled' | 'health'> }) {
    const t = useTranslations('dialogs.webhooks.health')
    const health = webhook.enabled ? webhook.health : 'paused'
    return (
        <Badge size="xs" tone={HEALTH_TONE[health]} className="shrink-0">
            {t(health)}
        </Badge>
    )
}

// How the last delivery went, so a failing endpoint says why on the list instead of behind a click.
function LastDeliveryLine({ webhook }: { webhook: WebhookView }) {
    const t = useTranslations('dialogs.webhooks')
    const locale = useLocale()
    const last = webhook.lastDelivery
    const code = last?.code === null || last?.code === undefined ? t('detail.timedOut') : String(last.code)
    const line = !webhook.enabled
        ? t('last.paused')
        : !last
          ? t('health.never')
          : last.status === 'pending'
            ? t('last.pending', { time: timeAgo(last.attemptedAt, locale) })
            : last.status === 'retrying'
              ? last.nextAttemptAt
                  ? t('last.retrying', { time: timeAgo(last.attemptedAt, locale), code, when: shortUntil(last.nextAttemptAt, locale) })
                  : t('last.retryingSoon', { time: timeAgo(last.attemptedAt, locale), code })
              : last.status === 'failed'
                ? t('last.failed', { time: timeAgo(last.attemptedAt, locale), attempts: WEBHOOK_MAX_ATTEMPTS, code })
                : t('last.delivered', { time: timeAgo(last.attemptedAt, locale), code })
    const failing = webhook.enabled && webhook.health === 'failing'
    return (
        <span suppressHydrationWarning className={cn('text-xs text-pretty', failing ? 'text-destructive' : 'text-muted-foreground')}>
            {line}
        </span>
    )
}

export function WebhookList({ webhooks, onOpen, onToggle }: { webhooks: WebhookView[]; onOpen: (webhook: WebhookView) => void; onToggle: (webhook: WebhookView, enabled: boolean) => void }) {
    const t = useTranslations('dialogs.webhooks')
    const coworkers = useWorkspaceCoworkers()
    const namesOf = (agentIds: string[] | null) =>
        agentIds === null
            ? t('coworkers.all')
            : coworkers
                  .filter(coworker => agentIds.includes(coworker.id))
                  .map(coworker => coworker.name)
                  .join(', ')

    if (webhooks.length === 0)
        return (
            <WebhookBlock className="space-y-1 p-3">
                <p className="text-sm">{t('emptyTitle')}</p>
                <p className="text-sm text-muted-foreground">{t('emptyDescription')}</p>
            </WebhookBlock>
        )

    return (
        <PanelList className="@container min-w-0">
            {webhooks.map(webhook => (
                <PanelRow
                    key={webhook.id}
                    icon={WebhookIcon}
                    onClick={() => onOpen(webhook)}
                    title={
                        <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate">{webhook.name}</span>
                            <HealthBadge webhook={webhook} />
                        </span>
                    }
                    description={
                        <>
                            <span dir="ltr" className="font-mono">
                                {urlHost(webhook.url) ?? webhook.url}
                            </span>
                            {` · ${t('rowScope', { count: webhook.events.length, coworkers: namesOf(webhook.agentIds) })}`}
                        </>
                    }
                    actions={
                        <>
                            {/* The row opens the webhook; its switch only pauses it. */}
                            <span className="flex" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                                <Switch checked={webhook.enabled} onCheckedChange={enabled => onToggle(webhook, enabled)} aria-label={t('toggle', { name: webhook.name })} />
                            </span>
                            <ChevronRightIcon className="hidden size-4 shrink-0 text-muted-foreground @md:block rtl:rotate-180" />
                        </>
                    }
                >
                    <LastDeliveryLine webhook={webhook} />
                </PanelRow>
            ))}
        </PanelList>
    )
}

// The rows the list is about to show, drawn as a row of the list: its icon tile, the name and its
// badge, the host, the last delivery, the switch.
export function WebhookListSkeleton({ rows = 3 }: { rows?: number }) {
    return (
        <PanelList>
            {Array.from({ length: rows }).map((_, index) => (
                <div key={index} className="group/row flex items-center gap-3 ps-4">
                    <Skeleton className="size-10 shrink-0 rounded-lg" />
                    <div className={cn('flex min-w-0 flex-1 items-center gap-3 py-3 pe-4', PANEL_ROW_SEPARATOR)}>
                        <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center gap-1.5">
                                <Skeleton className="h-3.5 w-24" />
                                <Skeleton className="h-3.5 w-14 rounded-full" />
                            </div>
                            <Skeleton className="h-3 w-2/3" />
                            <Skeleton className="h-3 w-1/2" />
                        </div>
                        <Skeleton className="h-[22px] w-10 shrink-0 rounded-full" />
                    </div>
                </div>
            ))}
        </PanelList>
    )
}
