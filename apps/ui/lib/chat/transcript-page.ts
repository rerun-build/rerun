import { ENGINE_MESSAGE_ID_PREFIX, engineMessageIdOf, MESSAGE_PAGE_MAX_TURNS, MESSAGE_PAGE_TURNS } from '@rerun/contracts'

import { transformEngineMessages } from '@/lib/chat/engine-history'
import type { TranscriptPage, TranscriptTail } from '@/lib/chat/session-snapshot'
import { EMPTY_MESSAGE_PAGE, type EngineMessagePage, type MessagePageQuery } from '@/lib/engine/message-page'

// A page of the engine as the chat holds it: message ids, the cursor included, are the chat's
// (`engine-<row id>`).
export function transcriptPageOf(page: EngineMessagePage): TranscriptPage {
    const reactions = page.reactions && Object.fromEntries(Object.entries(page.reactions).map(([id, held]) => [`${ENGINE_MESSAGE_ID_PREFIX}${id}`, held]))
    return { messages: transformEngineMessages(page.messages), olderCursor: page.olderCursor ? `${ENGINE_MESSAGE_ID_PREFIX}${page.olderCursor}` : null, ...(reactions && { reactions }) }
}

// The `turns` of a tail read, which a chat with no message of the engine sends to be covered whole:
// the default page, unless it asked for a valid number of turns.
export function tailTurnsOf(params: URLSearchParams): number {
    const turns = Number(params.get('turns'))
    return Number.isInteger(turns) && turns >= 1 && turns <= MESSAGE_PAGE_MAX_TURNS ? turns : MESSAGE_PAGE_TURNS
}

// What a conversation on screen reads once a run moved it: `from` its last message of the user on.
// When that message went (deleted, edited) or the chat holds none yet, the last turns, for the chat to
// start over from.
export async function readTranscriptTail(readPage: (query: MessagePageQuery) => Promise<EngineMessagePage | null>, from: string | null, turns: number): Promise<TranscriptTail> {
    const engineFrom = from ? engineMessageIdOf(from) : null
    const fromPage = engineFrom ? await readPage({ from: engineFrom }) : null
    if (fromPage) return { ...transcriptPageOf(fromPage), from }
    return { ...transcriptPageOf((await readPage({ turns })) ?? EMPTY_MESSAGE_PAGE), from: null }
}
