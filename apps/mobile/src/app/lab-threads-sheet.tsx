import { router, useLocalSearchParams } from 'expo-router'

import { ThreadsSheetView } from '@/components/chat/threads/ThreadsSheetView'
import { SheetChrome } from '@/components/layout/SheetChrome'
import { GENERAL_THREADS } from '@/mocks/threads'

import { openLabThread } from './lab-threads'

// Dev only: the sheet of a coworker's threads over the mock threads of Pulse.
//   /lab-threads-sheet?threads=none&state=loading   threads=none: no thread yet; state=loading: the list not read yet
export default function LabThreadsSheet() {
    const params = useLocalSearchParams<{ threads?: string; state?: string }>()
    const threads = params.threads === 'none' || params.state === 'loading' ? [] : GENERAL_THREADS
    const go = (id: string) => {
        router.back()
        openLabThread({ id, title: threads.find(thread => thread.id === id)?.title ?? '' })
    }
    return (
        <>
            <ThreadsSheetView name="Pulse" threads={threads} loaded={params.state !== 'loading'} olderLeft={params.threads !== 'none'} loadingOlder={false} onLoadOlder={() => {}} onOpen={go} onNew={() => go('new')} onClose={() => router.back()} />
            <SheetChrome />
        </>
    )
}
