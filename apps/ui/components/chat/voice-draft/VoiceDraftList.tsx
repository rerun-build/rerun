import type { VoiceDrafts } from '@/hooks/useVoiceDrafts'

import { VoiceDraftMessage } from './VoiceDraftMessage'

export type VoiceDraftListProps = Pick<VoiceDrafts, 'drafts' | 'discard'> & { send?: VoiceDrafts['send'] }

/** At the end of the conversation, whatever is said after them: a message still here has not been heard. */
export function VoiceDraftList({ drafts, send, discard }: VoiceDraftListProps) {
    return drafts.map(draft => <VoiceDraftMessage key={draft.id} draft={draft} onSend={send && (() => send(draft.id))} onDiscard={() => discard(draft.id)} />)
}
