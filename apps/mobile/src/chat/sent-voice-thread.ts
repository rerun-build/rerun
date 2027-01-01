import { FOREMAN_AGENT_ID, isVoiceDraftInThread, mayOpenOnVoiceDraft, MESSAGE_PAGE_MAX_TURNS, THREAD_PAGE_SIZE, type KeptVoice } from '@rerun/contracts'

import { fetchConversationPage, fetchGeneralThreads } from '@/api/chat'
import type { Caller } from '@/api/client'
import { fetchForemanConversations } from '@/api/foreman'

const READ_LIMIT_MS = 30_000

async function search(caller: Caller, agentId: string, voice: KeptVoice): Promise<string | null> {
    const threads = agentId === FOREMAN_AGENT_ID ? await fetchForemanConversations(caller, { limit: THREAD_PAGE_SIZE }) : (await fetchGeneralThreads(caller, agentId)).threads
    for (const { id, firstMessage } of threads) {
        if (!id || !mayOpenOnVoiceDraft(voice, firstMessage)) continue
        const { messages } = await fetchConversationPage(caller, id, { turns: MESSAGE_PAGE_MAX_TURNS })
        if (isVoiceDraftInThread(voice, messages)) return id
    }
    return null
}

/**
 * The thread an earlier try opened with that recording: the app closed before the new conversation learned
 * its name. Throws when it cannot tell, for sending then could say the same thing twice.
 */
export async function findSentVoiceThread(caller: Caller, agentId: string, voice: KeptVoice): Promise<string | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const tooLong = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('threads not read in time')), READ_LIMIT_MS)
    })
    try {
        return await Promise.race([search(caller, agentId, voice), tooLong])
    } finally {
        clearTimeout(timer)
    }
}
