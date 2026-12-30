import { SIDE_QUESTION_COMMAND, type SkillSummary } from '@rerun/contracts'
import { type ReactNode, type Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react'
import { Platform, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native'
import { useTranslations } from 'use-intl'

import { addHardwareReturnListener, addPasteImagesListener, PASTE_TARGET_TEST_ID } from '@/chat/composer-paste'
import { useGlassStyle } from '@/components/ui/GlassButton'
import { GlassSurface } from '@/components/ui/GlassSurface'
import * as Haptics from '@/lib/haptics'
import { noteRender } from '@/perf/renders'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'
import type { Model } from '@/types/model'

import { AttachmentStrip } from './AttachmentStrip'
import { attachmentKey, imageAttachment, type ComposerAttachment } from './attachments'
import { AttachToggle, COMMAND_ICONS, CONTROL, ModelChip, RoundButton } from './ComposerControls'
import { MentionSuggestions } from './MentionSuggestions'
import { COMMAND_KEY, insertMention, insertTrigger, MENTION_TRIGGERS, mentionItems, mentionQueryAt, pickable, type MentionAgent, type MentionComputer, type MentionItem, type MentionPeople, type MentionTrigger } from './mentions'
import { useAttachmentPicker } from './useAttachmentPicker'
import { useVoiceMessage, type VoiceSender } from './useVoiceMessage'
import { VoiceRecorderBar } from './VoiceRecorderBar'

const LINE_HEIGHT = 21

export type ComposerHandle = {
    focus: () => void
    // Called as the app is about to put `next` in place of what was typed: the correction waiting on it goes with it.
    dropCorrection: (next: string) => void
}

type ComposerProps = {
    value: string
    onChangeText: (text: string) => void
    attachments?: ComposerAttachment[]
    onAttachmentsChange?: (attachments: ComposerAttachment[]) => void
    onSend: () => void
    onStop: () => void
    running: boolean
    // The files of the message are on their way: send shows it, and takes no second tap.
    sending?: boolean
    placeholder: string
    // Left out until the conversation can carry them: no model chip, no attachments, no voice messages.
    model?: Model
    onOpenModel?: () => void
    // The coworker the model chip confirms a saved pick for.
    modelOf?: { agentId: string; name: string }
    // How full the model's context is, next to the model chip.
    context?: ReactNode
    canAttach?: boolean
    voice?: VoiceSender
    // What `@`, `/` and `#` offer, as on the web: with none, a bare symbol says so. `null` while a list
    // is not read yet, or could not be: the symbol then says what it does, not that nothing is there.
    skills?: SkillSummary[] | null
    mentionAgents?: MentionAgent[] | null
    mentionComputers?: MentionComputer[] | null
    // The teammates `@` offers under the coworkers, with the Box that decides who sees the conversation.
    mentionPeople?: MentionPeople | null
    // The symbols this composer serves: the Chief of Staff has no skill, so no `/`.
    triggers?: readonly MentionTrigger[]
    autoFocus?: boolean
    // The web's `/btw`: from the + menu or typed at the start of the field, the composer asks on the side.
    side?: { mode: boolean; enter: () => void }
    // The machine is away: the draft stays, nothing goes out until it is back.
    sendDisabled?: boolean
    /** Shown inside the composer, over the field: the passage a reply quotes. */
    header?: ReactNode
    ref?: Ref<ComposerHandle>
}

const SIDE_QUESTION_PREFIX = new RegExp(`^/${SIDE_QUESTION_COMMAND}\\s`)

// The tap on Send makes iOS apply the correction waiting on the last word: the whole text, corrected,
// comes back in the same instant, after the send emptied the draft, and would fill it again (RER-1825).
// So does the tap that opens a message to rewrite, or closes it: the draft it brings back was lost (RER-1947).
// Gboard sends no such echo, so Android takes every change as typed.
const AUTOCORRECT_ECHO_MS = 300
const KEYBOARD_ECHOES_TEXT_LEFT = Platform.OS === 'ios'

type Replaced = { text: string; next: string; at: number }

// What comes before the correction comes back as it was: it may cover the last two words ("india changed"), split one or
// expand a text replacement ("omw"). Over a text the app wrote, typing goes on from that text, which the echo does not.
// A one-word message leaves nothing to compare: over an emptied field, only the echo comes back before it is drawn.
function isAutocorrectEcho({ text: left, next }: Replaced, text: string, stillShown: boolean): boolean {
    const beforeLastWord = left.trimEnd().replace(/\S+$/, '')
    const kept = beforeLastWord.trimEnd().replace(/\S+$/, '') || beforeLastWord
    if (!text.startsWith(kept)) return false
    if (next.length > 1) return !text.startsWith(next.slice(0, -1))
    return kept !== '' || stillShown
}

// A pill at rest, a card once in use (focused, holding text or attachments, or listening).
export function Composer({ value, onChangeText, attachments = [], onAttachmentsChange = () => {}, onSend, onStop, running, sending = false, placeholder, model, onOpenModel, modelOf, context, canAttach = true, voice, skills = [], mentionAgents = [], mentionComputers = [], mentionPeople = null, triggers = MENTION_TRIGGERS, autoFocus, side, sendDisabled = false, header, ref }: ComposerProps) {
    noteRender('Composer')
    const theme = useTheme()
    const glass = useGlassStyle()
    const [focused, setFocused] = useState(Boolean(autoFocus))
    const input = useRef<TextInputInstance>(null)
    const [caret, setCaret] = useState(value.length)
    // Where the caret goes once the text a menu just wrote is on screen.
    const pendingCaret = useRef<number | null>(null)
    const t = useTranslations('mobileChat.composer')
    const { add, panel } = useAttachmentPicker(attachments, onAttachmentsChange, {
        focus: () => input.current?.focus(),
        actions: [...(side && !side.mode ? [{ key: 'side', label: t('commands.side.menuLabel'), icon: 'message-circle-question-fill' as const, onPress: side.enter }] : []), ...triggers.map(trigger => ({ key: trigger, label: t(`commands.${COMMAND_KEY[trigger]}.menuLabel`), icon: COMMAND_ICONS[trigger], onPress: () => pickCommand(trigger) }))],
    })
    const recorder = useVoiceMessage(voice)
    const recording = recorder.status !== 'idle'
    // A recording started before the machine left keeps its sender: only a new one waits.
    const canRecord = Boolean(voice) && !sendDisabled
    const expanded = panel.shown || focused || value.length > 0 || attachments.length > 0 || recording
    const card = expanded || Boolean(header)
    const hasText = value.trim().length > 0
    const canSend = (hasText || attachments.length > 0) && !sendDisabled
    const inputText = { paddingHorizontal: expanded ? spacing.xs : canAttach ? 0 : spacing.sm, paddingVertical: (CONTROL - LINE_HEIGHT) / 2, fontFamily: fonts.regular, fontSize: 16, lineHeight: LINE_HEIGHT } as const

    const mention = focused && !recording ? mentionQueryAt(value, Math.min(caret, value.length), triggers) : null
    const suggestions = mention ? mentionItems(mention, mentionAgents ?? [], skills ?? [], mentionComputers ?? [], mentionPeople?.members.filter(member => member.id !== mentionPeople.selfId)) : []
    const listRead = (mention?.trigger === '/' ? skills : mention?.trigger === '#' ? mentionComputers : mentionAgents) !== null
    const suggestionsShown = mention !== null && (suggestions.length > 0 || mention.query === '')

    useEffect(() => {
        if (pendingCaret.current === null) return
        input.current?.setSelection(pendingCaret.current, pendingCaret.current)
        pendingCaret.current = null
    }, [value])

    const replaced = useRef<Replaced | null>(null)
    const dropCorrection = (next: string) => {
        if (KEYBOARD_ECHOES_TEXT_LEFT) replaced.current = { text: value, next, at: Date.now() }
    }
    useImperativeHandle(ref, () => ({ focus: () => input.current?.focus(), dropCorrection }))
    const send = () => {
        dropCorrection('')
        if (panel.shown) panel.close({ toKeyboard: false })
        onSend()
    }

    const changeText = (text: string) => {
        const left = replaced.current
        replaced.current = null
        if (left && Date.now() - left.at < AUTOCORRECT_ECHO_MS && isAutocorrectEcho(left, text, value === left.text)) return
        if (side && !side.mode && SIDE_QUESTION_PREFIX.test(text)) {
            side.enter()
            onChangeText(text.replace(SIDE_QUESTION_PREFIX, ''))
            return
        }
        onChangeText(text)
    }

    const write = (next: { text: string; caret: number }) => {
        pendingCaret.current = next.caret
        setCaret(next.caret)
        onChangeText(next.text)
    }

    const pickMention = (item: MentionItem) => {
        if (!mention || !pickable(item)) return
        Haptics.selectionAsync()
        write(insertMention(value, Math.min(caret, value.length), mention, item))
    }

    const pickCommand = (trigger: MentionTrigger) => {
        write(insertTrigger(value, Math.min(caret, value.length), trigger))
        input.current?.focus()
    }

    // Only the composer being typed in: the pager keeps its neighbours' composers mounted.
    const onPasted = useEffectEvent((uris: string[]) => add(uris.map(imageAttachment)))
    useEffect(() => {
        if (!focused || !canAttach) return
        return addPasteImagesListener(onPasted)
    }, [focused, canAttach])

    const onHardwareReturn = useEffectEvent(() => {
        const first = mention ? suggestions.find(pickable) : undefined
        if (first) pickMention(first)
        else if (canSend && !sending) send()
    })
    useEffect(() => {
        if (!focused) return
        return addHardwareReturnListener(onHardwareReturn)
    }, [focused])

    const startRecording = async () => {
        if (panel.shown) panel.close({ toKeyboard: false })
        if (await recorder.start()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    }

    const onFocus = () => {
        setFocused(true)
        if (panel.shown) panel.close({ toKeyboard: true })
    }

    const stop = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
        onStop()
    }

    // As on the web: with nothing to send the mic is the main action, or stop while a turn runs (a question
    // on the side can still be spoken beside it); once there is something to send, send takes over and the
    // mic steps back (or out, for text).
    const sendButton = <RoundButton symbol="arrow-up" label={t('send')} tone="primary" busy={sending} onPress={send} />
    const actions = running ? (
        canSend ? (
            <>
                <RoundButton symbol="stop-fill" label={t('stop')} onPress={stop} />
                {sendButton}
            </>
        ) : (
            <>
                {side?.mode && canRecord && <RoundButton symbol="mic" label={t('recordVoice')} onPress={startRecording} />}
                <RoundButton symbol="stop-fill" label={t('stop')} tone="primary" onPress={stop} />
            </>
        )
    ) : sending ? (
        sendButton
    ) : !canSend ? (
        canRecord ? (
            <RoundButton symbol="mic" label={t('recordVoice')} tone="primary" onPress={startRecording} />
        ) : (
            <RoundButton symbol="arrow-up" label={t('send')} tone="primary" disabled onPress={() => onSend()} />
        )
    ) : (
        <>
            {!hasText && canRecord && <RoundButton symbol="mic" label={t('recordVoice')} onPress={startRecording} />}
            {sendButton}
        </>
    )

    return (
        <View style={{ gap: spacing.sm }}>
            {mention && suggestionsShown && <MentionSuggestions trigger={mention.trigger} items={suggestions} listRead={listRead} people={mention.trigger === '@' ? mentionPeople : null} onPick={pickMention} />}
            {/* The glass sits behind the composer rather than around it: laid again, it leaves the field and its focus alone. */}
            <View style={{ borderRadius: card ? radius.xl : radius.pill, borderCurve: 'continuous', paddingHorizontal: expanded ? spacing.md : spacing.sm, paddingTop: header ? spacing.md - 2 : expanded ? spacing.md : spacing.sm, paddingBottom: spacing.sm, gap: spacing.sm }}>
                <GlassSurface key={theme.scheme} testID="composer-glass" pointerEvents="none" colorScheme={theme.scheme} glassEffectStyle={glass} style={[StyleSheet.absoluteFill, { borderRadius: card ? radius.xl : radius.pill, borderCurve: 'continuous' }]} />
                {header && <View style={{ paddingHorizontal: expanded ? 0 : spacing.xs }}>{header}</View>}
                {expanded && attachments.length > 0 && <AttachmentStrip attachments={attachments} onRemove={key => onAttachmentsChange(attachments.filter(attachment => attachmentKey(attachment) !== key))} />}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                    {!expanded && canAttach && <AttachToggle panel={panel} />}
                    {recorder.status === 'idle' ? (
                        <View style={{ flex: 1 }}>
                            {/* A multiline input wraps its placeholder: this one stays on a single line, cut short. */}
                            {value.length === 0 && (
                                <Text numberOfLines={1} pointerEvents="none" style={[inputText, { position: 'absolute', left: 0, right: 0, top: 0, color: theme.mutedForeground }]}>
                                    {placeholder}
                                </Text>
                            )}
                            {/* Emptied from code after a send, iOS still measures the text it held: a fixed height while empty brings it back to one line. */}
                            <TextInput ref={input} value={value} onChangeText={changeText} onSelectionChange={event => setCaret(event.nativeEvent.selection.end)} onFocus={onFocus} onBlur={() => setFocused(false)} autoFocus={autoFocus} multiline accessibilityLabel={placeholder} testID={PASTE_TARGET_TEST_ID} style={[inputText, { minHeight: expanded ? 44 : CONTROL, maxHeight: 132, color: theme.foreground }, value.length === 0 && { height: expanded ? 44 : CONTROL }]} />
                        </View>
                    ) : (
                        <VoiceRecorderBar status={recorder.status} error={recorder.error} getLiveState={recorder.getLiveState} />
                    )}
                    {!expanded && actions}
                </View>
                {expanded && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                        {recording ? (
                            <>
                                <RoundButton symbol="x" label={t('discardRecording')} tone="plain" disabled={recorder.status === 'processing'} onPress={() => void recorder.discard()} />
                                <View style={{ flex: 1 }} />
                                {recorder.status === 'failed' ? <RoundButton symbol="rotate-cw" label={t('retryRecording')} tone="primary" onPress={recorder.retry} /> : <RoundButton symbol="arrow-up" label={t('sendRecording')} tone="primary" busy={recorder.status === 'starting' || recorder.status === 'processing'} onPress={() => void recorder.finish()} />}
                            </>
                        ) : (
                            <>
                                {canAttach && <AttachToggle panel={panel} />}
                                <View style={{ flex: 1 }} />
                                {context}
                                {model && onOpenModel && <ModelChip model={model} onPress={onOpenModel} confirmation={modelOf} />}
                                {actions}
                            </>
                        )}
                    </View>
                )}
            </View>
        </View>
    )
}
