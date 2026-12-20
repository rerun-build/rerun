'use client'

import type { ApiKeyType, ApiKeyView } from '@/app/api/_actions/api-keys.actions'
import { Button } from '@/components/ui/button'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useNow } from '@/hooks/useNow'
import { KeyIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { DAY_MS } from '@rerun/contracts'
import { longDate, shortDate, timeAgo } from '@rerun/i18n/format'
import { Badge, type BadgeTone } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

const TYPE_TONE: Record<ApiKeyType, BadgeTone> = { read_only: 'green', full: 'orange', custom: 'brand', import: 'neutral' }

// A key nobody used for this long is worth a look: it still acts with its access.
const IDLE_DAYS = 30

// A key never expires: a date of another year keeps its year.
const inYear = (iso: string, now: number) => new Date(iso).getFullYear() === new Date(now).getFullYear()

// One block for the whole set. The empty case keeps the block so the section holds its shape.
export function ApiKeyList({ keys, busy, disabledReason, onRevoke }: { keys: ApiKeyView[]; busy: boolean; disabledReason?: string; onRevoke: (key: ApiKeyView) => void }) {
    const t = useTranslations('dialogs.apiKeys')
    return (
        <PanelList className="@container min-w-0">
            {keys.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">{t('empty')}</p>
            ) : (
                keys.map(key => <Row key={key.id} apiKey={key} busy={busy} disabledReason={disabledReason} onRevoke={onRevoke} />)
            )}
        </PanelList>
    )
}

// The line under the name says what a person checks before revoking: which key, whether something still
// uses it, and who made it.
function Row({ apiKey, busy, disabledReason, onRevoke }: { apiKey: ApiKeyView; busy: boolean; disabledReason?: string; onRevoke: (key: ApiKeyView) => void }) {
    const t = useTranslations('dialogs.apiKeys')
    const locale = useLocale()
    const now = useNow(null)
    const idleDays = Math.floor((now - new Date(apiKey.lastUsedAt ?? apiKey.createdAt).getTime()) / DAY_MS)
    const idle = idleDays >= IDLE_DAYS
    const use = apiKey.lastUsedAt ? t('usedAgo', { time: inYear(apiKey.lastUsedAt, now) ? timeAgo(apiKey.lastUsedAt, locale) : longDate(apiKey.lastUsedAt, locale) }) : idle ? t('neverUsedFor', { days: idleDays }) : t('neverUsed')
    const type = t(`types.${apiKey.type}.label`)
    return (
        <PanelRow
            icon={KeyIcon}
            title={
                <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{apiKey.name}</span>
                    <Badge size="xs" tone={TYPE_TONE[apiKey.type]} className="hidden shrink-0 @md:inline-flex">
                        {type}
                    </Badge>
                </span>
            }
            description={
                <>
                    <Badge size="xs" tone={TYPE_TONE[apiKey.type]} className="me-1.5 @md:hidden">
                        {type}
                    </Badge>
                    <span dir="ltr" className="font-mono">
                        {apiKey.keyPrefix}…
                    </span>
                    {' · '}
                    <span suppressHydrationWarning className={cn(idle && 'text-warning')}>
                        {use}
                    </span>
                    {apiKey.createdBy && <span suppressHydrationWarning className="hidden @md:inline">{` · ${t('createdBy', { name: apiKey.createdBy, date: inYear(apiKey.createdAt, now) ? shortDate(apiKey.createdAt, locale) : longDate(apiKey.createdAt, locale) })}`}</span>}
                </>
            }
            actions={
                // Revoking breaks whatever runs on that key, so the click only asks: the confirmation dialog is
                // what actually revokes.
                <TooltipDisabledReason reason={disabledReason} className="shrink-0">
                    <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={busy || !!disabledReason}
                        onClick={() => onRevoke(apiKey)}
                        aria-label={t('revokeNamed', { name: apiKey.name })}
                        className="text-muted-foreground hover:text-destructive"
                    >
                        {t('revokeOne')}
                    </Button>
                </TooltipDisabledReason>
            }
        />
    )
}
