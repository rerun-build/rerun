import { COWORKER_STICKER_SIZE, firstEmoji, matchesEveryWord, STICKER_EMOJI_COUNT, STICKER_PICTURE_MAX_CHARS, stickerEmojiCategories, type CoworkerSticker, type StickerEmojiCategory, type StickerIconPage } from '@rerun/contracts'
import { File } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Image, Text, TextInput, View } from 'react-native'
import { SvgXml } from 'react-native-svg'
import { useTranslations } from 'use-intl'

import { Cell, Cells, ChoicesTitle, SkeletonCells } from '@/components/coworker/look-cells'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

type Source = 'icons' | 'emoji' | 'picture'

const COLUMNS = 6
// Drawn a page at a time as the sheet scrolls, as on the web: the whole set at once would stall it.
const EMOJI_PAGE = 120
const SKELETON_CELLS = 24
const SEARCH_DELAY_MS = 250

type StickerChoicesProps = {
    sticker: CoworkerSticker | undefined
    // The SVG of every icon already drawn, the one worn included.
    iconSvgs: ReadonlyMap<string, string>
    onPick: (sticker: CoworkerSticker | null, iconSvg?: string) => void
    listIcons: (q: string, offset: number) => Promise<StickerIconPage>
    shrinkPicture: (base64: string) => Promise<CoworkerSticker>
    // Grows each time the sheet scrolls near its end: the next page shows.
    more: number
    disabled?: boolean
}

function useSearch(query: string): string {
    const [settled, setSettled] = useState(query)
    useEffect(() => {
        const timer = setTimeout(() => setSettled(query.trim()), SEARCH_DELAY_MS)
        return () => clearTimeout(timer)
    }, [query])
    return settled
}

function SearchField({ value, onChange, placeholder }: { value: string; onChange: (text: string) => void; placeholder: string }) {
    const theme = useTheme()
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 40, paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: theme.muted }}>
            <Icon name="search" size={15} color={theme.mutedForeground} />
            <TextInput testID="sticker-search" value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={theme.mutedForeground} autoCorrect={false} autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing" style={{ flex: 1, fontFamily: fonts.regular, fontSize: 16, color: theme.foreground }} />
        </View>
    )
}

function Nothing({ query }: { query: string }) {
    const t = useTranslations('mobileCoworker.look')
    return (
        <AppText variant="footnote" tone="muted" style={{ textAlign: 'center', paddingVertical: spacing.lg }}>
            {t('stickerNothing', { query })}
        </AppText>
    )
}

type GridItem = { key: string; label: string; selected: boolean; onPress: () => void; content: (size: number) => ReactNode }

function Grid({ items, disabled }: { items: GridItem[]; disabled?: boolean }) {
    return (
        <Cells
            items={items}
            columns={COLUMNS}
            cellOf={(item, size) => (
                <Cell key={item.key} testID={`sticker-${item.key}`} size={size} label={item.label} selected={item.selected} disabled={disabled} onPress={item.onPress}>
                    {item.content(size)}
                </Cell>
            )}
        />
    )
}

function IconGlyph({ svg, size }: { svg: string; size: number }) {
    const theme = useTheme()
    return <SvgXml xml={svg.replaceAll('currentColor', theme.foreground)} width={size} height={size} />
}

function EmojiGlyph({ emoji, size }: { emoji: string; size: number }) {
    const theme = useTheme()
    return <Text style={{ fontSize: size * 0.5, color: theme.foreground }}>{emoji}</Text>
}

function useNone(sticker: CoworkerSticker | undefined, onPick: StickerChoicesProps['onPick']): GridItem {
    const t = useTranslations('mobileCoworker.look')
    return {
        key: 'none',
        label: t('noSticker'),
        selected: !sticker,
        onPress: () => onPick(null),
        content: () => (
            <AppText variant="caption" tone="muted">
                {t('none')}
            </AppText>
        ),
    }
}

type IconList = { query: string; icons: StickerIconPage['icons']; total: number; loading: boolean; failed: boolean }

function IconChoices({ sticker, iconSvgs, onPick, listIcons, more, disabled }: StickerChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    const [query, setQuery] = useState('')
    const search = useSearch(query)
    const [list, setList] = useState<IconList>({ query: '', icons: [], total: 0, loading: true, failed: false })
    const asked = useRef('')
    const none = useNone(sticker, onPick)

    const load = (q: string, offset: number) => {
        const key = `${q}:${offset}`
        if (asked.current === key) return
        asked.current = key
        setList(current => ({ ...current, loading: true, failed: false }))
        // A page of a search typed over since is dropped, its failure too.
        listIcons(q, offset)
            .then(page => {
                if (asked.current !== key) return
                setList(current => ({ query: q, icons: offset === 0 || current.query !== q ? page.icons : [...current.icons, ...page.icons], total: page.total, loading: false, failed: false }))
            })
            .catch(() => {
                if (asked.current !== key) return
                asked.current = ''
                setList(current => ({ ...current, loading: false, failed: true }))
            })
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new search starts over from its first page
    useEffect(() => load(search, 0), [search])
    useEffect(() => {
        if (more > 0 && list.query === search && !list.loading && list.icons.length < list.total) load(search, list.icons.length)
        // eslint-disable-next-line react-hooks/exhaustive-deps -- only the sheet reaching its end asks the next page
    }, [more])

    const worn = sticker?.kind === 'icon' ? sticker.icon : null
    const wornSvg = worn ? iconSvgs.get(worn) : undefined
    const listed = list.query === search ? list.icons : []
    const wornFirst = worn && wornSvg && !search && !listed.some(icon => icon.name === worn) ? [{ name: worn, svg: wornSvg }] : []
    const items: GridItem[] = [
        ...(search ? [] : [none]),
        ...[...wornFirst, ...listed].map(({ name, svg }) => ({ key: `icon-${name}`, label: name, selected: worn === name, onPress: () => onPick({ kind: 'icon', icon: name }, svg), content: (size: number) => <IconGlyph svg={svg} size={size * 0.46} /> })),
    ]

    return (
        <View style={{ gap: spacing.md }}>
            <SearchField value={query} onChange={setQuery} placeholder={t('searchIcons')} />
            {list.failed && listed.length === 0 ? (
                <Button label={t('tryAgain')} variant="secondary" size="sm" onPress={() => load(search, 0)} />
            ) : listed.length === 0 && (list.loading || list.query !== search) ? (
                <SkeletonCells columns={COLUMNS} count={SKELETON_CELLS} />
            ) : search && listed.length === 0 ? (
                <Nothing query={search} />
            ) : (
                <Grid items={items} disabled={disabled} />
            )}
        </View>
    )
}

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

function EmojiChoices({ sticker, onPick, more, disabled }: StickerChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    const [query, setQuery] = useState('')
    const [categories, setCategories] = useState<StickerEmojiCategory[] | null>(null)
    // Each time the sheet nears its end shows one more page, counted from the search typed.
    const [start, setStart] = useState({ search: '', more })
    const none = useNone(sticker, onPick)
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

    const worn = sticker?.kind === 'emoji' ? sticker.emoji : null
    const itemOf = (emoji: string, label: string): GridItem => ({ key: `emoji-${emoji}`, label, selected: worn === emoji, onPress: () => onPick({ kind: 'emoji', emoji }), content: size => <EmojiGlyph emoji={emoji} size={size} /> })

    const groups: { title: string; items: GridItem[] }[] = []
    let budget = shownCount
    if (typed) groups.push({ title: t('typedEmoji'), items: [itemOf(typed, typed)] })
    // While the list is on its way, an emoji typed can already be worn.
    if (categories && search) {
        const found = categories.flatMap(category => category.emoji).filter(entry => matchesEveryWord(entry.words, search))
        if (found.length > 0) groups.push({ title: t('emoji'), items: found.slice(0, budget).map(entry => itemOf(entry.emoji, entry.label)) })
    } else if (categories) {
        groups.push({ title: t('sticker'), items: [none] })
        for (const category of categories) {
            if (budget <= 0) break
            groups.push({ title: t(`emojiCategories.${category.id}`), items: category.emoji.slice(0, budget).map(entry => itemOf(entry.emoji, entry.label)) })
            budget -= category.emoji.length
        }
    }

    return (
        <View style={{ gap: spacing.md }}>
            <SearchField value={query} onChange={setQuery} placeholder={t('searchEmoji', { count: STICKER_EMOJI_COUNT })} />
            {!categories && !typed ? (
                <SkeletonCells columns={COLUMNS} count={SKELETON_CELLS} />
            ) : groups.length === 0 ? (
                <Nothing query={search} />
            ) : (
                groups.map((group, index) => (
                    <View key={`${group.title}-${index}`} style={{ gap: spacing.sm }}>
                        {index > 0 || search || typed ? <ChoicesTitle>{group.title}</ChoicesTitle> : null}
                        <Grid items={group.items} disabled={disabled} />
                    </View>
                ))
            )}
        </View>
    )
}

function PictureChoices({ sticker, onPick, shrinkPicture, disabled }: StickerChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    const theme = useTheme()
    const [shrinking, setShrinking] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const worn = sticker?.kind === 'image' ? sticker.src : null

    const choose = async () => {
        setError(null)
        // Compatible hands over a JPEG instead of the library's HEIC. The file itself is read: the picker's
        // own base64 is always a JPEG, which would lose a PNG's transparency.
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible }).catch(() => null)
        const asset = result && !result.canceled ? result.assets[0] : null
        if (!asset) return
        if ((asset.fileSize ?? 0) * (4 / 3) > STICKER_PICTURE_MAX_CHARS) return setError(t('pictureTooBig'))
        setShrinking(true)
        new File(asset.uri)
            .base64()
            .then(base64 => (base64.length > STICKER_PICTURE_MAX_CHARS ? Promise.reject(new Error(t('pictureTooBig'))) : shrinkPicture(base64)))
            .then(shrunk => onPick(shrunk))
            .catch(err => setError(err instanceof Error ? err.message : t('pictureUnreadable')))
            .finally(() => setShrinking(false))
    }

    return (
        <View style={{ gap: spacing.md, alignItems: 'center' }}>
            <View style={{ width: 96, height: 96, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}>
                {worn ? <Image testID="sticker-picture" source={{ uri: worn }} style={{ width: 64, height: 64 }} resizeMode="contain" /> : <Icon name="image" size={28} color={theme.mutedForeground} />}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm }}>
                <Button label={worn ? t('replacePicture') : t('choosePicture')} symbol="image" variant="secondary" size="sm" onPress={() => void choose()} loading={shrinking} disabled={disabled} />
                {sticker && <Button label={t('remove')} variant="ghost" size="sm" onPress={() => onPick(null)} disabled={disabled || shrinking} />}
            </View>
            <AppText variant="footnote" tone={error ? 'destructive' : 'muted'} style={{ textAlign: 'center' }}>
                {error ?? t('pictureHint', { size: COWORKER_STICKER_SIZE })}
            </AppText>
        </View>
    )
}

const SOURCE_CHOICES: Record<Source, (props: StickerChoicesProps) => ReactNode> = { icons: IconChoices, emoji: EmojiChoices, picture: PictureChoices }
const SOURCE_OF: Record<CoworkerSticker['kind'], Source> = { icon: 'icons', emoji: 'emoji', image: 'picture' }

// The web's three sources of a sticker: the pack's icons, every emoji and a picture of one's own.
export function CoworkerStickerChoices(props: StickerChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    const [source, setSource] = useState<Source>(props.sticker ? SOURCE_OF[props.sticker.kind] : 'icons')
    const Chosen = SOURCE_CHOICES[source]
    return (
        <View style={{ gap: spacing.md }}>
            <SegmentedControl<Source>
                options={[
                    { value: 'icons', label: t('sources.icons') },
                    { value: 'emoji', label: t('sources.emoji') },
                    { value: 'picture', label: t('sources.picture') },
                ]}
                value={source}
                onChange={setSource}
            />
            <Chosen key={source} {...props} />
        </View>
    )
}
