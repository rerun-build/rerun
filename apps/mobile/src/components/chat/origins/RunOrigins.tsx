import { agentKindOfEngineId, modelLabel, REASONING_EFFORT_KEY, RERUN_CONNECTION_ID, type CallEnd, type ForkedFrom, type JobEnd, type RouteChoice, type ScheduledRun, type TriggerPayload } from '@rerun/contracts'
import { fullDateTime } from '@rerun/i18n/format'
import * as Clipboard from 'expo-clipboard'
import { useState, type ReactNode } from 'react'
import { Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocale, useTranslations } from 'use-intl'

import type { FileOwner } from '@/api/files'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { GlassButton } from '@/components/ui/GlassButton'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

import { useFileSize } from '../cards/FileCardView'
import { Markdown } from '../Markdown'
import { RoutineRunLabel } from './RoutineRunLines'
import { ThreadDivider } from './ThreadDivider'

const METHOD_TONES: Record<string, string> = { GET: 'cyan', POST: 'green', PUT: 'orange', PATCH: 'orange', DELETE: 'red' }

// The web's `ThreadDividerDialog`, as an iOS sheet: what the divider only names, read in full.
function OriginSheet({ open, onClose, symbol, title, aside, children }: { open: boolean; onClose: () => void; symbol: IconName; title: string; aside?: ReactNode; children: ReactNode }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const tc = useTranslations('mobileCommon.actions')
    return (
        <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={{ flex: 1, backgroundColor: theme.background }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md }}>
                    <Icon name={symbol} size={15} color={theme.mutedForeground} />
                    <AppText variant="headline" numberOfLines={1} style={{ flex: 1 }}>
                        {title}
                    </AppText>
                    <GlassButton symbol="x" label={tc('close')} onPress={onClose} />
                </View>
                {aside ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md }}>{aside}</View> : null}
                <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + spacing.xl }}>{children}</ScrollView>
            </View>
        </Modal>
    )
}

function formatReceivedAt(iso: string, locale: string): string {
    return Number.isNaN(new Date(iso).getTime()) ? iso : fullDateTime(iso, locale)
}

function prettyBody(payload: TriggerPayload): string {
    if (!payload.isJson) return payload.body
    try {
        return JSON.stringify(JSON.parse(payload.body), null, 2)
    } catch {
        return payload.body
    }
}

function PayloadSummary({ payload }: { payload: TriggerPayload }) {
    const t = useTranslations('mobileChat.origins')
    const fileSize = useFileSize()
    return (
        <>
            <Badge size="xs" tone={METHOD_TONES[payload.method] ?? 'neutral'} label={payload.method} />
            {payload.truncated && <Badge size="xs" tone="orange" label={t('truncated')} />}
            <AppText variant="caption" tone="muted" style={{ fontFamily: payload.body ? fonts.mono : fonts.regular, fontVariant: ['tabular-nums'] }}>
                {payload.body ? fileSize(payload.bytes) : t('noPayload')}
            </AppText>
        </>
    )
}

function PayloadDetails({ payload }: { payload: TriggerPayload }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.origins')
    const locale = useLocale()
    const [copied, setCopied] = useState(false)
    const facts = [payload.receivedAt && formatReceivedAt(payload.receivedAt, locale), payload.contentType, payload.query && `?${payload.query}`].filter((fact): fact is string => !!fact)
    return (
        <View style={{ gap: spacing.md }}>
            {facts.length > 0 && (
                <Text selectable style={{ fontFamily: fonts.mono, fontSize: 12, lineHeight: 18, color: theme.mutedForeground }}>
                    {facts.join('   ')}
                </Text>
            )}
            {payload.body ? (
                <View style={{ gap: spacing.xs }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <AppText variant="caption" tone="muted" medium style={{ fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' }}>
                            {t('payload')}
                        </AppText>
                        <Pressable
                            onPress={() => {
                                Clipboard.setStringAsync(payload.body)
                                setCopied(true)
                                setTimeout(() => setCopied(false), 1500)
                            }}
                            accessibilityRole="button"
                            hitSlop={8}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                        >
                            <Icon name={copied ? 'check' : 'copy'} size={11} color={theme.mutedForeground} />
                            <AppText variant="caption" tone="muted">
                                {copied ? t('copied') : t('copy')}
                            </AppText>
                        </Pressable>
                    </View>
                    <ScrollView horizontal style={{ borderRadius: radius.md, backgroundColor: theme.muted }} contentContainerStyle={{ padding: spacing.md }}>
                        <Text selectable style={{ fontFamily: fonts.mono, fontSize: 12, lineHeight: 18, color: theme.foreground }}>
                            {prettyBody(payload)}
                        </Text>
                    </ScrollView>
                </View>
            ) : null}
        </View>
    )
}

// The webhook speaks, not the user: a divider marks where it fired. The web links its prompt and
// what the caller sent separately; a phone line has room for one link, so one sheet holds both.
export function WebhookRunDivider({ payload, owner }: { payload: TriggerPayload; owner: FileOwner | null }) {
    const t = useTranslations('mobileChat.origins')
    const [open, setOpen] = useState(false)
    return (
        <>
            <ThreadDivider
                symbol="webhook"
                pieces={[
                    { kind: 'text', text: t('webhookReceived') },
                    { kind: 'name', text: payload.slug },
                    { kind: 'link', text: payload.prompt ? t('viewDetails') : t('viewPayload'), onPress: () => setOpen(true) },
                ]}
            />
            <OriginSheet open={open} onClose={() => setOpen(false)} symbol="webhook" title={payload.slug} aside={<PayloadSummary payload={payload} />}>
                <View style={{ gap: spacing.xl }}>
                    {payload.prompt ? (
                        <View style={{ gap: spacing.xs }}>
                            <AppText variant="caption" tone="muted" medium style={{ fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' }}>
                                {t('prompt')}
                            </AppText>
                            <Markdown text={payload.prompt} owner={owner} />
                        </View>
                    ) : null}
                    <PayloadDetails payload={payload} />
                </View>
            </OriginSheet>
        </>
    )
}

// How `modelNames` keys a model: one id can run on two connections under two names.
export function routeModelKey(connectionId: string, model: string): string {
    return `${connectionId}\u0000${model}`
}

// Where Smart routing picked the model of the conversation, as on the web: why it did is a tap away.
// The connection's name says which one bills the chat when two serve the same model (a ChatGPT plan
// and an OpenAI key). Rerun's own models already carry the brand.
export function RouteDivider({ choice, connectionNames, modelNames }: { choice: RouteChoice; connectionNames?: ReadonlyMap<string, string>; modelNames?: ReadonlyMap<string, string> }) {
    const t = useTranslations('mobileChat.origins')
    const tSheet = useTranslations('mobileProviders.modelSheet')
    const theme = useTheme()
    const [open, setOpen] = useState(false)
    const connection = choice.connectionId === RERUN_CONNECTION_ID ? undefined : connectionNames?.get(choice.connectionId)
    const label = modelNames?.get(routeModelKey(choice.connectionId, choice.model)) ?? modelLabel(choice.model)
    const model = connection ? t('routeModelOn', { model: label, connection }) : label
    const runsOn = choice.effort ? `${model} · ${tSheet(REASONING_EFFORT_KEY[choice.effort])}` : model
    const route = choice.name ?? t('routeOtherwise')
    return (
        <>
            <ThreadDivider
                symbol="zap"
                pieces={[
                    { kind: 'text', text: t('smartRouting') },
                    { kind: 'name', text: route },
                    { kind: 'text', text: runsOn },
                    { kind: 'link', text: t('routeWhy'), onPress: () => setOpen(true) },
                ]}
            />
            <OriginSheet open={open} onClose={() => setOpen(false)} symbol="zap" title={t('routeWhyTitle', { route })}>
                <View style={{ gap: spacing.sm }}>
                    <AppText variant="callout" tone="muted">
                        {t(`routeBoundary.${choice.boundary}`)}
                    </AppText>
                    {choice.status === 'routed' && choice.criterion ? (
                        <AppText variant="callout" tone="muted">
                            {choice.confidence !== null ? t('routeMatchedSure', { percent: Math.round(choice.confidence * 100) }) : t('routeMatched')} <Text style={{ color: theme.foreground }}>{choice.criterion}</Text>
                        </AppText>
                    ) : (
                        <AppText variant="callout" tone="muted">
                            {t(choice.status === 'low-confidence' ? 'routeUnsure' : 'routeUnavailable', { model })}
                        </AppText>
                    )}
                    <AppText variant="callout" tone="muted">
                        {t('routeStays', { model: runsOn })}
                    </AppText>
                </View>
            </OriginSheet>
        </>
    )
}

// The routine speaks, not the user: a divider marks where it fired, its prompt a tap away.
export function ScheduledRunDivider({ run, owner }: { run: Pick<ScheduledRun, 'name' | 'prompt'>; owner: FileOwner | null }) {
    const t = useTranslations('mobileChat.origins')
    const [open, setOpen] = useState(false)
    return (
        <>
            <ThreadDivider
                symbol="calendar-clock"
                pieces={[
                    { kind: 'text', text: t('scheduledRun') },
                    { kind: 'name', text: run.name },
                    { kind: 'link', text: t('viewPrompt'), onPress: () => setOpen(true) },
                ]}
            />
            <OriginSheet open={open} onClose={() => setOpen(false)} symbol="calendar-clock" title={t('promptOf', { name: run.name })}>
                <Markdown text={run.prompt} owner={owner} />
            </OriginSheet>
        </>
    )
}

// A routine run in the conversation it was created in (RER-1295): a compact label over what it wrote,
// its prompt a tap on the name away.
export function ScheduledRunLabel({ run, owner, at, running }: { run: Pick<ScheduledRun, 'name' | 'prompt'>; owner: FileOwner | null; at: string | undefined; running: boolean }) {
    const t = useTranslations('mobileChat.origins')
    const [open, setOpen] = useState(false)
    return (
        <>
            <RoutineRunLabel name={run.name} at={at} running={running} onOpen={() => setOpen(true)} />
            <OriginSheet open={open} onClose={() => setOpen(false)} symbol="calendar-clock" title={t('promptOf', { name: run.name })}>
                <Markdown text={run.prompt} owner={owner} />
            </OriginSheet>
        </>
    )
}

// The coworker installs itself from a guide: the divider flows while it works through it.
export function InstallDivider({ agentName, guide, installing, owner }: { agentName: string; guide: string; installing: boolean; owner: FileOwner | null }) {
    const t = useTranslations('mobileChat.origins')
    const theme = useTheme()
    const [open, setOpen] = useState(false)
    return (
        <>
            <ThreadDivider
                symbol={installing ? 'package' : 'circle-check'}
                symbolTint={installing ? undefined : theme.success}
                flowing={installing}
                pieces={[
                    { kind: 'text', text: installing ? t('installStarted') : t('installComplete') },
                    { kind: 'link', text: t('viewGuide'), onPress: () => setOpen(true) },
                ]}
            />
            <OriginSheet open={open} onClose={() => setOpen(false)} symbol="package" title={t('installGuideOf', { name: agentName })}>
                <Markdown text={guide} owner={owner} />
            </OriginSheet>
        </>
    )
}

// The end of a job woke the coworker: a divider marks it, what the computer reported a tap away.
export function JobEndDivider({ end, owner }: { end: JobEnd; owner: FileOwner | null }) {
    const t = useTranslations('mobileChat.origins')
    const [open, setOpen] = useState(false)
    return (
        <>
            <ThreadDivider
                symbol="terminal"
                pieces={[
                    { kind: 'text', text: t('jobEnded', { computer: end.computer }) },
                    ...(end.label ? [{ kind: 'name' as const, text: end.label }] : []),
                    { kind: 'link', text: t('viewReport'), onPress: () => setOpen(true) },
                ]}
            />
            <OriginSheet open={open} onClose={() => setOpen(false)} symbol="terminal" title={t('reportOf', { computer: end.computer })}>
                <Markdown text={end.report} owner={owner} />
            </OriginSheet>
        </>
    )
}

// A task sent to another coworker failed, or ended after the person answered it: the coworker that
// sent it was woken here. A divider marks it, the report a tap away.
export function CallEndDivider({ end, owner }: { end: CallEnd; owner: FileOwner | null }) {
    const t = useTranslations('mobileChat.origins')
    const theme = useTheme()
    const [open, setOpen] = useState(false)
    const symbol = end.state === 'failed' ? 'triangle-alert' : 'reply'
    return (
        <>
            <ThreadDivider
                symbol={symbol}
                symbolTint={end.state === 'failed' ? theme.destructive : undefined}
                pieces={[
                    { kind: 'name', text: end.coworker },
                    { kind: 'text', text: end.state === 'failed' ? t('callFailed') : t('callAnswered') },
                    { kind: 'link', text: t('viewReport'), onPress: () => setOpen(true) },
                ]}
            />
            <OriginSheet open={open} onClose={() => setOpen(false)} symbol={symbol} title={end.coworker}>
                <Markdown text={end.report} owner={owner} />
            </OriginSheet>
        </>
    )
}

// A thread forked from a message of another: where it came from, one tap away.
export function ForkedFromDivider({ from, onOpen }: { from: ForkedFrom; onOpen?: (sessionId: string) => void }) {
    const t = useTranslations('mobileChat.fork')
    return (
        <ThreadDivider
            symbol="git-fork"
            pieces={[
                { kind: 'text', text: t('forkedFrom') },
                { kind: 'name', text: from.title },
                ...(onOpen ? [{ kind: 'link' as const, text: t('open'), onPress: () => onOpen(from.sessionId) }] : []),
            ]}
        />
    )
}

// Above what the coworker wrote here from another of its conversations.
export function ThreadNoteDivider({ agentId, coworkerName }: { agentId: string; coworkerName: string }) {
    const t = useTranslations('mobileChat.origins')
    return (
        <ThreadDivider
            symbol="messages-square"
            accessory={<CoworkerFace coworker={{ id: agentId, kind: agentKindOfEngineId(agentId), status: 'idle' }} size={20} animated={false} />}
            pieces={[
                { kind: 'name', text: coworkerName },
                { kind: 'text', text: t('fromAnother') },
            ]}
        />
    )
}
