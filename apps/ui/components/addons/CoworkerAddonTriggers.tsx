'use client'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuIcon, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { MessageSquareIcon, PlusIcon, PuzzleIcon, WebhookIcon } from '@/lib/icons'
import { formatList } from '@rerun/i18n/format'
import { AnimatedSize } from '@rerun/ui/steps'
import { Fragment, useState } from 'react'
import { ADDON_EVENTS, addonsOf, addonsWaking, rowKey, withEvent, type AddonChange, type AddonEvent, type AddonEventKey, type AddonSlug, type AddonView } from './addon'
import { FoldChevron, RowChevron } from './AddonConnection'
import { AddonIcon } from './AddonIcon'
import { useAddonText } from './useAddonText'
import { useWakeLock } from './WakeBlocks'

type NewTriggerProps = { onWebhook: () => void; onAddon?: () => void; onMessage?: () => void }

function NewTriggerItems({ onWebhook, onAddon, onMessage }: NewTriggerProps) {
    const { t } = useAddonText()
    return (
        <>
            <DropdownMenuItem onSelect={onWebhook}>
                <DropdownMenuIcon pose="tilt">
                    <WebhookIcon />
                </DropdownMenuIcon>
                {t('triggers.newWebhook')}
            </DropdownMenuItem>
            {onAddon && (
                <DropdownMenuItem onSelect={onAddon}>
                    <DropdownMenuIcon pose="turn">
                        <PuzzleIcon />
                    </DropdownMenuIcon>
                    {t('triggers.newAddon')}
                </DropdownMenuItem>
            )}
            {onMessage && (
                <DropdownMenuItem onSelect={onMessage}>
                    <DropdownMenuIcon pose="tilt">
                        <MessageSquareIcon />
                    </DropdownMenuIcon>
                    {t('triggers.newMessage')}
                </DropdownMenuItem>
            )}
        </>
    )
}

// With a webhook as the only choice, the button makes one right away.
export function NewTriggerMenu({ onWebhook, onAddon, onMessage, disabledReason }: NewTriggerProps & { disabledReason?: string }) {
    const { t } = useAddonText()
    const direct = !onAddon && !onMessage
    const button = (
        <Button size="sm" variant="outline" disabled={!!disabledReason} onClick={direct ? onWebhook : undefined}>
            <PlusIcon />
            {t('triggers.new')}
        </Button>
    )
    if (disabledReason || direct) return <TooltipDisabledReason reason={disabledReason}>{button}</TooltipDisabledReason>
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <NewTriggerItems onWebhook={onWebhook} onAddon={onAddon} onMessage={onMessage} />
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

// One line: an add-on, or one of its accounts when the coworker holds several.
type Group = { key: string; addon: AddonView; title: string; events: AddonEvent[]; lock: string | undefined; on: (key: AddonEventKey) => boolean; set: (key: AddonEventKey, on: boolean) => void; open: () => void }

function EventToggles({ group }: { group: Group }) {
    const { t } = useAddonText()
    return group.events.map(event => <PanelToggle key={event.key} title={t(`wake.events.${event.key}`)} checked={group.on(event.key)} onCheckedChange={on => group.set(event.key, on)} disabledReason={group.lock} />)
}

function AddonTriggers({ group }: { group: Group }) {
    const { t, locale, name } = useAddonText()
    const [unfolded, setUnfolded] = useState(false)
    const label = (event: AddonEvent) => t(`wake.events.${event.key}`)
    const leading = <AddonIcon slug={group.addon.slug} size="sm" />
    const [only, ...more] = group.events
    if (more.length === 0)
        return (
            <PanelRow
                onClick={group.open}
                leading={leading}
                title={group.title}
                description={label(only)}
                actions={
                    <span className="flex" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                        <Switch checked={group.on(only.key)} disabled={!!group.lock} aria-label={`${group.title}, ${label(only)}`} onCheckedChange={on => group.set(only.key, on)} />
                    </span>
                }
            />
        )
    const awake = group.events.filter(event => group.on(event.key)).map(label)
    return (
        <Fragment>
            <PanelRow
                onClick={() => setUnfolded(value => !value)}
                leading={leading}
                title={group.title}
                description={awake.length > 0 ? formatList(awake, locale) : t('triggers.none')}
                actions={<FoldChevron open={unfolded} />}
            />
            <AnimatedSize>
                {unfolded && (
                    <div className="ps-11">
                        <EventToggles group={group} />
                        <PanelRow onClick={group.open} title={t('triggers.settings', { name: name(group.addon) })} actions={<RowChevron />} />
                    </div>
                )}
            </AnimatedSize>
        </Fragment>
    )
}

// What the coworker's add-ons can wake it with, a line per add-on: a click unfolds its events, and with a
// single event the switch is on the line. Each switch is the add-on's own setting.
export function CoworkerAddonTriggers({ addons, coworkerId, onOpen, onChange }: { addons: AddonView[]; coworkerId: string; onOpen: (slug: AddonSlug) => void; onChange: AddonChange }) {
    const { t, name, accountName } = useAddonText()
    const lockOf = useWakeLock()
    const groups = addonsOf(addonsWaking(addons, coworkerId), coworkerId).flatMap((addon): Group[] => {
        const events = ADDON_EVENTS[addon.slug]
        const rows = addon.coworkers.filter(row => row.id === coworkerId)
        return rows.map(row => {
            const account = rows.length > 1 ? addon.accounts.find(item => item.id === row.accountId) : undefined
            return {
                key: `${addon.slug}:${rowKey(row)}`,
                addon,
                title: account ? accountName(addon, account) : name(addon),
                events,
                lock: lockOf(addon, row),
                on: key => row.events.includes(key),
                set: (key, on) => onChange(withEvent(addon, row, key, on)),
                open: () => onOpen(addon.slug),
            }
        })
    })
    return (
        <PanelSection label={t('triggers.addons')}>
            <PanelList>
                {groups.map(group => (
                    <AddonTriggers key={group.key} group={group} />
                ))}
            </PanelList>
        </PanelSection>
    )
}

/** Every add-on whose events may wake the coworker, to open the one to set. */
export function AddonEventPicker({ addons, coworkerId, onOpen }: { addons: AddonView[]; coworkerId: string; onOpen: (slug: AddonSlug) => void }) {
    const { t, locale, name } = useAddonText()
    return (
        <PanelList>
            {addonsWaking(addons, coworkerId).map(addon => (
                <PanelRow
                    key={addon.slug}
                    onClick={() => onOpen(addon.slug)}
                    leading={<AddonIcon slug={addon.slug} size="sm" />}
                    title={name(addon)}
                    description={formatList(ADDON_EVENTS[addon.slug].map(event => t(`wake.events.${event.key}`)), locale)}
                    actions={<RowChevron />}
                />
            ))}
        </PanelList>
    )
}
