import type { KitTranslator } from '../kit-translator'
import type { InboxEntry } from './types'

const SENTENCE_STATUSES = ['awaiting_question', 'awaiting_approval', 'awaiting_connector', 'waiting_human', 'awaiting_ack', 'error', 'done'] as const
type SentenceStatus = (typeof SENTENCE_STATUSES)[number]

export function statusSentence(item: InboxEntry, t: KitTranslator): string {
    const status: SentenceStatus = (SENTENCE_STATUSES as readonly string[]).includes(item.status) ? (item.status as SentenceStatus) : 'waiting_human'
    return t(`inbox.sentences.${status}`, { agent: item.agentName })
}
