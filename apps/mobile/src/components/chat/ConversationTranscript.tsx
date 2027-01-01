import { pendingTakeover, screenSite, type PendingHitl } from '@rerun/contracts'
import type { ComponentProps } from 'react'
import { View } from 'react-native'
import Animated, { LayoutAnimationConfig } from 'react-native-reanimated'

import type { Caller } from '@/api/client'
import { transcribeRecording } from '@/api/uploads'
import type { useCoworkerChat } from '@/chat/useCoworkerChat'
import type { KeptVoiceDraft } from '@/chat/useVoiceDrafts'
import { FADE_IN, FADE_OUT, RISE_IN_BLOCK, layoutTransition } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

import type { ChatCoworker } from './ConversationPane'
import { ConversationSkeleton } from './ConversationSkeleton'
import { ErrorCard, type useErrorCardActions } from './ErrorCard'
import { HitlBlock, UnknownCallBlock } from './hitl/HitlBlock'
import type { AwaitedApprover } from './hitl/registry'
import { LimitPauseDivider } from './LimitPauseDivider'
import { NewThreadPullHint } from './pull-new-thread/NewThreadPullHint'
import { RunStatus } from './RunStatus'
import { ChatScreen } from './screen/ChatScreen'
import type { useScreenInThread } from './screen/useScreenInThread'
import { useRowsFolding } from './threads/row-fold'
import { Transcript } from './Transcript'
import type { useTranscriptWindow } from './transcript-window'
import type { UploadAttachment } from './useAttachmentTransfers'
import type { useThreadScroll } from './useThreadScroll'
import { VoiceDraftMessage, type VoiceDraftActions } from './VoiceDraftMessage'

type ConversationTranscriptProps = {
    chat: ReturnType<typeof useCoworkerChat>
    coworker: ChatCoworker
    transcript: Omit<ComponentProps<typeof Transcript>, 'from' | 'to'>
    shown: ReturnType<typeof useTranscriptWindow>
    loadingOlder: boolean
    thread: ReturnType<typeof useThreadScroll>
    liveScreen: ReturnType<typeof useScreenInThread>
    takeover: ComponentProps<typeof ChatScreen>['takeover']
    // A takeover asked on the screen it is about, not in a block of its own.
    takeoverPending: PendingHitl | null
    onTakeControl: () => void
    pending: PendingHitl | null
    awaitedApprover: AwaitedApprover
    unknownCall: ComponentProps<typeof UnknownCallBlock>['call'] | null
    webUrl: string
    caller: Caller | null
    // Undefined where the machine takes no file.
    upload: UploadAttachment | undefined
    onAnswer: (text: string, toolCallId: string) => void
    onDismiss: (toolCallId: string) => void
    shownError: string | null
    // When the run, paused on its plan or waiting for its endpoint, carries on: the line stands for the error.
    pausedUntil: string | null
    errorActions: ReturnType<typeof useErrorCardActions>
    phase: ComponentProps<typeof RunStatus>['phase']
    // How far the pull that opens a new thread has gone, null where there is none to open.
    newThreadPull: ComponentProps<typeof NewThreadPullHint>['progress'] | null
    // What was spoken here and has not left yet, always at the end.
    voiceDrafts: KeptVoiceDraft[]
    voiceDraftActions: VoiceDraftActions
}

// What scrolls in a conversation once its history is in: the messages, then what the run waits on, the
// live screen, the error and the run's status.
// The transcript a conversation opens on is already there; the first bubble of a new conversation, sent as
// the list appears, still rises.
export function ConversationTranscript({ chat, coworker, transcript, shown, loadingOlder, thread, liveScreen, takeover, takeoverPending, onTakeControl, pending, awaitedApprover, unknownCall, webUrl, caller, upload, onAnswer, onDismiss, shownError, pausedUntil, errorActions, phase, newThreadPull, voiceDrafts, voiceDraftActions }: ConversationTranscriptProps) {
    const { blockRef, measureBlock } = thread
    const rowsFolding = useRowsFolding(transcript.threadRows)
    return (
        <LayoutAnimationConfig skipEntering={!chat.busy}>
            {loadingOlder && !shown.hasEarlier && (
                <View style={{ marginBottom: spacing.xl }}>
                    <ConversationSkeleton />
                </View>
            )}
            {shown.earlier.map(range => (
                <View key={range.key} style={{ gap: spacing.xl, marginBottom: spacing.xl }}>
                    <Transcript {...transcript} from={range.from} to={range.to} />
                </View>
            ))}
            <Animated.View key="recent" layout={rowsFolding ? undefined : layoutTransition} style={{ gap: spacing.xl }} onLayout={event => liveScreen.onThreadTop(event.nativeEvent.layout.y)}>
                {shown.recent ? <Transcript {...transcript} from={shown.recent.from} to={shown.recent.to} /> : transcript.threadRows.leading.length > 0 && <Transcript {...transcript} from={0} to={0} />}
                {pending && !takeoverPending && (
                    <Animated.View key={pending.toolCallId} ref={blockRef} entering={RISE_IN_BLOCK} onLayout={event => measureBlock(event.nativeEvent.layout.height, pending.toolCallId)}>
                        <HitlBlock
                            pending={pending}
                            conversation={{ sessionId: chat.sessionId, scope: coworker.kind === 'foreman' ? 'foreman' : 'agent' }}
                            agentId={coworker.id}
                            coworkerName={coworker.name}
                            webUrl={webUrl}
                            awaitedApprover={awaitedApprover}
                            upload={upload}
                            transcribe={caller ? uri => transcribeRecording(caller, uri) : undefined}
                            onAnswer={text => onAnswer(text, pending.toolCallId)}
                            onDismiss={() => onDismiss(pending.toolCallId)}
                        />
                    </Animated.View>
                )}
                {liveScreen.inThread && (
                    <Animated.View ref={takeoverPending ? blockRef : undefined}
                        entering={RISE_IN_BLOCK}
                        onLayout={event => {
                            const { y, height } = event.nativeEvent.layout
                            liveScreen.onBox({ y, height })
                            if (takeoverPending) measureBlock(height, takeoverPending.toolCallId)
                        }}
                    >
                        <ChatScreen status={liveScreen.screen.status} uri={liveScreen.screen.uri} onMessage={liveScreen.screen.onMessage} attachWebView={liveScreen.screen.attachWebView} site={screenSite(chat.messages, takeoverPending ? (pendingTakeover(takeoverPending.input).url ?? null) : null)} takeover={takeover} onTakeControl={onTakeControl} />
                    </Animated.View>
                )}
                {unknownCall && <UnknownCallBlock call={unknownCall} coworkerName={coworker.name} webUrl={webUrl} />}
                {pausedUntil ? <LimitPauseDivider message={shownError ?? undefined} resumesAt={pausedUntil} onSwitchModel={errorActions.onSwitchModel} /> : shownError !== null && <ErrorCard message={shownError} onRetry={chat.retryError} {...errorActions} />}
                {transcript.coworkerBelow && <Animated.View entering={FADE_IN} exiting={FADE_OUT} layout={layoutTransition}><RunStatus coworker={coworker} phase={phase} /></Animated.View>}
                {voiceDrafts.map(draft => (
                    <VoiceDraftMessage key={draft.id} draft={draft} {...voiceDraftActions} />
                ))}
                {newThreadPull && <NewThreadPullHint progress={newThreadPull} />}
            </Animated.View>
        </LayoutAnimationConfig>
    )
}
