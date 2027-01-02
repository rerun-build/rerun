import { isVideoFileName, plainQuoteOf, type MessageFeedbackRating, type MessageQuote } from '@rerun/contracts'
import * as Clipboard from 'expo-clipboard'
import { useMemo, useState, type ReactNode } from 'react'
import { Pressable, Share, View, type ViewStyle } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import * as Haptics from '@/lib/haptics'
import { FADE_IN, RISE_IN_BLOCK } from '@/theme/motion'
import { BubbleInk, useBubbleFill, useBubbleInk, useChatLook } from '@/lib/chat-look'
import { useTheme } from '@/theme/theme'
import { radius, spacing, withAlpha } from '@/theme/tokens'

import type { FileOwner } from '@/api/files'
import { isImageItem, openViewer, type ViewerItem } from '@/components/viewer/viewer-store'

import { AuthedImage } from './cards/CardParts'
import { LinkMessageScope } from './link-origin'
import { Markdown } from './Markdown'
import { MessageTimeReveal, type MessageStamp } from './MessageTimeReveal'
import { QuoteCard, SwipeToQuote } from './QuoteReply'
import { BlockFrameContext } from './markdown/block-frame'
import { splitIntoBubbles } from './markdown/blocks'
import { VideoThumb } from './VideoThumb'

const THUMB = 120

// The web's agent bubble (`AGENT_BUBBLE_SURFACE`, px-3.5 py-2 on 20px corners), stacked 6 apart.
export const BUBBLE_RADIUS = 20
export const BUBBLE_PADDING_X = 14
export const BUBBLE_PADDING_Y = 8
export const BUBBLE_GAP = 6

// Between the sections of an answer written without bubbles: more air before a heading and around a rule, as on the web.
const PAGE_GAP = { heading: 28, rule: 20, other: spacing.md } as const
const STARTS_ON_HEADING = /^\s*#{1,3}\s/

// The web's `ExpandableMessage`: a user message taller than this opens on a pill.
const COLLAPSED_HEIGHT = 384

function ExpandableText({ children }: { children: ReactNode }) {
    const [height, setHeight] = useState(0)
    const [expanded, setExpanded] = useState(false)
    const t = useTranslations('mobileChat.messages')
    const ink = useBubbleInk()
    const overflows = height > COLLAPSED_HEIGHT
    return (
        <View>
            <View style={{ maxHeight: overflows && !expanded ? COLLAPSED_HEIGHT : undefined, overflow: 'hidden' }}>
                {/* Collapsed, the text is measured clamped to the cap: keeping the tallest height stops it from
                    unfolding and folding again in a loop that shakes the whole thread. */}
                <View onLayout={event => setHeight(Math.max(height, event.nativeEvent.layout.height))}>{children}</View>
            </View>
            {overflows && (
                <Pressable onPress={() => setExpanded(open => !open)} accessibilityRole="button" accessibilityState={{ expanded }} hitSlop={8} style={({ pressed }) => ({ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: spacing.sm, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: withAlpha(ink, 0.12), borderWidth: 1, borderColor: withAlpha(ink, 0.3), opacity: pressed ? 0.6 : 0.9 })}>
                    <AppText variant="caption" style={{ color: ink, fontSize: 11, lineHeight: 15 }}>
                        {expanded ? t('showLess') : t('showMore')}
                    </AppText>
                    <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={9} bold color={ink} />
                </Pressable>
            )}
        </View>
    )
}

// Entering rises from below: the bubble a send just created rises into place. `rises` holds it still
// outside the run it opened: the transcript read back from the hub after a run carries the hub's ids, and
// the bubble drawn again under its new id would rise a second time.
// `children` takes the text's place inside the bubble: a voice message draws its player there.
// `footer` sits under the bubble, outside the tap that brings the time up, so its buttons answer alone.
// The tap that brings the time up lives inside the right-aligned column, so only the bubble answers it.
// `messageId` lets the bubble be swiped to quote it; `quote` is the passage the message replies to.
// `pale` is a message that has not left yet.
export function UserBubble({ text, media, owner = null, stamp, children, footer, messageId, quote, rises = true, pale = false }: { text: string; media?: ViewerItem[]; owner?: FileOwner | null; stamp?: MessageStamp; children?: ReactNode; footer?: ReactNode; messageId?: string; quote?: MessageQuote | null; rises?: boolean; pale?: boolean }) {
    const theme = useTheme()
    const bubble = useBubbleFill(theme.foreground)
    const t = useTranslations('mobileChat.messages')
    const photos = media?.filter(isImageItem) ?? []
    const files = media?.filter(item => !isImageItem(item)) ?? []
    return (
        <Animated.View entering={rises ? RISE_IN_BLOCK : undefined} style={{ alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '82%' }}>
            <MessageTimeReveal stamp={stamp} side="right">
                <View style={{ alignItems: 'flex-end', gap: spacing.xs }}>
                    {photos.length > 0 && (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.xs }}>
                            {photos.map((photo, index) => (
                                <Pressable key={photo.url} onPress={() => openViewer(photos, index)} accessibilityRole="imagebutton" accessibilityLabel={t('open', { name: photo.name })}>
                                    <AuthedImage url={photo.url} style={{ width: THUMB, height: THUMB, borderRadius: radius.lg }} />
                                </Pressable>
                            ))}
                        </View>
                    )}
                    {files.map((file, index) => (
                        <Pressable key={file.url} onPress={() => openViewer(files, index)} accessibilityRole="button" accessibilityLabel={t('open', { name: file.name })} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, maxWidth: '100%', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: pressed ? theme.muted : theme.card })}>
                            {isVideoFileName(file.name) ? <VideoThumb url={file.url} size={40} /> : <Icon name="file-text" size={15} color={theme.mutedForeground} />}
                            <AppText variant="footnote" medium numberOfLines={1} style={{ flexShrink: 1 }}>
                                {file.name}
                            </AppText>
                        </Pressable>
                    ))}
                    {(children || text.length > 0 || quote) && (
                        <SwipeToQuote side="user" messageId={messageId ?? ''} text={text}>
                            <View style={{ opacity: pale ? 0.6 : 1, backgroundColor: bubble.fill, borderRadius: radius.xl, borderBottomRightRadius: 6, borderCurve: 'continuous', paddingHorizontal: children ? spacing.md : spacing.lg, paddingVertical: children ? spacing.sm : spacing.md - 2, gap: spacing.sm }}>
                                <BubbleInk value={bubble.ink}>
                                    {quote && <QuoteCard quote={quote} fill={bubble.fill} />}
                                    {children ??
                                        (text.length > 0 && (
                                            <ExpandableText>
                                                <Markdown text={text} surface="brand" owner={owner} shortLinks />
                                            </ExpandableText>
                                        ))}
                                </BubbleInk>
                            </View>
                        </SwipeToQuote>
                    )}
                </View>
            </MessageTimeReveal>
            {footer}
        </Animated.View>
    )
}

export function Action({ symbol, label, onPress, selected, disabled = false }: { symbol: IconName; label: string; onPress: () => void; selected?: boolean; disabled?: boolean }) {
    const theme = useTheme()
    return (
        <Pressable onPress={onPress} accessibilityRole="button" disabled={disabled} accessibilityLabel={label} accessibilityState={selected === undefined ? { disabled } : { selected, disabled }} hitSlop={8} style={({ pressed }) => ({ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : pressed ? 0.5 : 1 })}>
            <Icon name={symbol} size={17} color={selected ? theme.foreground : theme.mutedForeground} />
        </Pressable>
    )
}

// An answer drawn as a stack of bubbles, one per section, the way the web's `MessageBubbles` cuts it: a
// code block, a table or an image alone stands bare at full width. Without bubbles (Appearance), the same
// sections follow one another on the page, so the answer reads in one piece and each is still swiped alone.
function AssistantBubbles({ text, streaming, owner, messageId }: { text: string; streaming: boolean; owner: FileOwner | null; messageId?: string }) {
    const theme = useTheme()
    const inBubbles = useChatLook().look.answerBubbles
    const bubbles = useMemo(() => splitIntoBubbles(text), [text])
    const maxWidth = inBubbles ? '88%' : '100%'
    const surface: ViewStyle = inBubbles ? { paddingHorizontal: BUBBLE_PADDING_X, paddingVertical: BUBBLE_PADDING_Y, borderRadius: BUBBLE_RADIUS, borderCurve: 'continuous', backgroundColor: theme.muted } : {}
    const frames: Record<'bubble' | 'bare' | 'media', ViewStyle> = {
        bubble: { ...surface, maxWidth },
        bare: { alignSelf: 'stretch' },
        media: { maxWidth, width: '100%' },
    }
    const gapBefore = (markdown: string) => (inBubbles ? BUBBLE_GAP : STARTS_ON_HEADING.test(markdown) ? PAGE_GAP.heading : PAGE_GAP.other)
    return (
        <BlockFrameContext value={inBubbles ? 'filled' : 'outlined'}>
            <View>
                {bubbles.map((bubble, i) => {
                    // A code block or a table scrolls sideways: only a bubble of prose is swiped to quote it.
                    const swipeable = bubble.frame === 'bubble' && !!messageId
                    const ruled = !inBubbles && !!bubble.afterRule
                    const frame = (
                        <View style={swipeable ? surface : frames[bubble.frame]}>
                            <Markdown text={bubble.markdown} streaming={streaming && i === bubbles.length - 1} surface={inBubbles && bubble.frame === 'bubble' ? 'bubble' : 'page'} owner={owner} />
                        </View>
                    )
                    // Keyed by position: a stream only ever grows the last bubble or opens a new one after it.
                    return (
                        <View key={i} style={{ alignItems: 'flex-start', marginTop: i === 0 || ruled ? 0 : gapBefore(bubble.markdown) }}>
                            {ruled && <View testID="answer-rule" style={{ alignSelf: 'stretch', height: 1, marginVertical: PAGE_GAP.rule, backgroundColor: theme.border }} />}
                            {swipeable ? (
                                <SwipeToQuote side="assistant" messageId={messageId} text={plainQuoteOf(bubble.markdown)} maxWidth={maxWidth}>
                                    {frame}
                                </SwipeToQuote>
                            ) : (
                                frame
                            )}
                        </View>
                    )
                })}
            </View>
        </BlockFrameContext>
    )
}

type AnswerActions = {
    onRegenerate?: () => void
    rating?: MessageFeedbackRating | null
    onRate?: (rating: MessageFeedbackRating) => void
}

export function AssistantMessage({ text, showActions, streaming = false, owner = null, actions, messageId }: { text: string; showActions: boolean; streaming?: boolean; owner?: FileOwner | null; actions?: AnswerActions; messageId?: string }) {
    const t = useTranslations('mobileChat.messages')
    const plain = text.replace(/\*\*/g, '')
    const rate = (rating: MessageFeedbackRating) => {
        Haptics.selectionAsync()
        actions?.onRate?.(rating)
    }
    return (
        <View style={{ gap: spacing.xs }}>
            <LinkMessageScope text={text}>
                <AssistantBubbles text={text} streaming={streaming} owner={owner} messageId={messageId} />
            </LinkMessageScope>
            {showActions && (
                <Animated.View entering={FADE_IN} style={{ flexDirection: 'row', marginLeft: -spacing.sm }}>
                    <Action
                        symbol="copy"
                        label={t('copy')}
                        onPress={() => {
                            Clipboard.setStringAsync(plain)
                            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                        }}
                    />
                    <Action symbol="share" label={t('share')} onPress={() => Share.share({ message: plain })} />
                    {actions?.onRegenerate && <Action symbol="rotate-cw" label={t('regenerate')} onPress={actions.onRegenerate} />}
                    {actions?.onRate && (
                        <>
                            <Action symbol={actions.rating === 'up' ? 'thumbs-up-fill' : 'thumbs-up'} label={t('goodResponse')} selected={actions.rating === 'up'} onPress={() => rate('up')} />
                            <Action symbol={actions.rating === 'down' ? 'thumbs-down-fill' : 'thumbs-down'} label={t('badResponse')} selected={actions.rating === 'down'} onPress={() => rate('down')} />
                        </>
                    )}
                </Animated.View>
            )}
        </View>
    )
}
