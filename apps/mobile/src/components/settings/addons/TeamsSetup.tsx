import { ADDON_EVENTS, FOREMAN_AGENT_ID, type AddonSummary } from '@rerun/contracts'
import * as WebBrowser from 'expo-web-browser'
import { Fragment, useEffect, useState } from 'react'
import { Alert, AppState, Platform, Share, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { addCoworkerToTeams, disconnectPaidAppAccount, disconnectTeams, readTeamsSetup, type TeamsSetup as Setup } from '@/api/paid-apps'
import { useCan } from '@/auth/AuthProvider'
import { useCaller } from '@/auth/useCaller'
import { AppText } from '@/components/ui/AppText'
import { Card, CardFooter, SectionTitle, Separator, SettingsRow, SwitchRow } from '@/components/ui/GroupedList'
import { PillButton } from '@/components/ui/PillButton'
import { Skeleton } from '@/components/ui/Skeleton'
import { Switch } from '@/components/ui/Switch'
import { useHub } from '@/data/hub-store'
import { radius, spacing } from '@/theme/tokens'

import type { AddOnMember } from './add-ons'
import { AddOnCoworkerRow } from './AddOnCoworkerRow'
import { setWake, type AddOnChange } from './useAddOns'

const FOLLOW_EVERY_MS = 4_000

// Microsoft answers in the browser, or on the admin's own device: the page asks the hub until it did.
type Following = 'signIn' | 'admin' | null

type MicrosoftProps = {
    setup: Setup
    following: Following
    onFollow: (following: Following) => void
    reload: () => Promise<unknown>
    disconnecting: boolean
    // Null while a coworker is on its way in or out.
    onDisconnect: (() => void) | null
}

function Microsoft({ setup, following, onFollow, reload, disconnecting, onDisconnect }: MicrosoftProps) {
    const t = useTranslations('mobileSettings.addOns.teams')
    const disconnect = setup.organization && (
        <>
            <Separator />
            <SettingsRow testID="teams-disconnect" icon="log-out" label={t('disconnect')} tone="destructive" loading={disconnecting} disabled={disconnecting || !onDisconnect} onPress={() => onDisconnect?.()} />
        </>
    )
    if (setup.status === 'connected')
        return (
            <Card>
                <SettingsRow testID="teams-organization" icon="connect" label={setup.organization ?? t('account')} value={t('connected')} />
                {disconnect}
            </Card>
        )

    const signIn = async () => {
        onFollow('signIn')
        await WebBrowser.openBrowserAsync(setup.signInUrl)
        await reload()
    }
    // iOS may never say how a share ended (React Native drops an activity it was not told is complete): the link
    // counts as sent until the sheet is said to be dismissed.
    const sendLink = async () => {
        onFollow('admin')
        try {
            const shared = await Share.share(Platform.OS === 'ios' ? { url: setup.adminLink } : { message: setup.adminLink })
            if (shared.action === Share.dismissedAction) onFollow(following)
        } catch (err) {
            onFollow(following)
            throw err
        }
    }
    const failed = (err: unknown) => Alert.alert(t('loadFailed'), err instanceof Error ? err.message : undefined)
    return (
        <>
            <Card>
                <SettingsRow testID="teams-sign-in" icon="connect" label={setup.status === 'expired' ? t('signInAgain') : t('signIn')} accessory="external" onPress={() => void signIn().catch(failed)} />
                <Separator />
                <SettingsRow testID="teams-admin-link" icon="share" label={t('adminLink')} onPress={() => void sendLink().catch(failed)} />
                {disconnect}
            </Card>
            <CardFooter>{following === 'admin' ? t('waitingAdmin') : setup.status === 'expired' ? t('expired') : t('once')}</CardFooter>
        </>
    )
}

// Teams on the phone: the organization's sign-in, then one switch a coworker and what wakes it.
export function TeamsSetup({ addOn, change, reload }: { addOn: AddonSummary; change: AddOnChange; reload: () => Promise<unknown> }) {
    const t = useTranslations('mobileSettings.addOns')
    const tTeams = useTranslations('mobileSettings.addOns.teams')
    const tCommon = useTranslations('mobileCommon')
    const tAccess = useTranslations('mobileCoworker.access')
    const caller = useCaller()
    const mayConnect = useCan('apps.paid')
    const setup = useHub(caller && mayConnect ? `teams-setup:${caller.workspaceId}` : null, () => readTeamsSetup(caller!))
    const [asked, setAsked] = useState<Following>(null)
    const [moving, setMoving] = useState<Record<string, 'adding' | 'leaving'>>({})
    const [disconnecting, setDisconnecting] = useState(false)

    // The Chief of Staff keeps one conversation per person, which a thread is not.
    const coworkers = addOn.team.filter(member => member.id !== FOREMAN_AGENT_ID)
    const connected = setup.value?.status === 'connected'
    const following = connected ? null : asked
    const { reload: reloadSetup } = setup
    useEffect(() => {
        if (!following) return
        const timer = setInterval(() => AppState.currentState === 'active' && void reloadSetup(), FOLLOW_EVERY_MS)
        return () => clearInterval(timer)
    }, [following, reloadSetup])

    const move = async (member: AddOnMember, way: 'adding' | 'leaving', send: () => Promise<void>) => {
        setMoving(held => ({ ...held, [member.id]: way }))
        try {
            await send()
        } catch (err) {
            Alert.alert(tTeams(way === 'adding' ? 'joinFailed' : 'leaveFailed', { name: member.name }), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
            void reloadSetup()
        }
        await reload()
        setMoving(({ [member.id]: _done, ...others }) => others)
    }

    const toggle = (member: AddOnMember, on: boolean) => {
        if (!caller) return
        if (on) return void move(member, 'adding', () => addCoworkerToTeams(caller, member.id))
        const accountId = addOn.coworkers.find(row => row.id === member.id)?.accountId
        if (!accountId) return
        Alert.alert(tTeams('leaveTitle', { name: member.name }), tTeams('leaveBody'), [
            { text: tCommon('actions.cancel'), style: 'cancel' },
            { text: tTeams('leave'), style: 'destructive', onPress: () => void move(member, 'leaving', () => disconnectPaidAppAccount(caller, 'teams', accountId)) },
        ])
    }

    const disconnect = async (name: string) => {
        if (!caller) return
        setDisconnecting(true)
        try {
            await disconnectTeams(caller)
        } catch (err) {
            Alert.alert(tTeams('disconnectFailed', { name }), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
        }
        await Promise.all([reloadSetup(), reload()])
        setDisconnecting(false)
    }

    const askDisconnect = () => {
        const name = setup.value?.organization ?? tTeams('account')
        Alert.alert(tTeams('disconnectTitle', { name }), addOn.coworkers.length > 0 ? tTeams('disconnectBody', { count: addOn.coworkers.length }) : undefined, [
            { text: tCommon('actions.cancel'), style: 'cancel' },
            { text: tTeams('disconnect'), style: 'destructive', onPress: () => void disconnect(name) },
        ])
    }

    if (mayConnect && !setup.value)
        return setup.failed ? (
            <View style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xl }}>
                <AppText variant="body" tone="muted">
                    {tTeams('loadFailed')}
                </AppText>
                <PillButton label={tTeams('retry')} variant="secondary" onPress={() => void reloadSetup()} />
            </View>
        ) : (
            <View style={{ gap: spacing.lg }}>
                <Skeleton style={{ height: 104, borderRadius: radius.xl }} />
                <Skeleton style={{ height: 180, borderRadius: radius.xl }} />
            </View>
        )

    return (
        <>
            {setup.value && <Microsoft setup={setup.value} following={following} onFollow={setAsked} reload={reloadSetup} disconnecting={disconnecting} onDisconnect={Object.keys(moving).length > 0 ? null : askDisconnect} />}
            {coworkers.length > 0 && (
                <View style={{ gap: spacing.md }}>
                    <SectionTitle>{tTeams('coworkers')}</SectionTitle>
                    {coworkers.map(member => {
                        const row = addOn.coworkers.find(coworker => coworker.id === member.id)
                        const account = addOn.accounts.find(item => item.id === row?.accountId)
                        const way = moving[member.id] ?? (account?.status === 'connecting' ? 'adding' : null)
                        const locked = member.locked || !mayConnect
                        return (
                            <Card key={member.id}>
                                <AddOnCoworkerRow coworker={member} detail={way ? tTeams(way) : row ? tTeams('inTeams') : null}>
                                    <Switch testID={`teams-${member.id}`} value={way ? way === 'adding' : !!row} onValueChange={on => toggle(member, on)} disabled={locked || disconnecting || !!way || (!row && !connected)} accessibilityLabel={member.name} />
                                </AddOnCoworkerRow>
                                {row && !way
                                    ? ADDON_EVENTS.teams.map(event => (
                                          <Fragment key={event}>
                                              <Separator />
                                              <SwitchRow testID={`wake-${member.id}-${event}`} label={t(`events.${event}`)} value={row.events.includes(event)} onValueChange={on => setWake(change, addOn, row, event, on)} disabled={row.locked} />
                                          </Fragment>
                                      ))
                                    : null}
                            </Card>
                        )
                    })}
                </View>
            )}
            {!mayConnect || coworkers.some(member => member.locked) ? <CardFooter>{tAccess('role')}</CardFooter> : null}
        </>
    )
}
