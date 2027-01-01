'use client'

import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import { Skeleton } from '@/components/ui/skeleton'
import { isAppSlug, isCoworkerAppSlug } from '@/lib/apps/types'
import { CameraIcon, CircleCheckIcon, EyeIcon, MailIcon, UsersIcon } from '@/lib/icons'
import { CoworkerFace } from '@rerun/ui/inbox'
import { AnimatedSize } from '@rerun/ui/steps'
import { useState, type ReactNode } from 'react'
import { useAddonActions, type NumberScreen } from './addon-actions'
import { rowKey, withCoworker, type AddonBlockProps, type AddonCoworker, type AddonNumber, type AddonView } from './addon'
import { FoldChevron, RowChevron, useLockReason } from './AddonConnection'
import { useAddonText } from './useAddonText'

// The channels or the groups one coworker answers in: the row says which, a click unfolds the list.
function PlacesRow({ addon, coworker, onChange }: AddonBlockProps & { coworker: AddonCoworker }) {
    const { t } = useAddonText()
    const lockReason = useLockReason()
    const [open, setOpen] = useState(false)
    const places = (addon.places ?? []).filter(place => place.accountId === coworker.accountId)
    const allowed = coworker.places ?? places.map(place => place.id)
    const names = places.filter(place => allowed.includes(place.id)).map(place => place.name)
    const change = (id: string, on: boolean) => {
        const next = on ? [...allowed, id] : allowed.filter(item => item !== id)
        onChange(withCoworker(addon, coworker, { places: places.every(place => next.includes(place.id)) ? null : next }))
    }
    const folds = places.length > 0
    // Held to some places the list does not name: said "None", it would read as answering nowhere.
    const unnamed = !!coworker.places?.length && names.length === 0
    const described = coworker.places ? (unnamed ? undefined : names.join(', ') || t('rules.noPlace')) : t('rules.everyPlace')
    return (
        <>
            <PanelRow
                leading={<CoworkerFace agentId={coworker.id} size={32} />}
                title={coworker.name}
                description={described}
                onClick={folds ? () => setOpen(value => !value) : undefined}
                actions={folds && <FoldChevron open={open} />}
            />
            <AnimatedSize>
                {open && folds && (
                    <div className="ps-9">
                        {places.map(place => (
                            <PanelToggle key={place.id} title={place.name} checked={allowed.includes(place.id)} onCheckedChange={on => change(place.id, on)} disabledReason={lockReason(coworker.locked)} />
                        ))}
                    </div>
                )}
            </AnimatedSize>
        </>
    )
}

function PlacesRules({ addon, onChange }: AddonBlockProps) {
    const { t } = useAddonText()
    if (!isAppSlug(addon.slug) || !isCoworkerAppSlug(addon.slug) || addon.coworkers.length === 0) return null
    return (
        <PanelSection label={t(addon.slug === 'telegram' ? 'rules.groups' : 'rules.channels')}>
            {addon.places ? (
                <PanelList>
                    {addon.coworkers.map(coworker => (
                        <PlacesRow key={rowKey(coworker)} addon={addon} coworker={coworker} onChange={onChange} />
                    ))}
                </PanelList>
            ) : (
                <Skeleton className="h-15 rounded-xl" />
            )}
        </PanelSection>
    )
}

function MailRules({ addon, onChange }: AddonBlockProps) {
    const { t } = useAddonText()
    const { openCoworker } = useAddonActions()
    const reached = addon.coworkers.filter(coworker => coworker.mail && coworker.events.includes('mail'))
    if (!addon.rules.receivesMail || reached.length === 0) return null
    return (
        <PanelSection label={t('rules.whoCanWrite')}>
            <PanelList>
                {reached.map(coworker => (
                    <PanelRow
                        key={coworker.id}
                        leading={<CoworkerFace agentId={coworker.id} size={32} />}
                        title={coworker.name}
                        onClick={openCoworker && (() => openCoworker(coworker.id))}
                        actions={
                            <>
                                <span className="flex" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                                    <Segmented
                                        variant="compact"
                                        disabled={coworker.locked}
                                        value={coworker.mail ?? 'open'}
                                        onChange={mail => onChange(withCoworker(addon, coworker, { mail }))}
                                        options={[
                                            { value: 'open', label: t('rules.mail.open') },
                                            { value: 'strict', label: t('rules.mail.strict') },
                                        ]}
                                    />
                                </span>
                                {openCoworker && <RowChevron />}
                            </>
                        }
                    />
                ))}
            </PanelList>
        </PanelSection>
    )
}

// What each coworker may do on its own, whoever opens it: who writes to it, where it answers.
export function CoworkerAddonRules(props: AddonBlockProps) {
    return (
        <>
            <MailRules {...props} />
            <PlacesRules {...props} />
        </>
    )
}

// Who a number answers and what is read on it, each opened on its own screen.
function NumberRows({ number }: { number: AddonNumber }) {
    const { t } = useAddonText()
    const { openNumber } = useAddonActions()
    const open = (screen: NumberScreen) => openNumber && (() => openNumber(number.accountId, screen))
    const others = typeof number.others === 'string' ? { others: number.others, name: '' } : { others: 'coworker', name: number.others.name }
    return (
        <>
            <PanelRow icon={UsersIcon} title={t('rules.whoAnswers')} description={t('rules.whoAnswersValue', { senders: number.senders, ...others })} onClick={open('answers')} actions={openNumber && <RowChevron />} />
            <PanelRow icon={EyeIcon} title={t('rules.chats')} description={t('rules.chatsValue', { count: number.limited })} onClick={open('chats')} actions={openNumber && <RowChevron />} />
        </>
    )
}

function rulesOf({ rules }: AddonView, t: ReturnType<typeof useAddonText>['t'], set: (rules: Partial<AddonView['rules']>) => void, reason: string | undefined): ReactNode[] {
    const { askBeforePosting, receivesMail, numbers = [], callsAtOnce } = rules
    return [
        receivesMail !== undefined && <PanelToggle key="mail" icon={MailIcon} title={t('rules.receivesMail')} checked={receivesMail} onCheckedChange={on => set({ receivesMail: on })} disabledReason={reason} />,
        numbers.length === 1 && <NumberRows key="number" number={numbers[0]} />,
        askBeforePosting !== undefined && <PanelToggle key="ask" icon={CircleCheckIcon} title={t('rules.askBeforePosting')} checked={askBeforePosting} onCheckedChange={on => set({ askBeforePosting: on })} disabledReason={reason} />,
        callsAtOnce && <PanelRow key="calls" className="min-h-16" icon={CameraIcon} title={t('rules.callsAtOnce')} actions={<span className="text-xs text-muted-foreground">{t('rules.callsAtOnceValue', callsAtOnce)}</span>} />,
    ].filter(Boolean)
}

export function RulesBlock({ addon, onChange }: AddonBlockProps) {
    const { t, accountName } = useAddonText()
    const reason = useLockReason()(addon.locked?.rules)
    const rows = rulesOf(addon, t, rules => onChange({ ...addon, rules: { ...addon.rules, ...rules } }), reason)
    const { numbers = [] } = addon.rules
    return (
        <>
            {rows.length > 0 && (
                <PanelSection label={t('rules.title')}>
                    <PanelList>{rows}</PanelList>
                </PanelSection>
            )}
            {numbers.length > 1 &&
                numbers.map(number => {
                    const account = addon.accounts.find(item => item.id === number.accountId)
                    return (
                        account && (
                            <PanelSection key={number.accountId} label={accountName(addon, account)}>
                                <PanelList>
                                    <NumberRows number={number} />
                                </PanelList>
                            </PanelSection>
                        )
                    )
                })}
            <CoworkerAddonRules addon={addon} onChange={onChange} />
        </>
    )
}
