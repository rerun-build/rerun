import { isVoiceDraftInThread, mayOpenOnVoiceDraft, MESSAGE_PAGE_MAX_TURNS, type KeptVoice, type ThreadRow } from '@rerun/contracts'

import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { fetchSessionTail } from '@/lib/chat/session-snapshot'
import { withinReadLimit } from '@/lib/reads/time-limit'

/**
 * The thread an earlier try opened with that recording: the page closed before the new conversation learned
 * its name. Throws when it cannot tell, for sending then could say the same thing twice.
 */
export async function findSentVoiceThread(agentId: string, voice: KeptVoice): Promise<ThreadRow | null> {
    const page = await readBootPartFor('agentThreads', agentId)
    if (!page) throw new Error('threads not read')
    for (const thread of page.threads.filter(({ firstMessage }) => mayOpenOnVoiceDraft(voice, firstMessage))) {
        const tail = await withinReadLimit(signal => fetchSessionTail(thread.id, null, MESSAGE_PAGE_MAX_TURNS, signal))
        if (!tail) throw new Error('thread not read')
        if (isVoiceDraftInThread(voice, tail.messages)) return thread
    }
    return null
}
