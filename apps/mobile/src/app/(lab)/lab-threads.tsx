import { threadsByMessage } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'
import { Fragment, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useMessageTimes } from '@/chat/useMessageTimes'
import { CHAT_HEADER_HEIGHT, ChatHeader } from '@/components/chat/ChatHeader'
import { Composer } from '@/components/chat/Composer'
import { MessageView } from '@/components/chat/MessageView'
import { waitingThreadCount, type ThreadItem } from '@/components/chat/threads/general-threads'
import { ThreadBranch } from '@/components/chat/threads/ThreadBranch'
import { TimedTurns } from '@/components/chat/TimedTurns'
import { CHAT_COLUMN_MAX_WIDTH } from '@/components/layout/split'
import { ProgressiveBlur } from '@/components/ui/ProgressiveBlur'
import { coworkers } from '@/mocks/data'
import { GENERAL_MESSAGES, GENERAL_THREADS } from '@/mocks/threads'
import { ThemeScope, useTheme } from '@/theme/theme'
import { spacing, type ColorScheme } from '@/theme/tokens'

import type { LabState } from './lab-foreman'

// Dev only: a coworker's General with its threads hanging between the messages. A tap on a thread
// pushes it on top, as in the app; the header's threads button opens the sheet of all of them.
//   /lab-threads?scheme=dark&general=empty&threads=none
//   general=empty: General has no message yet, its threads lead. threads=none: General alone, no thread yet.
const THREAD_STATES: Record<string, LabState> = { 'th-week': 'running', 'th-approval': 'approval' }

export const openLabThread = (thread: Pick<ThreadItem, 'id' | 'title'>) => router.push({ pathname: '/lab-chat', params: thread.id === 'new' ? { thread: 'new', state: 'empty' } : { thread: '1', title: thread.title, state: THREAD_STATES[thread.id] ?? 'conversation' } })

function GeneralPane({ empty, threads, coworkerName, topInset, onOpenThread }: { empty: boolean; threads: ThreadItem[]; coworkerName: string; topInset: number; onOpenThread: (thread: ThreadItem) => void }) {
    const insets = useSafeAreaInsets()
    const [draft, setDraft] = useState('')
    const [footerHeight, setFooterHeight] = useState(0)
    const scroll = useRef<ScrollViewInstance>(null)
    const messages = empty ? [] : GENERAL_MESSAGES
    const { leading, after } = threadsByMessage(useMessageTimes(messages), threads)
    const branch = (thread: ThreadItem) => <ThreadBranch key={thread.id} thread={thread} onOpen={() => onOpenThread(thread)} />
    return (
        <View style={{ flex: 1, paddingBottom: insets.bottom, justifyContent: 'flex-end' }}>
            <ScrollView ref={scroll} style={StyleSheet.absoluteFill} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })} contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', paddingTop: topInset, paddingBottom: footerHeight + insets.bottom + 32, paddingHorizontal: spacing.xl - 4 }}>
                <View style={{ gap: spacing.xl, width: '100%', maxWidth: CHAT_COLUMN_MAX_WIDTH, alignSelf: 'center' }}>
                    {leading.map(branch)}
                    <TimedTurns
                        messages={messages}
                        authorOf={() => undefined}
                        renderMessage={(item, index, stamp) => (
                            <Fragment key={item.id}>
                                <MessageView message={item} isLastAssistant={false} running={false} agentId="agent-pulse" fileOwner={null} coworkerName={coworkerName} hiddenCallId={null} stamp={stamp} />
                                {after.get(index)?.map(branch)}
                            </Fragment>
                        )}
                    />
                </View>
            </ScrollView>
            <ProgressiveBlur height={footerHeight + insets.bottom + 32} veiled={false} />
            <View onLayout={event => setFooterHeight(event.nativeEvent.layout.height)} style={{ paddingTop: spacing.sm, paddingHorizontal: spacing.md, width: '100%', maxWidth: CHAT_COLUMN_MAX_WIDTH + 2 * spacing.md, alignSelf: 'center' }}>
                <Composer value={draft} onChangeText={setDraft} onSend={() => {}} onStop={() => {}} running={false} placeholder={`Message ${coworkerName}`} />
            </View>
        </View>
    )
}

function ThreadsLab({ empty, threads }: { empty: boolean; threads: ThreadItem[] }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const coworker = coworkers.find(candidate => candidate.id === 'agent-pulse')!
    const topInset = insets.top + CHAT_HEADER_HEIGHT + spacing.lg
    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <GeneralPane empty={empty} threads={threads} coworkerName={coworker.name} topInset={topInset} onOpenThread={openLabThread} />
            <ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} onBack={() => router.back()} onOpenDetails={() => router.push('/lab-coworker')} threads={{ waiting: waitingThreadCount(threads), onOpen: () => router.push({ pathname: '/lab-threads-sheet', params: { threads: threads.length === 0 ? 'none' : 'all' } }) }} />
        </View>
    )
}

export default function LabThreads() {
    const params = useLocalSearchParams<{ scheme?: ColorScheme; general?: string; threads?: string }>()
    const scheme: ColorScheme = params.scheme === 'dark' ? 'dark' : 'light'
    return (
        <ThemeScope scheme={scheme}>
            <ThreadsLab key={params.threads ?? 'all'} empty={params.general === 'empty'} threads={params.threads === 'none' ? [] : GENERAL_THREADS} />
        </ThemeScope>
    )
}
