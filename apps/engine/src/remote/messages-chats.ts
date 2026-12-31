import { REMOTE_PROTOCOL_MESSAGES, type MessagesChats, type MessagesChatsState } from '@rerun/contracts'
import { RemoteCallError, type RemoteConnection } from './connection.js'
import { liveConnection } from './registry.js'

const CHATS_TIMEOUT_MS = 12_000

// Why the messages of a computer cannot be heard now; null when they can.
export function messagesBlockedBy(connection: RemoteConnection | null): Exclude<MessagesChatsState, 'ready' | 'permission'> | null {
    if (!connection) return 'offline'
    if (connection.paused) return 'paused'
    if (connection.protocol < REMOTE_PROTOCOL_MESSAGES) return 'update'
    return connection.apps.includes('messages') ? null : 'off'
}

// The conversations of a linked Mac, for the person choosing which ones start a coworker.
export async function messagesChats(computerId: string): Promise<MessagesChats> {
    const connection = liveConnection(computerId)
    const blocked = messagesBlockedBy(connection)
    if (blocked || !connection) return { state: blocked ?? 'offline', chats: [] }
    try {
        const { chats } = await connection.call('apps.chats', {}, { timeoutMs: CHATS_TIMEOUT_MS })
        return { state: 'ready', chats }
    } catch (err) {
        if (!(err instanceof RemoteCallError)) throw err
        if (err.code === 'disconnected') return { state: 'offline', chats: [] }
        if (err.code === 'permission') return { state: 'permission', chats: [] }
        throw err
    }
}
