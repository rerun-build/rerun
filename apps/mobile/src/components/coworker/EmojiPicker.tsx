import { firstEmoji, matchesEveryWord, STICKER_EMOJI_COUNT, stickerEmojiCategories, type StickerEmojiCategory } from '@rerun/contracts'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { ChoiceGrid, ChoiceSearch, NoChoice, type GridItem } from '@/components/coworker/choice-grid'
import { ChoicesTitle, SkeletonCells } from '@/components/coworker/look-cells'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// Drawn a page at a time as the sheet scrolls, as on the web: the whole set at once would stall it.
const EMOJI_PAGE = 120
const SKELETON_CELLS = 24

let emojiCatalog: Promise<StickerEmojiCategory[]> | null = null

// The emoji and their names, read the first time the tab opens.
function loadEmoji(): Promise<StickerEmojiCategory[]> {
    emojiCatalog ??= import('emojibase-data/en/data.json')
        .then(({ default: data }) => stickerEmojiCategories(data))
        .catch(error => {
            emojiCatalog = null
            throw error
        })
    return emojiCatalog
}

export function EmojiGlyph({ emoji, size }: { emoji: string; size: number }) {
    const theme = useTheme()
    return <Text style={{ fontSize: size * 0.5, color: theme.foreground }}>{emoji}</Text>
}

type EmojiPickerProps = {
    // The emoji ringed as the one chosen.
    selected: string | null
    onPick: (emoji: string) => void
    // Grows each time the sheet scrolls near its end: the next page shows.
    more: number
    columns: number
    // What comes before the catalog while nothing is searched: a sticker's None, the reactions used last.
    leading?: { title: string; items: GridItem[] }
    disabled?: boolean
}

// Every emoji, by category, with a search by name; an emoji typed in the search can be picked as it is.
export function EmojiPicker({ selected, onPick, more, columns, leading, disabled }: EmojiPickerProps) {
    const t = useTranslations('mobileCoworker.look')
    const [query, setQuery] = useState('')
    const [categories, setCategories] = useState<StickerEmojiCategory[] | null>(null)
    // Each time the sheet nears its end shows one more page, counted from the search typed.
    const [start, setStart] = useState({ search: '', more })
    const search = query.trim()
    const typed = firstEmoji(query)

    useEffect(() => {
        let current = true
        loadEmoji().then(loaded => current && setCategories(loaded), () => {})
        return () => {
            current = false
        }
    }, [])
    if (start.search !== search) setStart({ search, more })
    const shownCount = EMOJI_PAGE * (1 + more - start.more)

    const itemOf = (emoji: string, label: string): GridItem => ({ key: `emoji-${emoji}`, label, selected: selected === emoji, onPress: () => onPick(emoji), content: size => <EmojiGlyph emoji={emoji} size={size} /> })

    const groups: { title: string; items: GridItem[] }[] = []
    let budget = shownCount
    if (typed) groups.push({ title: t('typedEmoji'), items: [itemOf(typed, typed)] })
    // While the list is on its way, an emoji typed can already be worn.
    if (categories && search) {
        const found = categories.flatMap(category => category.emoji).filter(entry => matchesEveryWord(entry.words, search))
        if (found.length > 0) groups.push({ title: t('emoji'), items: found.slice(0, budget).map(entry => itemOf(entry.emoji, entry.label)) })
    } else if (categories) {
        if (leading && leading.items.length > 0) groups.push(leading)
        for (const category of categories) {
            if (budget <= 0) break
            groups.push({ title: t(`emojiCategories.${category.id}`), items: category.emoji.slice(0, budget).map(entry => itemOf(entry.emoji, entry.label)) })
            budget -= category.emoji.length
        }
    }

    return (
        <View style={{ gap: spacing.md }}>
            <ChoiceSearch value={query} onChange={setQuery} placeholder={t('searchEmoji', { count: STICKER_EMOJI_COUNT })} />
            {!categories && !typed ? (
                <SkeletonCells columns={columns} count={SKELETON_CELLS} />
            ) : groups.length === 0 ? (
                <NoChoice query={search} />
            ) : (
                groups.map((group, index) => (
                    <View key={`${group.title}-${index}`} style={{ gap: spacing.sm }}>
                        {index > 0 || search || typed ? <ChoicesTitle>{group.title}</ChoicesTitle> : null}
                        <ChoiceGrid items={group.items} columns={columns} disabled={disabled} />
                    </View>
                ))
            )}
        </View>
    )
}

