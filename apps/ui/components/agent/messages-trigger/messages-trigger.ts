import { MESSAGES_TRIGGER_MAX_CHATS, type MacMessagesChat, type MessagesChat, type MessagesChatsState, type MessagesTrigger } from '@rerun/contracts'

// `unlinked`: the Mac of the trigger left the workspace. `failed`: what it answers could not be read.
type MessagesMacStatus = MessagesChatsState | 'loading' | 'failed' | 'unlinked'
// A linked Mac, and whether its Messages can wake a coworker right now.
export type MessagesMac = { id: string; name: string; status: MessagesMacStatus }

// `chats`: null for any new message, the ones of people never seen before included.
export type MessagesTriggerDraft = { macId: string; chats: string[] | null; prompt: string }

export const withChat = (chats: string[] | null, id: string): string[] => (chats?.includes(id) ? chats.filter(other => other !== id) : [...(chats ?? []), id])

// The conversations of the Mac, and the ones already chosen that it no longer lists.
export const chatsToOffer = (chosen: MessagesChat[], listed: MacMessagesChat[]): MacMessagesChat[] => [...chosen.filter(chat => !listed.some(other => other.id === chat.id)), ...listed]

export const isComplete = (draft: MessagesTriggerDraft) => draft.prompt.trim() !== '' && (draft.chats === null || (draft.chats.length > 0 && draft.chats.length <= MESSAGES_TRIGGER_MAX_CHATS))

export function messagesOf(draft: MessagesTriggerDraft, chats: MacMessagesChat[]): MessagesTrigger {
    const chosen = draft.chats && chats.filter(chat => draft.chats?.includes(chat.id)).map(({ id, name, group }) => ({ id, name, group }))
    return { computerId: draft.macId, chats: chosen }
}
