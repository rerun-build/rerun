import { TASK_RUN_TOOL, agentIdOf, argsOf, formatElapsed, humanizeTableName, pageStepDetail, pageStepStatus, pageStepSymbolOf, readableToolError, stripUntrusted, tableRefsOf, toolHeadline, toolImagePathOf, toolLabelOf, type CompactionData, type CoworkerAct, type PageStepLine, type PageStepsResult, type TableRef } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { I18nManager, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useLocale, useTranslations } from 'use-intl'

import { ownedFileUrl, type FileOwner } from '@/api/files'
import { ChatFace } from '@/components/chat/ChatFace'
import { openCoworkerTable } from '@/components/coworker/CoworkerTable'
import { AppText } from '@/components/ui/AppText'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { Icon, type IconName } from '@/components/ui/Icon'
import { TextShimmer } from '@/components/ui/TextShimmer'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing, withAlpha } from '@/theme/tokens'

import { ToolImageThumb } from './ToolImageThumb'
import { iconOfSymbol, toolIconOf } from './toolSymbols'
import { useElapsed } from './useElapsed'

// A mirrored chevron turns the other way to point down.
const OPEN_ROTATION = I18nManager.isRTL ? '-90deg' : '90deg'

export type StepStatus = 'done' | 'error' | 'running'

export type StepItem = { key: string; symbol: IconName; node: ReactNode; status: StepStatus; runningLabel?: string; act?: CoworkerAct }

const MAX_STACKED = 4
const STACKED_SIZE = 20
const ROW_HEIGHT = 32
const PILL_HEIGHT = 28
const LIST_HEIGHT = 240
const OUTPUT_MAX = 2000

const takeTouch = () => true

export function toolStatusOf(state: string | undefined): StepStatus {
    if (state === 'output-available') return 'done'
    if (state === 'output-error' || state === 'output-denied') return 'error'
    return 'running'
}

// Distinct tools in order of first use, so a new one lands at the end of the stack instead of reshuffling it.
const usedSymbols = (items: StepItem[]): IconName[] => [...new Set(items.map(item => item.symbol))]

function ToolStack({ items }: { items: StepItem[] }) {
    const theme = useTheme()
    const symbols = usedSymbols(items)
    const shown = symbols.slice(-MAX_STACKED)
    const hidden = symbols.length - shown.length
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {shown.map((symbol, i) => (
                <Animated.View key={symbol} entering={FadeIn.duration(250)} style={{ width: STACKED_SIZE, height: STACKED_SIZE, marginLeft: i > 0 ? -4 : 0, alignItems: 'center', justifyContent: 'center', borderRadius: STACKED_SIZE / 2, borderWidth: 2, borderColor: theme.background, backgroundColor: theme.muted }}>
                    <Icon name={symbol} size={10} color={theme.mutedForeground} />
                </Animated.View>
            ))}
            {hidden > 0 && (
                <AppText variant="caption" tone="muted" style={{ marginLeft: 4, fontVariant: ['tabular-nums'] }}>
                    {`+${hidden}`}
                </AppText>
            )}
        </View>
    )
}

function Activity({ label }: { label: string }) {
    return (
        <TextShimmer style={{ flexShrink: 1 }}>
            <AppText variant="body" tone="muted" numberOfLines={1}>
                {label}
            </AppText>
        </TextShimmer>
    )
}

// Glides to each new step while the reader sits at the bottom; once they scroll up to read, it leaves them there.
function StepList({ items }: { items: StepItem[] }) {
    const scroll = useRef<ScrollViewInstance>(null)
    const placedCount = useRef(0)
    const pinned = useRef(true)
    // Only a finger moves the pin: the glide's own scroll events would unpin it halfway down.
    const touched = useRef(false)
    const [scrolledDown, setScrolledDown] = useState(false)

    const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        const { contentOffset, contentSize, layoutMeasurement } = nativeEvent
        setScrolledDown(contentOffset.y > 1)
        if (touched.current) pinned.current = contentSize.height - layoutMeasurement.height - contentOffset.y <= 4
    }

    return (
        <View style={{ marginTop: spacing.xs }}>
            <ScrollView
                ref={scroll}
                style={{ maxHeight: LIST_HEIGHT }}
                scrollEventThrottle={16}
                onScroll={onScroll}
                onScrollBeginDrag={() => {
                    touched.current = true
                }}
                // A new step moves the list, a step opened to read it does not.
                onContentSizeChange={() => {
                    if (!pinned.current || placedCount.current === items.length) return
                    touched.current = false
                    scroll.current?.scrollToEnd({ animated: placedCount.current > 0 })
                    placedCount.current = items.length
                }}
            >
                {/* The bubble's tap that brings the time up would freeze the scroll, see HorizontalScroll. */}
                <View onStartShouldSetResponder={takeTouch}>
                    {items.map(item => (
                        <Animated.View key={item.key} entering={FadeIn.duration(300)}>
                            {item.node}
                        </Animated.View>
                    ))}
                </View>
            </ScrollView>
            {scrolledDown && <EdgeFade edge="top" height={32} />}
        </View>
    )
}

/**
 * The web's `StepGroup`: the run of steps between two pieces of text, the coworker and what it is
 * doing while it works, beside a pill with every tool used so far. The pill opens on the full list.
 */
export function StepGroup({ items, agentId, act = 'rest' }: { items: StepItem[]; agentId: string | null; act?: CoworkerAct }) {
    const t = useTranslations('mobileSteps.group')
    const theme = useTheme()
    const [open, setOpen] = useState(false)
    const running = items.find(item => item.status === 'running')
    const live = !!running
    const failed = items.filter(item => item.status === 'error').length
    const count = t('steps', { count: items.length })
    return (
        <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: ROW_HEIGHT }}>
                {agentId && <ChatFace agentId={agentId} act={running ? (running.act ?? 'using') : act} />}
                {running?.runningLabel && <Activity label={running.runningLabel} />}
                <Pressable
                    onPress={() => setOpen(current => !current)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                    accessibilityLabel={failed > 0 ? t('stepsWithFailures', { count: items.length, failed }) : count}
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, height: PILL_HEIGHT, paddingLeft: 4, paddingRight: spacing.sm, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border, backgroundColor: pressed ? theme.muted : withAlpha(theme.muted, 0.4) })}
                >
                    <ToolStack items={items} />
                    <AppText variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                        {live ? String(items.length) : count}
                    </AppText>
                    {failed > 0 && (
                        <AppText variant="caption" tone="destructive">
                            {t('failed', { failed })}
                        </AppText>
                    )}
                    <Icon name="chevron-right" size={10} bold color={theme.mutedForeground} style={{ transform: [{ rotate: open ? OPEN_ROTATION : '0deg' }] }} />
                </Pressable>
            </View>
            {open && (
                <Animated.View entering={FadeIn.duration(250)} exiting={FadeOut.duration(200)}>
                    <StepList items={items} />
                </Animated.View>
            )}
        </View>
    )
}

/** One step of an agent's work on a single line, which opens on what went in and what came out. */
// `defaultOpen`: a step that opens on its own while it runs (a delegation and its tasks), and folds
// back once it settles.
// `thumb`: the picture the step looked at, in place of the tool's icon, with its own tap.
export function StepRow({ symbol, label, detail, status, elapsed, defaultOpen = false, thumb, children }: { symbol: IconName; label: string; detail?: ReactNode; status: StepStatus; elapsed?: ReactNode; defaultOpen?: boolean; thumb?: ReactNode; children?: ReactNode }) {
    const theme = useTheme()
    const [open, setOpen] = useState(defaultOpen)
    const wasOpenByDefault = useRef(defaultOpen)
    useEffect(() => {
        if (wasOpenByDefault.current && !defaultOpen) setOpen(false)
        wasOpenByDefault.current = defaultOpen
    }, [defaultOpen])
    const expandable = !!children
    const title = (
        <AppText variant="footnote" medium numberOfLines={1} style={{ color: status === 'error' ? theme.destructive : theme.foreground }}>
            {label}
        </AppText>
    )
    return (
        <View>
            <Pressable disabled={!expandable} onPress={() => setOpen(current => !current)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: ROW_HEIGHT, paddingHorizontal: 6, borderRadius: radius.sm, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                {thumb ?? <Icon name={symbol} size={13} color={theme.mutedForeground} />}
                <View style={{ flexShrink: 0, maxWidth: '60%' }}>{status === 'running' ? <TextShimmer>{title}</TextShimmer> : title}</View>
                {typeof detail === 'object' && detail !== null ? (
                    <View style={{ flex: 1, minWidth: 0, flexDirection: 'row' }}>{detail}</View>
                ) : (
                    <AppText variant="footnote" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                        {detail}
                    </AppText>
                )}
                {elapsed}
                {expandable && <Icon name="chevron-right" size={10} bold color={theme.mutedForeground} style={{ transform: [{ rotate: open ? OPEN_ROTATION : '0deg' }] }} />}
            </Pressable>
            {open && expandable && <View style={{ gap: 6, marginHorizontal: 6, marginBottom: spacing.xs }}>{children}</View>}
        </View>
    )
}

function Elapsed({ active }: { active: boolean }) {
    const seconds = useElapsed(active)
    if (seconds === undefined) return null
    return (
        <AppText variant="caption" tone="muted" style={{ fontFamily: fonts.mono, fontSize: 11, fontVariant: ['tabular-nums'], opacity: 0.7 }}>
            {formatElapsed(seconds)}
        </AppText>
    )
}

function Section({ label, children }: { label: string; children: ReactNode }) {
    return (
        <View style={{ gap: 2 }}>
            <AppText variant="caption" tone="muted" medium style={{ fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' }}>
                {label}
            </AppText>
            {children}
        </View>
    )
}

function Mono({ text, tone = 'default', maxHeight = 160 }: { text: string; tone?: 'default' | 'destructive'; maxHeight?: number }) {
    const theme = useTheme()
    return (
        <ScrollView nestedScrollEnabled style={{ maxHeight, borderRadius: 6, backgroundColor: tone === 'destructive' ? 'rgba(239,68,68,0.12)' : theme.background }} contentContainerStyle={{ paddingHorizontal: spacing.sm, paddingVertical: 6 }}>
            <Text selectable style={{ fontFamily: tone === 'destructive' ? fonts.regular : fonts.mono, fontSize: 12, lineHeight: 17, color: tone === 'destructive' ? theme.destructive : theme.foreground }}>
                {text}
            </Text>
        </ScrollView>
    )
}

// The arguments the way the web reads them: a lone preview, a shell command or a file path stands
// alone, anything else as JSON.
function argsText(toolName: string, args: Record<string, unknown>): string {
    if (typeof args.preview === 'string' && Object.keys(args).length <= 1) return args.preview
    if (toolName === 'shell_exec' && typeof args.command === 'string') return args.command
    if (/^(fs|shared)_(read|write|edit|list|search)$/.test(toolName) && typeof args.path === 'string') return args.path
    return JSON.stringify(args, null, 2)
}

type ToolTranslator = ReturnType<typeof useTranslations<'mobileSteps.tool'>>

function outputText(output: unknown, t: ToolTranslator, locale: string): string {
    if (output && typeof output === 'object' && 'duration' in output && Object.keys(output).length === 1) {
        const duration = (output as { duration?: number }).duration
        if (typeof duration === 'number') return duration < 1 ? t('completedInMs', { ms: formatNumber(Math.round(duration * 1000), locale) }) : t('completedInSeconds', { seconds: formatNumber(duration, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
    }
    const text = typeof output === 'string' ? stripUntrusted(output) : JSON.stringify(output, null, 2)
    return text.length > OUTPUT_MAX ? `${text.slice(0, OUTPUT_MAX)}…` : text
}

type ToolCallStepProps = { toolName: string; state: string | undefined; input?: unknown; inputText?: string; output?: unknown; errorText?: string; agentName?: (agentId: string) => string | undefined; owner?: FileOwner | null; agentId?: string }

// The tables a SQL step created, filled or read, each opening its rows over the chat.
function StepTableLinks({ refs, agentId }: { refs: TableRef[]; agentId: string }) {
    const t = useTranslations('mobileCards.table')
    const theme = useTheme()
    return (
        <>
            {refs.map(ref => (
                <Pressable key={`${ref.scope}:${ref.table}`} onPress={() => openCoworkerTable(agentId, ref)} hitSlop={6} accessibilityRole="link" accessibilityLabel={t('openTable', { table: humanizeTableName(ref.table) })} style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: spacing.sm }}>
                    <Icon name="table" size={11} color={theme.mutedForeground} />
                    <AppText variant="footnote" medium numberOfLines={1} style={{ flexShrink: 1, textDecorationLine: 'underline' }}>
                        {humanizeTableName(ref.table)}
                    </AppText>
                </Pressable>
            ))}
        </>
    )
}

/** A tool call on one line of the folded steps: what it was called with, and the full exchange on a tap. */
export function ToolCallStep({ toolName, state, input, inputText, output, errorText, agentName, owner = null, agentId }: ToolCallStepProps) {
    const t = useTranslations('mobileSteps.tool')
    const theme = useTheme()
    const tTools = useTranslations('tools')
    const locale = useLocale()
    const status = toolStatusOf(state)
    const args = argsOf(input)
    const targetAgentId = agentIdOf(input)
    const tables = tableRefsOf({ type: `tool-${toolName}`, toolName, state, input, output })
    const tableLinks = tables.length && agentId ? <StepTableLinks refs={tables} agentId={agentId} /> : undefined
    const detail = status === 'error' && errorText ? readableToolError(errorText, tTools) : (tableLinks ?? toolHeadline(input, targetAgentId ? agentName?.(targetAgentId) : undefined))
    const hasDetails = Object.keys(args ?? {}).length > 0 || output !== undefined || !!inputText || !!errorText
    const symbol = toolIconOf(toolName)
    const image = owner ? toolImagePathOf(toolName, input, status === 'done') : null
    const thumb = owner && image ? <ToolImageThumb url={ownedFileUrl(owner, image)} name={image.split('/').at(-1) ?? image} fallback={<Icon name={symbol} size={13} color={theme.mutedForeground} />} /> : undefined
    return (
        <StepRow symbol={symbol} label={tables.length ? t('tableAction', { action: tables[0].action }) : toolLabelOf(toolName, input, tTools)} detail={detail} status={status} elapsed={<Elapsed active={status === 'running'} />} thumb={thumb}>
            {hasDetails ? (
                <>
                    {state === 'input-streaming' && inputText ? <Section label={t('input')}>{<Mono text={inputText} />}</Section> : null}
                    {args && Object.keys(args).length > 0 ? <Section label={t('input')}>{<Mono text={argsText(toolName, args)} />}</Section> : null}
                    {errorText ? <Section label={t('error')}>{<Mono text={readableToolError(errorText, tTools)} tone="destructive" />}</Section> : null}
                    {output !== undefined ? <Section label={t('output')}>{<Mono text={outputText(output, t, locale)} maxHeight={240} />}</Section> : null}
                </>
            ) : null}
        </StepRow>
    )
}

/** One field a call filled in on a page, or one button it pressed. */
export function PageStep({ line }: { line: PageStepLine }) {
    const t = useTranslations('tools')
    return <StepRow symbol={iconOfSymbol(pageStepSymbolOf(line))} label={line.target} detail={pageStepDetail(line, t)} status={pageStepStatus(line)} />
}

/** Why a task a person showed stopped, when no field of its page is to blame: the screen was taken, the site is not allowed. */
export function TaskStopStep({ result: { cause, nothingSent } }: { result: PageStepsResult }) {
    const t = useTranslations('tools.pageSteps')
    return <StepRow symbol={toolIconOf(TASK_RUN_TOOL)} label={t('stopped', { cause: cause ?? 'changed', field: '' })} detail={nothingSent ? t('nothingSent') : undefined} status="error" />
}

/** A settled or running thought on one line of the folded steps. */
export function ReasoningStep({ text, streaming }: { text: string; streaming: boolean }) {
    const t = useTranslations('mobileSteps.reasoning')
    const theme = useTheme()
    return (
        <StepRow symbol="brain" label={streaming ? t('thinking') : t('thought')} detail={text.replace(/\s+/g, ' ')} status={streaming ? 'running' : 'done'}>
            {text ? (
                <View style={{ borderLeftWidth: StyleSheet.hairlineWidth * 2, borderLeftColor: theme.border, paddingLeft: spacing.md }}>
                    <AppText variant="footnote" tone="muted" selectable>
                        {text}
                    </AppText>
                </View>
            ) : null}
        </StepRow>
    )
}

/** The compaction of the conversation's context on one line of the folded steps. */
export function CompactionStep({ data }: { data: CompactionData }) {
    const t = useTranslations('mobileSteps.compaction')
    const locale = useLocale()
    const settled = data.status === 'done'
    const summarized = settled && typeof data.messagesCompacted === 'number' ? t('summarized', { count: formatNumber(data.messagesCompacted, locale) }) : undefined
    const recovered = settled && typeof data.tokensRecovered === 'number' ? t('recovered', { count: formatNumber(data.tokensRecovered, locale) }) : undefined
    const label = data.status === 'running' ? t('running') : data.status === 'error' ? t('failed') : t('done')
    return <StepRow symbol="minimize" label={label} detail={[summarized, recovered].filter(Boolean).join(' · ')} status={data.status} />
}
