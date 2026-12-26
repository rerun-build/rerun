import type { TelegramMessage } from './events'

// Telegram sends an album (several photos or files sent at once) as one update per item, within a
// moment of each other, and never as a whole again. Long enough for the last item of an album to land.
export const ALBUM_WINDOW_MS = 2_000

// Held in this process only, like nothing about a conversation is kept in the database: a second
// instance of the hub would at worst take its share of an album as a turn of its own.
const albums = new Map<string, TelegramMessage[]>()

/**
 * The whole album, to the item that arrived first, once the window is over; null to every other item,
 * which that first one carries. `key` names the album: the bot's connection and the media group.
 */
export async function gatherAlbum(key: string, message: TelegramMessage, windowMs = ALBUM_WINDOW_MS): Promise<TelegramMessage[] | null> {
    const gathering = albums.get(key)
    if (gathering) {
        gathering.push(message)
        return null
    }
    const items = [message]
    albums.set(key, items)
    await new Promise(resolve => setTimeout(resolve, windowMs))
    albums.delete(key)
    return items.sort((a, b) => a.message_id - b.message_id)
}
