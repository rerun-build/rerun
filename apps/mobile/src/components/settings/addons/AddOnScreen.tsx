import { ADDON_EVENTS, agentKindOfEngineId, coworkersUsing, type AddonEventKey, type AddonSlug, type AddonSummary } from '@rerun/contracts'
import { router } from 'expo-router'
import { Fragment, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { setAddOnCoworker, setAddOnEvents } from '@/api/addons'
import { useCoworkerDomain } from '@/components/settings/email/useCoworkerDomain'
import { SettingsSheet } from '@/components/settings/SettingsSheet'
import { AppText } from '@/components/ui/AppText'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { Card, CardFooter, GROUPED_ROW_HEIGHT, Rows, Section, SectionTitle, Separator, SettingsRow, SwitchRow } from '@/components/ui/GroupedList'
import { Skeleton } from '@/components/ui/Skeleton'
import { Switch } from '@/components/ui/Switch'
import { webHost } from '@/config/environment'
import { radius, spacing } from '@/theme/tokens'

import { rowKeyOf, signedOutCount, withEvent, withMember, type AddOnCoworker } from './add-ons'
import { CatalogAddOns } from './CatalogAddOns'
import { openAddOnAccount, useAddOns } from './useAddOns'

const FACE = 32
const FACE_INSET = spacing.lg + FACE + spacing.md

type Change = ReturnType<typeof useAddOns>['change']
type BlockProps = { addOn: AddonSummary; change: Change }

function CoworkerRow({ coworker, detail, onOpen, children }: { coworker: AddOnCoworker; detail: string | null; onOpen?: () => void; children?: ReactNode }) {
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: GROUPED_ROW_HEIGHT + 4, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            <Pressable onPress={onOpen} disabled={!onOpen} accessibilityRole={onOpen ? 'button' : undefined} accessibilityLabel={onOpen ? coworker.name : undefined} style={({ pressed }) => ({ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md, opacity: pressed ? 0.6 : 1 })}>
                <CoworkerFace coworker={{ id: coworker.id, kind: agentKindOfEngineId(coworker.id), status: 'idle' }} size={FACE} animated={false} />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <AppText variant="body" numberOfLines={1}>
                        {coworker.name}
                    </AppText>
                    {detail ? (
                        <AppText variant="footnote" tone="muted" numberOfLines={1} ellipsizeMode="middle">
                            {detail}
                        </AppText>
                    ) : null}
                </View>
            </Pressable>
            {children}
        </View>
    )
}

// Where the add-on runs: its accounts, or the domain the addresses are on.
function Connection({ addOn }: { addOn: AddonSummary }) {
    const t = useTranslations('mobileSettings.addOns')
    const domain = useCoworkerDomain()
    if (addOn.slug === 'meetings') return null
    if (addOn.slug === 'email') {
        if (!domain) return null
        const shown = domain.domain?.status === 'verified' ? domain.domain.domain : domain.sharedDomain
        return (
            <Card>
                <SettingsRow testID="add-on-domain" icon="globe" label={t('domain')} value={shown} accessory="chevron" onPress={() => router.push('/settings/email')} />
            </Card>
        )
    }
    const signedOut = signedOutCount(addOn)
    return (
        <Card>
            <SettingsRow testID="add-on-accounts" icon="connect" label={t('connection')} value={signedOut > 0 ? t('signedOut', { count: signedOut }) : t('accounts', { count: addOn.accounts.length })} accessory="chevron" onPress={() => openAddOnAccount(addOn)} />
        </Card>
    )
}

// Who uses the account, ticked in the system menu, on the add-ons that lend one.
function Coworkers({ addOn, change }: BlockProps) {
    const t = useTranslations('mobileSettings.addOns')
    if (addOn.accounts.length === 0) return null
    const named = addOn.accounts.length > 1
    const choices = addOn.accounts.flatMap(account => addOn.team.filter(member => !member.locked).map(member => ({ account, member, value: rowKeyOf({ id: member.id, accountId: account.id }) })))
    if (choices.length === 0) return null
    const using = addOn.coworkers.map(rowKeyOf)
    const toggle = (value: string) => {
        const choice = choices.find(item => item.value === value)
        if (!choice) return
        const on = !using.includes(value)
        change(withMember(addOn, choice.member, choice.account.id, on), caller => setAddOnCoworker(caller, addOn.slug, choice.member.id, { accountId: choice.account.id, on }))
    }
    return (
        <Card>
            <SettingsRow
                testID="add-on-coworkers"
                icon="users"
                label={t('usedBy')}
                value={t('coworkers', { count: coworkersUsing(addOn) })}
                menu={{ options: choices.map(({ account, member, value }) => ({ value, label: named && account.name ? `${member.name} · ${account.name}` : member.name })), selected: using, onPick: toggle }}
            />
        </Card>
    )
}

// What wakes each coworker: one switch beside its name for an add-on that has a single event, one card a
// coworker for the others.
function Wakes({ addOn, change }: BlockProps) {
    const t = useTranslations('mobileSettings.addOns')
    const tAccess = useTranslations('mobileCoworker.access')
    const events = ADDON_EVENTS[addOn.slug]
    if (events.length === 0 || addOn.coworkers.length === 0) return null

    const mailOff = addOn.receivesMail === false
    const accountOf = (coworker: AddOnCoworker) => (addOn.accounts.length > 1 ? (addOn.accounts.find(account => account.id === coworker.accountId)?.name ?? null) : null)
    const detailOf = (coworker: AddOnCoworker) => (coworker.unreached ? t('unreached') : (coworker.detail ?? accountOf(coworker)))
    const lockedRow = (coworker: AddOnCoworker) => coworker.locked || mailOff
    const isOn = (coworker: AddOnCoworker, event: AddonEventKey) => !mailOff && coworker.events.includes(event)
    const set = (coworker: AddOnCoworker, event: AddonEventKey, on: boolean) => {
        const next = withEvent(addOn, coworker, event, on)
        const wakes = next.coworkers.find(row => rowKeyOf(row) === rowKeyOf(coworker))?.events ?? []
        change(next, caller => setAddOnEvents(caller, addOn.slug, coworker.id, { accountId: coworker.accountId, events: wakes }))
    }
    const openMail = addOn.slug === 'email' ? (coworker: AddOnCoworker) => () => router.push({ pathname: '/coworker/[id]/email', params: { id: coworker.id } }) : null
    const only = events.length === 1 ? events[0] : null
    const note = mailOff ? t('mailOff') : addOn.coworkers.some(coworker => coworker.locked) ? tAccess('role') : null

    return (
        <View style={{ gap: spacing.md }}>
            <SectionTitle>{only ? t('wakesOn', { event: t(`events.${only}`) }) : t('wakes')}</SectionTitle>
            {only ? (
                <Card>
                    {addOn.coworkers.map((coworker, index) => (
                        <Fragment key={rowKeyOf(coworker)}>
                            {index > 0 && <Separator inset={FACE_INSET} />}
                            <CoworkerRow coworker={coworker} detail={detailOf(coworker)} onOpen={openMail?.(coworker)}>
                                <Switch testID={`wake-${coworker.id}`} value={isOn(coworker, only)} onValueChange={on => set(coworker, only, on)} disabled={lockedRow(coworker)} accessibilityLabel={`${coworker.name}, ${t(`events.${only}`)}`} />
                            </CoworkerRow>
                        </Fragment>
                    ))}
                </Card>
            ) : (
                addOn.coworkers.map(coworker => (
                    <Card key={rowKeyOf(coworker)}>
                        <CoworkerRow coworker={coworker} detail={detailOf(coworker)} />
                        {events.map(event => (
                            <Fragment key={event}>
                                <Separator />
                                <SwitchRow testID={`wake-${coworker.id}-${event}`} label={t(`events.${event}`)} value={isOn(coworker, event)} onValueChange={on => set(coworker, event, on)} disabled={lockedRow(coworker)} />
                            </Fragment>
                        ))}
                    </Card>
                ))
            )}
            {note ? <CardFooter>{note}</CardFooter> : null}
        </View>
    )
}

function Cost({ cost }: Pick<AddonSummary, 'cost'>) {
    const t = useTranslations('mobileSettings.addOns')
    if (!cost) return null
    if (cost.kind !== 'credits')
        return (
            <Card>
                <SettingsRow testID="add-on-cost" icon="credit-card" label={t('cost.title')} value={t(`cost.${cost.kind}`)} />
            </Card>
        )
    return (
        <Section title={t('cost.title')}>
            <Rows>
                {cost.rates.map(rate => (
                    <SettingsRow key={rate.key} testID={`rate-${rate.key}`} label={t(`cost.rates.${rate.key}`)} value={t('cost.credit', { credits: Math.round(rate.credits * 10) / 10 })} />
                ))}
            </Rows>
        </Section>
    )
}

// One add-on: its connection, the coworkers using it, what wakes them, what it costs. Its rules and its
// channels are set on the web.
export function AddOnScreen({ slug }: { slug: AddonSlug }) {
    const t = useTranslations('mobileSettings.addOns')
    const { addOns, unknown, change } = useAddOns()
    const addOn = addOns?.find(item => item.slug === slug)
    const missing = unknown || (!!addOns && !addOn)

    return (
        <SettingsSheet title={t(`name.${slug}`)}>
            {missing ? (
                <CatalogAddOns />
            ) : !addOn || addOn.machine === 'loading' ? (
                <View style={{ gap: spacing.lg }}>
                    <Skeleton style={{ height: 56, borderRadius: radius.xl }} />
                    <Skeleton style={{ height: 180, borderRadius: radius.xl }} />
                </View>
            ) : addOn.machine === 'off' ? (
                <>
                    <AppText variant="body" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                        {t('machineOff')}
                    </AppText>
                    <Cost cost={addOn.cost} />
                </>
            ) : (
                <>
                    <Connection addOn={addOn} />
                    <Coworkers addOn={addOn} change={change} />
                    <Wakes addOn={addOn} change={change} />
                    <Cost cost={addOn.cost} />
                    <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                        {t('moreOnWeb', { host: webHost })}
                    </AppText>
                </>
            )}
        </SettingsSheet>
    )
}
