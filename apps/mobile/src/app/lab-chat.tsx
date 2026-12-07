import { router, useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { CHAT_HEADER_HEIGHT, ChatHeader } from '@/components/chat/ChatHeader'
import { coworkers, FOREMAN_ID } from '@/mocks/data'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import { MockPane, type LabState } from './lab-foreman'

// Dev only: one screen of a coworker over mock messages, its General or one of its threads.
//   /lab-chat?thread=1&title=Q4&state=loading&coworker=foreman   thread: 1 for a thread, new for a new one,
//   left out for General; title: the thread's; state: what the conversation shows, loading also leaving the thread
//   unnamed; coworker: whose chat, Pulse when left out; probe=1: the keyboard heights the pane is lifted by
const THREAD_TITLE = 'LinkedIn post on pricing'

export default function ChatLab() {
    const params = useLocalSearchParams<{ thread?: string; title?: string; state?: LabState; coworker?: string; probe?: string }>()
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const coworker = coworkers.find(candidate => candidate.id === (params.coworker === FOREMAN_ID ? FOREMAN_ID : 'agent-pulse'))!
    const state = params.state ?? 'conversation'
    const conversation = params.thread ? { kind: 'thread' as const, title: params.thread === 'new' ? null : (params.title ?? THREAD_TITLE), loading: state === 'loading' } : { kind: 'general' as const }
    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <MockPane state={state} topInset={insets.top + CHAT_HEADER_HEIGHT + spacing.lg} seeThrough={false} coworkerName={coworker.name} probe={params.probe === '1'} />
            <ChatHeader
                coworker={coworker}
                conversation={conversation}
                running={state === 'running' || state === 'streaming'}
                onBack={() => router.back()}
                onOpenDetails={() => router.push('/lab-coworker')}
                threads={params.thread ? undefined : { waiting: 2, onOpen: () => router.push('/lab-threads-sheet') }}
                onRenameSession={params.thread && params.thread !== 'new' ? () => {} : undefined}
                onArchiveSession={params.thread && params.thread !== 'new' ? () => {} : undefined}
                onDeleteSession={params.thread && params.thread !== 'new' ? () => {} : undefined}
            />
        </View>
    )
}
