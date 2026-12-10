import { stickerEmojiCategories, type StickerEmojiCategory } from '@rerun/contracts'

let categories: Promise<StickerEmojiCategory[]> | null = null

// Every emoji with its English name and tags, by category, loaded once when the picker first shows
// them, and again after a failure.
export function loadStickerEmoji(): Promise<StickerEmojiCategory[]> {
    categories ??= import('emojibase-data/en/data.json')
        .then(({ default: data }) => stickerEmojiCategories(data))
        .catch(error => {
            categories = null
            throw error
        })
    return categories
}
