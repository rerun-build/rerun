'use client'

import type { ApiKeyType, ApiKeyView } from '@/app/api/_actions/api-keys.actions'
import { Button } from '@/components/ui/button'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { BanIcon } from '@/lib/icons'
import { shortRelativeTime } from '@/lib/time'
import { Badge, type BadgeTone } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

const TYPE_TONE: Record<ApiKeyType, BadgeTone> = { read_only: 'green', full: 'orange', custom: 'brand', import: 'neutral' }

// One block for the whole set. The empty case keeps the block so the section holds its shape.
export function ApiKeyList({ keys, busy, disabledReason, onRevoke }: { keys: ApiKeyView[]; busy: boolean; disabledReason?: string; onRevoke: (key: ApiKeyView) => void }) {
    const t = useTranslations('dialogs.apiKeys')
    return (
        <PanelList className="min-w-0">
            {keys.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">{t('empty')}</p>
            ) : (
                keys.map(key => <Row key={key.id} apiKey={key} busy={busy} disabledReason={disabledReason} onRevoke={onRevoke} />)
            )}
        </PanelList>
    )
}

function Row({ apiKey, busy, disabledReason, onRevoke }: { apiKey: ApiKeyView; busy: boolean; disabledReason?: string; onRevoke: (key: ApiKeyView) => void }) {
    const t = useTranslations('dialogs.apiKeys')
    const locale = useLocale()
    return (
        <PanelRow
            title={
                <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate">{apiKey.name}</span>
                    <Badge size="xs" tone={TYPE_TONE[apiKey.type]} className="shrink-0">
                        {t(`types.${apiKey.type}.label`)}
                    </Badge>
                </span>
            }
            description={<span className="font-mono text-[11px]">{apiKey.keyPrefix}…</span>}
            actions={
                <>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{apiKey.lastUsedAt ? t('lastUsed', { time: shortRelativeTime(apiKey.lastUsedAt, locale) }) : t('neverUsed')}</span>
                    {/* Revoking breaks whatever runs on that key, so the click only asks: the confirmation
                        dialog is what actually revokes. */}
                    <TooltipDisabledReason reason={disabledReason} className="shrink-0">
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            disabled={busy || !!disabledReason}
                            onClick={() => onRevoke(apiKey)}
                            title={disabledReason ? undefined : t('revokeThisKey')}
                            aria-label={t('revokeThisKey')}
                            className="shrink-0 text-muted-foreground transition-colors hover:text-destructive"
                        >
                            <BanIcon className="size-4" />
                        </Button>
                    </TooltipDisabledReason>
                </>
            }
        />
    )
}
