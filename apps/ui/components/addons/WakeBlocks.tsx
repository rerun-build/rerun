'use client'

import { Checkbox } from '@/components/ui/checkbox'
import { Icon } from '@/components/ui/icon'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PANEL_CARD, PANEL_ROW_SEPARATOR, PanelToggle } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { CoworkerFace } from '@rerun/ui/inbox'
import type { CSSProperties } from 'react'
import { useAddonActions } from './addon-actions'
import { ADDON_EVENTS, rowKey, withEvent, type AddonBlockProps, type AddonCoworker, type AddonView } from './addon'
import { CoworkerPicker, useAccountOfRow } from './AddonBlocks'
import { useLockReason } from './AddonConnection'
import { useAddonText } from './useAddonText'

// Why nothing can wake a coworker here: its role, or the workspace turned its mail off.
export function useWakeLock() {
    const { t } = useAddonText()
    const lockReason = useLockReason()
    return (addon: AddonView, coworker: Pick<AddonCoworker, 'locked'>) => lockReason(coworker.locked) ?? (addon.rules.receivesMail === false ? t('wake.mailOff') : undefined)
}

function CoworkerCell({ addon, coworker, detail }: { addon: AddonView; coworker: AddonCoworker; detail: string | undefined }) {
    const { openCoworker } = useAddonActions()
    const content = (
        <>
            <CoworkerFace agentId={coworker.id} size={24} />
            <span className="flex min-w-0 flex-col">
                <span className="line-clamp-2 text-sm font-medium break-words @md/wake:line-clamp-1">{coworker.name}</span>
                {detail && <span className="truncate text-xs text-muted-foreground">{detail}</span>}
            </span>
        </>
    )
    const className = 'flex min-w-0 items-center gap-2.5 text-start'
    if (addon.slug !== 'email' || !openCoworker) return <span className={className}>{content}</span>
    return (
        <button type="button" onClick={() => openCoworker(coworker.id)} className={cn(className, 'rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring')}>
            {content}
        </button>
    )
}

const MATRIX_WIDE = '@md/wake:grid-cols-[minmax(4.5rem,1fr)_repeat(var(--events),minmax(2.75rem,5.5rem))]'
const MATRIX_ROW = 'grid gap-2 px-4'

// On a phone, more than two events leave no room beside them: the name takes a line of its own.
function matrixLayout(events: number) {
    if (events > 2) return { row: cn(MATRIX_ROW, 'grid-cols-[repeat(var(--events),minmax(0,1fr))]', MATRIX_WIDE), corner: 'hidden @md/wake:block', name: 'col-span-full @md/wake:col-span-1' }
    return { row: cn(MATRIX_ROW, 'grid-cols-[minmax(0,1fr)_repeat(var(--events),5.5rem)]', MATRIX_WIDE), corner: '', name: '' }
}

// Every coworker against every event, read and set at once.
export function WakeMatrix({ addon, onChange }: AddonBlockProps) {
    const { t } = useAddonText()
    const accountOf = useAccountOfRow(addon)
    const lockOf = useWakeLock()
    const events = ADDON_EVENTS[addon.slug]
    const layout = matrixLayout(events.length)
    return (
        <PanelSection label={t('wake.title')} aside={<CoworkerPicker addon={addon} onChange={onChange} />}>
            {addon.coworkers.length > 0 && (
                <div role="table" aria-label={t('wake.title')} className={cn('@container/wake overflow-hidden', PANEL_CARD)} style={{ '--events': events.length } as CSSProperties}>
                    <div role="row" className={cn(layout.row, 'items-end pt-3 pb-2')}>
                        <span role="columnheader" className={layout.corner} />
                        {events.map(event => (
                            <span key={event.key} role="columnheader" className="flex flex-col items-center gap-1.5 text-center text-[11px] leading-tight text-balance break-words text-muted-foreground">
                                <Icon icon={event.icon} size="xs" />
                                {t(`wake.events.${event.key}`)}
                            </span>
                        ))}
                    </div>
                    {addon.coworkers.map(coworker => {
                        const reason = lockOf(addon, coworker)
                        const detail = accountOf(coworker.accountId) ?? (coworker.unreached ? t('wake.unreached') : coworker.detail)
                        return (
                            <div key={rowKey(coworker)} role="row" className={cn(layout.row, 'items-center py-2.5', PANEL_ROW_SEPARATOR)}>
                                <span role="rowheader" className={cn('flex min-w-0', layout.name)}>
                                    <CoworkerCell addon={addon} coworker={coworker} detail={detail} />
                                </span>
                                {events.map(event => (
                                    <span key={event.key} role="cell" className="flex justify-center">
                                        <TooltipDisabledReason reason={reason}>
                                            <Checkbox disabled={!!reason} checked={coworker.events.includes(event.key)} onCheckedChange={on => onChange(withEvent(addon, coworker, event.key, on === true))} aria-label={t('wake.label', { event: t(`wake.events.${event.key}`), name: coworker.name })} />
                                        </TooltipDisabledReason>
                                    </span>
                                ))}
                            </div>
                        )
                    })}
                </div>
            )}
        </PanelSection>
    )
}

// The same events, for the one coworker whose settings are open: a list per account it acts with.
export function WakeOfOne({ addon, onChange }: AddonBlockProps) {
    const { t } = useAddonText()
    const accountOf = useAccountOfRow(addon)
    const lockOf = useWakeLock()
    const events = ADDON_EVENTS[addon.slug]
    if (events.length === 0) return null
    return addon.coworkers.map(coworker => (
        <PanelSection key={rowKey(coworker)} label={t('wake.title')} description={accountOf(coworker.accountId) ?? (coworker.unreached ? t('wake.unreached') : undefined)}>
            <PanelList>
                {events.map(event => (
                    <PanelToggle key={event.key} icon={event.icon} title={t(`wake.events.${event.key}`)} checked={coworker.events.includes(event.key)} onCheckedChange={on => onChange(withEvent(addon, coworker, event.key, on))} disabledReason={lockOf(addon, coworker)} />
                ))}
            </PanelList>
        </PanelSection>
    ))
}
