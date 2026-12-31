import { appNeedsSlot, FOREMAN_AGENT_ID, TRIAL_DAYS, type BoardAgent, type PaidAppConnection, type PaidAppLinkCode } from '@rerun/contracts'
import { formatDate } from '@rerun/i18n/format'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, ScrollView, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocale, useTranslations } from 'use-intl'

import {
    addCoworkerToSlack,
    addTelegramBot,
    cancelPaidAppSignIn,
    checkPaidAppSignIn,
    connectSlackWorkspace,
    disconnectPaidAppAccount,
    lendPaidAppAccount,
    linkWhatsapp,
    paidAppRefusalOf,
    resendPaidAppCode,
    signInToLinkedin,
    takeBackPaidAppAccount,
    type PaidAppConnectOutcome,
    type PaidAppSlug,
    type PaidAppView,
} from '@/api/paid-apps'
import { ApiError } from '@/api/client'
import { useCan } from '@/auth/AuthProvider'
import { ConnectorLogo } from '@/components/connectors/ConnectorLogo'
import { useDoorCoworker } from '@/components/connectors/door-actions'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { CheckRow, Rows, Section, SettingsRow } from '@/components/ui/GroupedList'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { Skeleton } from '@/components/ui/Skeleton'
import { showActionSheet } from '@/components/ui/system-dialogs'
import { webHost } from '@/config/environment'
import { useWorkspaceAgents } from '@/data/useWorkspaceAgents'
import * as Haptics from '@/lib/haptics'
import { useStableCallback } from '@/lib/use-stable-callback'
import { useStoreBilling } from '@/store/useStoreBilling'
import { FADE_IN, layoutTransition } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

import { coworkerConnectionOf, holds, isCoworkerApp, lendableAccounts, nextStep, slotOffer, slotPurchase, telegramBotLink, waitsOnThePhone } from './paid-app-model'
import { ApprovalStep, PaidAppCodeStep, LinkedinForm, PairingStep, WhatsappForm } from './PaidAppSignIn'
import { SlackAllowStep, SlackTokenStep } from './SlackSteps'
import { TelegramOpenButton, TelegramTokenStep } from './TelegramSteps'
import { usePaidApp, usePolling } from './usePaidApp'
import { WhatsappRouting } from './WhatsappRouting'

type Step =
    | { kind: 'accounts' }
    | { kind: 'signIn'; reconnect: string | null }
    | { kind: 'checkpoint'; connectionId: string; checkpointType: string; sentTo: string | null; link: PaidAppLinkCode | null; expired: boolean }
    | { kind: 'token' }
    | { kind: 'allow'; connectionId: string; authorizeUrl: string }
    | { kind: 'botToken'; agent: { id: string; name: string } }
    | { kind: 'done'; label: string | null; connectionId: string }
    | { kind: 'routing'; connectionId: string }

const ACCOUNTS: Step = { kind: 'accounts' }
const APPROVAL_POLL = { everyMs: 5_000, forMs: 15 * 60_000 }
const LINK_POLL_MS = 3_000
const DEFAULT_CODE_LIFETIME_S = 180
const SLACK_POLL = { everyMs: 3_000, forMs: 60 * 60_000 }

const messageOf = (err: unknown) => (err instanceof Error ? err.message : '')

// A refusal after which the hub has removed the account being signed in.
const endsSignIn = (err: unknown) => (err instanceof ApiError && err.status === 404) || ['refused', 'duplicate', 'needs_slot'].includes(paidAppRefusalOf(err) ?? '')

type PaidAppScreenProps = {
    app: PaidAppSlug
    // From a coworker: the account it acts with is chosen here. From the Vault: the workspace's accounts.
    agentId: string | null
    icon: string | null
    onClose: () => void
}

// A paid app on the phone, as its web dialog: the workspace's accounts, a new one signed in (LinkedIn
// with its credentials, WhatsApp with a pairing code, a coworker allowed into the customer's Slack, a
// coworker given the Telegram bot made in @BotFather),
// who answers on a WhatsApp number, and the account a coworker acts with. A slot to buy goes to the
// store's sheet, which opens on the level above the one the workspace holds.
export function PaidAppScreen({ app, agentId, icon, onClose }: PaidAppScreenProps) {
    const t = useTranslations('mobileConnectors.paidApp')
    const insets = useSafeAreaInsets()
    const coworker = useDoorCoworker(agentId)
    const agents = useWorkspaceAgents()
    const { caller, view, failure: loadFailure, reading, reload } = usePaidApp(app)
    const [step, setStep] = useState<Step>(ACCOUNTS)
    const [busy, setBusy] = useState<string | null>(null)
    const [failure, setFailure] = useState<string | null>(null)

    const attempt = async (key: string, action: () => Promise<unknown>) => {
        setBusy(key)
        setFailure(null)
        try {
            await action()
        } catch (err) {
            setFailure(messageOf(err))
            const reason = paidAppRefusalOf(err)
            if (reason === 'needs_slot' || reason === 'not_entitled' || reason === 'paused') {
                setStep(ACCOUNTS)
                void reload()
            }
        } finally {
            setBusy(null)
        }
    }

    // A new account is the coworker's at once when it was signed in from the coworker's door.
    const finish = async (outcome: Extract<PaidAppConnectOutcome, { status: 'connected' }>) => {
        if (caller && agentId) {
            try {
                await lendPaidAppAccount(caller, app, agentId, outcome.connectionId)
            } catch (err) {
                // Connected all the same: the accounts say which one the coworker does not hold yet.
                setFailure(messageOf(err))
                setStep(ACCOUNTS)
                void reload()
                return
            }
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        setStep({ kind: 'done', label: outcome.label, connectionId: outcome.connectionId })
        void reload()
    }

    const settle = async (outcome: PaidAppConnectOutcome) => {
        if (outcome.status === 'connected') return finish(outcome)
        setStep(current => ({ kind: 'checkpoint', connectionId: outcome.connectionId, checkpointType: outcome.checkpointType, sentTo: outcome.sentTo, link: outcome.link ?? (current.kind === 'checkpoint' ? current.link : null), expired: false }))
    }

    const checkpoint = step.kind === 'checkpoint' ? step : null
    const polled = checkpoint !== null && !checkpoint.expired && waitsOnThePhone(app, checkpoint.checkpointType)
    const linkLifetime = (checkpoint?.link?.expiresInSeconds ?? DEFAULT_CODE_LIFETIME_S) * 1000
    usePolling(
        polled,
        async () => {
            if (!caller || !checkpoint) return false
            let outcome: PaidAppConnectOutcome
            try {
                outcome = await checkPaidAppSignIn(caller, app, checkpoint.connectionId)
            } catch (err) {
                // The hub dropped the sign-in (refused, a number already connected, no slot left): it
                // will never connect, so the poll stops and says why. Anything else is asked again.
                if (!endsSignIn(err)) throw err
                setFailure(messageOf(err))
                setStep(ACCOUNTS)
                void reload()
                return false
            }
            if (outcome.status === 'connected') {
                await finish(outcome)
                return false
            }
            // A renewed QR alone (the phone shows no QR) leaves the code being typed in place.
            if (outcome.link?.pairingCode) setStep(current => (current.kind === 'checkpoint' ? { ...current, link: outcome.link } : current))
            return true
        },
        app === 'whatsapp' ? { everyMs: LINK_POLL_MS, forMs: linkLifetime, onExpired: () => setStep(current => (current.kind === 'checkpoint' ? { ...current, expired: true } : current)) } : APPROVAL_POLL
    )

    const allowing = step.kind === 'allow' ? step : null
    usePolling(
        allowing !== null,
        async () => {
            const read = await reload()
            const row = read?.connections.find(connection => connection.id === allowing?.connectionId)
            if (row?.status !== 'connected' || !allowing) return true
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
            setStep({ kind: 'done', label: row.label, connectionId: row.id })
            return false
        },
        SLACK_POLL
    )

    // Leaving a sign-in half-way drops the account opened for it, the sheet swiped down included.
    const signingIn = useRef<{ caller: NonNullable<typeof caller>; connectionId: string } | null>(null)
    const signingInId = checkpoint?.connectionId ?? null
    useEffect(() => {
        signingIn.current = caller && signingInId ? { caller, connectionId: signingInId } : null
    }, [caller, signingInId])
    const abandon = () => {
        const open = signingIn.current
        signingIn.current = null
        if (open) void cancelPaidAppSignIn(open.caller, app, open.connectionId).catch(() => undefined)
    }
    const abandonOnLeave = useStableCallback(abandon)
    useEffect(() => () => abandonOnLeave(), [abandonOnLeave])

    const back = () => {
        abandon()
        setFailure(null)
        setStep(ACCOUNTS)
        void reload()
    }

    const close = () => {
        abandon()
        onClose()
    }

    const startConnect = (reconnect: string | null = null) => {
        setFailure(null)
        if (app === 'telegram') {
            // A bot whose token was revoked takes a new token for the coworker it answers for.
            const agent = reconnect ? view?.connections.find(connection => connection.id === reconnect)?.agents[0] : agentId ? { id: agentId, name: coworker?.name ?? '' } : null
            if (agent) setStep({ kind: 'botToken', agent })
            return
        }
        if (app !== 'slack') return setStep({ kind: 'signIn', reconnect })
        if (!view?.slack?.tokenReady) return setStep({ kind: 'token' })
        if (agentId) void addToSlack()
    }

    const addToSlack = () =>
        attempt('slack', async () => {
            if (!caller || !agentId) return
            const added = await addCoworkerToSlack(caller, agentId)
            setStep({ kind: 'allow', connectionId: added.connectionId, authorizeUrl: added.authorizeUrl })
            await WebBrowser.openBrowserAsync(added.authorizeUrl)
        })

    const reconnectId = step.kind === 'signIn' ? (step.reconnect ?? undefined) : undefined

    let body: ReactNode
    if (!view) {
        body = loadFailure !== null ? <FailureLine text={loadFailure || t('loadFailed')} onRetry={() => void reload()} /> : <AccountsSkeleton />
    } else if (step.kind === 'accounts') {
        body = (
            <Accounts
                view={view}
                agentId={agentId}
                coworkerName={coworker?.name ?? ''}
                coworkers={(agents ?? []).filter(agent => agent.id !== FOREMAN_AGENT_ID && !agent.disabledAt)}
                onPickCoworker={picked => {
                    router.setParams({ agent: picked.id })
                    setStep({ kind: 'botToken', agent: { id: picked.id, name: picked.name } })
                }}
                busy={busy}
                reading={reading}
                readFailure={loadFailure}
                onReload={() => void reload()}
                onConnect={() => startConnect()}
                onSlack={addToSlack}
                onReconnect={connection => startConnect(connection.id)}
                onRouting={connection => setStep({ kind: 'routing', connectionId: connection.id })}
                onToggle={(connection, on) =>
                    void attempt(connection.id, async () => {
                        if (!caller || !agentId) return
                        await (on ? lendPaidAppAccount(caller, app, agentId, connection.id) : takeBackPaidAppAccount(caller, app, agentId, connection.id))
                        await reload()
                    })
                }
                onDisconnect={connection =>
                    void attempt(connection.id, async () => {
                        if (!caller) return
                        await disconnectPaidAppAccount(caller, app, connection.id)
                        await reload()
                    })
                }
            />
        )
    } else if (step.kind === 'signIn') {
        body =
            app === 'linkedin' ? (
                <LinkedinForm busy={busy === 'connect'} onSubmit={credentials => void attempt('connect', async () => caller && settle(await signInToLinkedin(caller, { ...credentials, ...(reconnectId ? { connectionId: reconnectId } : {}) })))} />
            ) : (
                <WhatsappForm busy={busy === 'connect'} onSubmit={phoneNumber => void attempt('connect', async () => caller && settle(await linkWhatsapp(caller, phoneNumber, reconnectId)))} />
            )
    } else if (step.kind === 'checkpoint') {
        const newCode = () =>
            void attempt('code', async () => {
                if (!caller) return
                const link = await resendPaidAppCode(caller, app, step.connectionId)
                setStep({ ...step, link: link ?? step.link, expired: false })
            })
        body =
            app === 'whatsapp' ? (
                <PairingStep link={step.link} expired={step.expired} busy={busy === 'code'} onNewCode={newCode} />
            ) : step.checkpointType === 'app_approval' ? (
                <ApprovalStep busy={busy === 'check'} onCheck={() => void attempt('check', async () => caller && settle(await checkPaidAppSignIn(caller, app, step.connectionId)))} />
            ) : (
                <PaidAppCodeStep sentTo={step.sentTo} busy={busy === 'check' || busy === 'code'} onSubmit={code => void attempt('check', async () => caller && settle(await checkPaidAppSignIn(caller, app, step.connectionId, code)))} onResend={newCode} />
            )
    } else if (step.kind === 'token') {
        body = (
            <SlackTokenStep
                busy={busy === 'token'}
                onSubmit={pasted =>
                    void attempt('token', async () => {
                        if (!caller) return
                        await connectSlackWorkspace(caller, pasted)
                        await reload()
                        if (agentId) await addToSlack()
                        else setStep(ACCOUNTS)
                    })
                }
            />
        )
    } else if (step.kind === 'allow') {
        body = <SlackAllowStep authorizeUrl={step.authorizeUrl} />
    } else if (step.kind === 'botToken') {
        body = (
            <TelegramTokenStep
                coworker={step.agent.name}
                busy={busy === 'botToken'}
                onSubmit={token =>
                    void attempt('botToken', async () => {
                        if (!caller) return
                        const added = await addTelegramBot(caller, step.agent.id, token)
                        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                        setStep({ kind: 'done', label: `@${added.username}`, connectionId: added.connectionId })
                        void reload()
                    })
                }
            />
        )
    } else if (step.kind === 'done') {
        const botLink = app === 'telegram' ? telegramBotLink(step.label) : null
        body = (
            <View style={{ gap: spacing.md }}>
                {botLink && <TelegramOpenButton link={botLink} />}
                {app === 'whatsapp' && view.canConnect && <Button label={t('routing.open')} variant="outline" size="lg" onPress={() => setStep({ kind: 'routing', connectionId: step.connectionId })} />}
                <Button label={t('done')} size="lg" onPress={agentId ? close : () => setStep(ACCOUNTS)} />
            </View>
        )
    } else {
        body = caller ? <WhatsappRouting caller={caller} connectionId={step.connectionId} /> : null
    }

    const title = step.kind === 'routing' ? t('routing.title') : (view?.name ?? '')
    const subtitle = step.kind === 'done' ? (step.label ? t('connected', { label: step.label }) : t('connectedPlain')) : null
    return (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.lg, gap: spacing.xl }}>
            <View style={{ width: '100%', maxWidth: 540, alignSelf: 'center', gap: spacing.xl }}>
                <SheetHeader title="" onBack={step.kind === 'accounts' || step.kind === 'done' ? undefined : back} onClose={close} />
                <View style={{ alignItems: 'center', gap: spacing.sm, marginTop: -spacing.lg }}>
                    <ConnectorLogo app={{ name: view?.name ?? app, icon }} size={64} badge={step.kind === 'done' ? 'success' : undefined} />
                    <AppText accessibilityRole="header" medium style={{ marginTop: spacing.sm, fontSize: 24, lineHeight: 30, letterSpacing: -0.5, textAlign: 'center' }}>
                        {title}
                    </AppText>
                    {subtitle && (
                        <Animated.View entering={FADE_IN}>
                            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                                {subtitle}
                            </AppText>
                        </Animated.View>
                    )}
                </View>
                <Animated.View key={step.kind} entering={FADE_IN} layout={layoutTransition} style={{ gap: spacing.lg }}>
                    {body}
                </Animated.View>
                {failure ? (
                    <Animated.View entering={FADE_IN}>
                        <AppText variant="footnote" tone="destructive" style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">
                            {failure}
                        </AppText>
                    </Animated.View>
                ) : null}
            </View>
        </ScrollView>
    )
}

type AccountsProps = {
    view: PaidAppView
    agentId: string | null
    coworkerName: string
    coworkers: BoardAgent[]
    busy: string | null
    reading: boolean
    readFailure: string | null
    onReload: () => void
    onConnect: () => void
    onPickCoworker: (coworker: BoardAgent) => void
    onSlack: () => void
    onReconnect: (connection: PaidAppConnection) => void
    onRouting: (connection: PaidAppConnection) => void
    onToggle: (connection: PaidAppConnection, on: boolean) => void
    onDisconnect: (connection: PaidAppConnection) => void
}

function Accounts({ view, agentId, coworkerName, coworkers, busy, reading, readFailure, onReload, onConnect, onPickCoworker, onSlack, onReconnect, onRouting, onToggle, onDisconnect }: AccountsProps) {
    const t = useTranslations('mobileConnectors.paidApp')
    const { billing, failed: billingFailed } = useStoreBilling()
    const canBuy = useCan('workspace.billing')
    const locale = useLocale()
    const next = nextStep(view)
    const lendable = agentId ? lendableAccounts(view) : view.connections
    const own = agentId && isCoworkerApp(view.app) ? coworkerConnectionOf(view, agentId) : null
    const statusOf = (connection: PaidAppConnection) => t(`status.${connection.status}`)

    // What an admin does with one account: who answers on a WhatsApp number, a signed-out account signed
    // in again, the account taken out of the workspace.
    const openAccount = (connection: PaidAppConnection) => {
        const choices = [
            ...(view.app === 'whatsapp' && connection.status === 'connected' ? [{ label: t('routing.open'), run: () => onRouting(connection) }] : []),
            ...(view.app !== 'slack' && connection.status === 'needs_reconnect' && (view.app !== 'telegram' || connection.agents.length > 0) ? [{ label: t('reconnect'), run: () => onReconnect(connection) }] : []),
            { label: t('disconnect'), run: () => onDisconnect(connection) },
        ]
        showActionSheet({ title: connection.label ?? view.name, options: [...choices.map(choice => choice.label), t('cancel')], cancelButtonIndex: choices.length, destructiveButtonIndex: choices.length - 1 }, index => choices[index]?.run())
    }

    // Slots set to end are billed again once an account fills one: agreed to first, as on the web.
    const connect = () => {
        const { resumes } = view
        if (!resumes) return onConnect()
        const date = formatDate(resumes.endsAt, locale, { month: 'long', day: 'numeric' })
        Alert.alert(t('keepSlots.title', { count: resumes.slots }), t('keepSlots.body', { count: resumes.slots, date, host: webHost }), [
            { text: t('cancel'), style: 'cancel' },
            { text: t('keepSlots.confirm'), onPress: onConnect },
        ])
    }

    const action = (() => {
        if (own?.status === 'connected') {
            const botLink = view.app === 'telegram' ? telegramBotLink(own.label) : null
            return botLink ? <TelegramOpenButton link={botLink} /> : null
        }
        if (view.app === 'telegram' && own?.status === 'needs_reconnect' && view.canConnect) return <Button label={t('telegram.newToken')} size="lg" onPress={() => onReconnect(own)} disabled={busy !== null} />
        if (next === 'buy' && appNeedsSlot(view.app)) {
            const { app } = view
            const offer = slotOffer(app, billing, { failed: billingFailed, canBuy })
            if (offer === null) return null
            if (offer === 'web') return <Hint text={t('addSlotOnWeb', { host: webHost })} />
            if (offer !== 'store') return <Hint text={t(offer)} />
            // Back from the store, this view predates the purchase: a second one is not sold on it.
            if (readFailure !== null && !reading) return <FailureLine text={readFailure || t('loadFailed')} onRetry={onReload} />
            return <Button label={t('addSlot')} size="lg" symbol="user-plus" loading={reading} disabled={reading} onPress={() => router.push(slotPurchase(app))} />
        }
        if (next === 'buy') return null
        if (next === 'subscribe') return <Button label={t('subscribe')} size="lg" onPress={() => router.push('/paywall')} />
        if (next !== 'connect') return <Hint text={t(next)} />
        if (view.app === 'slack' && agentId && view.slack?.tokenReady) return <Button label={t('slack.add', { coworker: coworkerName })} size="lg" onPress={onSlack} loading={busy === 'slack'} disabled={busy !== null} />
        if (view.app === 'slack' && agentId === null && view.slack?.tokenReady) return null
        // A bot is made for one coworker: from the Vault, one without a bot is picked first.
        if (view.app === 'telegram') {
            if (agentId) return <Button label={t('telegram.add', { coworker: coworkerName })} size="lg" symbol="plus" onPress={onConnect} disabled={busy !== null} />
            const withoutBot = coworkers.filter(candidate => !view.connections.some(connection => connection.agents.some(agent => agent.id === candidate.id)))
            if (withoutBot.length === 0) return null
            const pick = () =>
                showActionSheet({ title: t('telegram.give'), options: [...withoutBot.map(candidate => candidate.name), t('cancel')], cancelButtonIndex: withoutBot.length }, index => {
                    if (index < withoutBot.length) onPickCoworker(withoutBot[index])
                })
            return <Button label={t('telegram.give')} size="lg" symbol="plus" onPress={pick} disabled={busy !== null} />
        }
        return <Button label={view.app === 'slack' ? t('slack.setUp') : t('connect')} size="lg" symbol="plus" onPress={connect} disabled={busy !== null} />
    })()
    const trial = next === 'connect' ? (view.allowance === 'subscriber_trial' ? t('trial', { days: TRIAL_DAYS }) : view.allowance === 'workspace_trial_slot' ? t('inTrial') : null) : null

    return (
        <>
            {own ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
                    {own.status === 'connected' && <GlassStatus size="sm" />}
                    <AppText variant="callout" tone="muted">
                        {own.status !== 'connected' ? statusOf(own) : view.app === 'telegram' ? (own.label ?? t('connectedPlain')) : t('slack.inSlack')}
                    </AppText>
                </View>
            ) : lendable.length > 0 ? (
                <Section title={t('accounts')}>
                    <Rows>
                        {lendable.map(connection => (
                            <Animated.View key={connection.id} layout={layoutTransition}>
                                {agentId ? (
                                    <CheckRow label={connection.label ?? statusOf(connection)} detail={connection.status === 'connected' ? undefined : statusOf(connection)} checked={holds(connection, agentId)} disabled={busy !== null} onPress={() => onToggle(connection, !holds(connection, agentId))} />
                                ) : (
                                    <SettingsRow
                                        label={connection.label ?? statusOf(connection)}
                                        value={connection.agents.map(agent => agent.name).join(', ') || statusOf(connection)}
                                        accessory={view.canConnect ? 'chevron' : undefined}
                                        disabled={busy !== null}
                                        onPress={view.canConnect ? () => openAccount(connection) : undefined}
                                    />
                                )}
                            </Animated.View>
                        ))}
                    </Rows>
                </Section>
            ) : null}
            {action}
            {trial && <Hint text={trial} />}
        </>
    )
}

function Hint({ text }: { text: string }) {
    return (
        <AppText variant="footnote" tone="muted" style={{ textAlign: 'center' }}>
            {text}
        </AppText>
    )
}

function FailureLine({ text, onRetry }: { text: string; onRetry: () => void }) {
    const t = useTranslations('mobileConnectors.paidApp')
    return (
        <View style={{ gap: spacing.md, alignItems: 'center' }}>
            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                {text}
            </AppText>
            <Button label={t('retry')} variant="outline" onPress={onRetry} />
        </View>
    )
}

function AccountsSkeleton() {
    return (
        <View style={{ gap: spacing.md }}>
            <Skeleton style={{ height: 56, borderRadius: 16 }} />
            <Skeleton style={{ height: 52, borderRadius: 26 }} />
        </View>
    )
}
