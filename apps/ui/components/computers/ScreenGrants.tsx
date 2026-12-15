'use client'

import { screenAppName } from '@rerun/contracts'
import { messageTime } from '@rerun/i18n/format'
import { Icon, PanelRow } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { MonitorIcon, XIcon } from '@/lib/icons'

// A lasting yes to one window of this computer, kept by the computer's settings: which coworker, which
// window, and until when (`until` null: until removed here).
type ScreenGrantItem = { id: string; coworker: string; app: string; title: string; until: string | null }

type ScreenGrantsProps = { grants: ScreenGrantItem[]; reason?: string; onRemove: (id: string) => void }

// In the Screen block of a computer's settings: the windows coworkers keep between sessions and in
// their routines, each one removed with a click.
export function ScreenGrants({ grants, reason, onRemove }: ScreenGrantsProps) {
    const t = useTranslations('computers.detail.screenGrants')
    const locale = useLocale()
    if (grants.length === 0) return null
    return (
        <div className="space-y-1.5">
            {grants.map(grant => (
                <PanelRow
                    key={grant.id}
                    className="p-2.5"
                    leading={<Icon size="sm" tone="cyan" icon={MonitorIcon} />}
                    title={t('window', { coworker: grant.coworker, app: screenAppName(grant.app) })}
                    description={grant.title || undefined}
                    meta={<span className="text-xs text-muted-foreground">{grant.until ? t('until', { time: messageTime(grant.until, locale) }) : t('always')}</span>}
                    actions={
                        <TooltipDisabledReason reason={reason}>
                            <Button variant="ghost" size="icon-xs" className="text-muted-foreground" disabled={!!reason} aria-label={t('remove', { app: screenAppName(grant.app) })} onClick={() => onRemove(grant.id)}>
                                <XIcon className="size-3.5" />
                            </Button>
                        </TooltipDisabledReason>
                    }
                />
            ))}
        </div>
    )
}
