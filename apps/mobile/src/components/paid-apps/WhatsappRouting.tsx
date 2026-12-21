import type { WhatsappUnlistedRoute } from '@rerun/contracts'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import type { Caller } from '@/api/client'
import { addWhatsappSender, readWhatsappRouting, removeWhatsappSender, setWhatsappSenderAgent, setWhatsappUnlisted, type WhatsappRouting as Routing } from '@/api/paid-apps'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Card, CheckRow, Rows, Section, SectionTitle, SettingsRow } from '@/components/ui/GroupedList'
import { Skeleton } from '@/components/ui/Skeleton'
import { showActionSheet } from '@/components/ui/system-dialogs'
import { TextField } from '@/components/ui/TextField'
import { deviceCountry, e164Number, internationalNumber } from '@/lib/phone'
import { FADE_IN, layoutTransition } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

const messageOf = (err: unknown) => (err instanceof Error ? err.message : '')

const sameUnlisted = (a: WhatsappUnlistedRoute, b: Routing['unlisted']) => a.kind === b.kind && (a.kind !== 'agent' || (b.kind === 'agent' && a.agentId === b.agentId))

// Who answers on a WhatsApp number: each sender listed goes to one coworker, and the others to every
// coworker that holds the number, to nobody, or to one of them. Every choice is saved as it is made.
export function WhatsappRouting({ caller, connectionId }: { caller: Caller; connectionId: string }) {
    const t = useTranslations('mobileConnectors.paidApp.routing')
    const tCommon = useTranslations('mobileConnectors.paidApp')
    const [routing, setRouting] = useState<Routing | null>(null)
    const [failure, setFailure] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [name, setName] = useState('')
    const [typed, setTyped] = useState('')
    const [agentId, setAgentId] = useState<string | null>(null)
    const country = deviceCountry()
    const number = e164Number(typed, country)

    useEffect(() => {
        let alive = true
        readWhatsappRouting(caller, connectionId).then(
            read => alive && setRouting(read),
            err => alive && setFailure(messageOf(err))
        )
        return () => {
            alive = false
        }
    }, [caller, connectionId])

    const save = async (change: () => Promise<Routing>) => {
        setBusy(true)
        setFailure(null)
        try {
            setRouting(await change())
            return true
        } catch (err) {
            setFailure(messageOf(err))
            return false
        } finally {
            setBusy(false)
        }
    }

    if (!routing) {
        return failure !== null ? (
            <AppText variant="footnote" tone="destructive">
                {failure}
            </AppText>
        ) : (
            <Card>
                <View style={{ padding: spacing.lg, gap: spacing.md }}>
                    <Skeleton style={{ width: '60%', height: 14 }} />
                    <Skeleton style={{ width: '40%', height: 14 }} />
                </View>
            </Card>
        )
    }

    const coworkerName = (id: string) => routing.coworkers.find(coworker => coworker.id === id)?.name ?? ''
    const pickCoworker = (onPick: (id: string) => void, extra: string[] = []) =>
        showActionSheet({ title: t('pick'), options: [...routing.coworkers.map(coworker => coworker.name), ...extra, tCommon('cancel')], cancelButtonIndex: routing.coworkers.length + extra.length, destructiveButtonIndex: extra.length ? routing.coworkers.length : undefined }, index => {
            if (index < routing.coworkers.length) onPick(routing.coworkers[index].id)
            else if (index < routing.coworkers.length + extra.length) onPick('')
        })

    const unlistedChoices: { route: WhatsappUnlistedRoute; label: string }[] = [
        { route: { kind: 'everyone' }, label: t('everyone') },
        { route: { kind: 'nobody' }, label: t('nobody') },
        ...routing.coworkers.map(coworker => ({ route: { kind: 'agent' as const, agentId: coworker.id }, label: coworker.name })),
    ]

    const addSender = async () => {
        if (!number || !agentId) return
        if (await save(() => addWhatsappSender(caller, connectionId, { number, name: name.trim() || null, agentId }))) {
            setName('')
            setTyped('')
            setAgentId(null)
        }
    }

    return (
        <Animated.View entering={FADE_IN} style={{ gap: spacing.xl }}>
            {routing.senders.length > 0 && (
                <Section title={t('senders')}>
                        <Rows>
                            {routing.senders.map(sender => (
                                <Animated.View key={sender.id} layout={layoutTransition}>
                                    <SettingsRow
                                        label={sender.name || internationalNumber(sender.number, country)}
                                        value={coworkerName(sender.agentId)}
                                        accessory="chevron"
                                        disabled={busy}
                                        onPress={() => pickCoworker(id => void save(() => (id ? setWhatsappSenderAgent(caller, connectionId, sender.id, id) : removeWhatsappSender(caller, connectionId, sender.id))), [t('remove')])}
                                    />
                                </Animated.View>
                            ))}
                        </Rows>
                </Section>
            )}
            <View style={{ gap: spacing.sm }}>
                <SectionTitle>{t('add')}</SectionTitle>
                <View style={{ gap: spacing.md }}>
                    <TextField id="sender-name" label={t('name')} value={name} onChangeText={setName} maxLength={80} disabled={busy} />
                    <TextField id="sender-number" label={t('number')} value={typed} onChangeText={setTyped} verbatim disabled={busy} />
                    <Card>
                        <SettingsRow label={t('coworker')} value={agentId ? coworkerName(agentId) : t('pick')} accessory="chevron" disabled={busy} onPress={() => pickCoworker(setAgentId)} />
                    </Card>
                    <Button label={t('save')} onPress={() => void addSender()} loading={busy} disabled={!number || !agentId || busy} />
                </View>
            </View>
            <Section title={t('unlisted')}>
                    <Rows>
                        {unlistedChoices.map(choice => (
                            <CheckRow key={choice.route.kind === 'agent' ? choice.route.agentId : choice.route.kind} label={choice.label} checked={sameUnlisted(choice.route, routing.unlisted)} disabled={busy} onPress={() => void save(() => setWhatsappUnlisted(caller, connectionId, choice.route))} />
                        ))}
                    </Rows>
            </Section>
            {failure ? (
                <AppText variant="footnote" tone="destructive" accessibilityLiveRegion="polite">
                    {failure}
                </AppText>
            ) : null}
        </Animated.View>
    )
}
