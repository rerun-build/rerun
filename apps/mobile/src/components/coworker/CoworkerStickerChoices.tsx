import { COWORKER_STICKER_SIZE, STICKER_PICTURE_MAX_CHARS, type CoworkerSticker, type StickerIconPage } from '@rerun/contracts'
import { File } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Image, View } from 'react-native'
import { SvgXml } from 'react-native-svg'
import { useTranslations } from 'use-intl'

import { EmojiPicker } from '@/components/coworker/EmojiPicker'
import { ChoiceGrid, ChoiceSearch, NoChoice, type GridItem } from '@/components/coworker/choice-grid'
import { SkeletonCells } from '@/components/coworker/look-cells'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

type Source = 'icons' | 'emoji' | 'picture'

const COLUMNS = 6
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

function IconGlyph({ svg, size }: { svg: string; size: number }) {
    const theme = useTheme()
    return <SvgXml xml={svg.replaceAll('currentColor', theme.foreground)} width={size} height={size} />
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
            <ChoiceSearch value={query} onChange={setQuery} placeholder={t('searchIcons')} />
            {list.failed && listed.length === 0 ? (
                <Button label={t('tryAgain')} variant="secondary" size="sm" onPress={() => load(search, 0)} />
            ) : listed.length === 0 && (list.loading || list.query !== search) ? (
                <SkeletonCells columns={COLUMNS} count={SKELETON_CELLS} />
            ) : search && listed.length === 0 ? (
                <NoChoice query={search} />
            ) : (
                <ChoiceGrid items={items} columns={COLUMNS} disabled={disabled} />
            )}
        </View>
    )
}

function EmojiChoices({ sticker, onPick, more, disabled }: StickerChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    const none = useNone(sticker, onPick)
    return <EmojiPicker selected={sticker?.kind === 'emoji' ? sticker.emoji : null} onPick={emoji => onPick({ kind: 'emoji', emoji })} more={more} columns={COLUMNS} leading={{ title: t('sticker'), items: [none] }} disabled={disabled} />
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
