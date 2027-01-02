import type { BrainPageSummary } from '@rerun/contracts'
import { useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { Keyboard, Pressable, TextInput, View, type TextStyle } from 'react-native'
import { useTranslations } from 'use-intl'

import { pageLinkOf, type Block, type BlockKind } from '@/components/brain/brain-model'
import { KeyboardDock } from '@/components/brain/BrainParts'
import { AppText } from '@/components/ui/AppText'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { Icon, type IconName } from '@/components/ui/Icon'
import { MenuItem, MenuSection, NativeMenu } from '@/components/ui/NativeMenu'
import * as Haptics from '@/lib/haptics'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

// The kinds of block the + of the bar offers, the web editor's (editor/menu-items.ts).
const KINDS: BlockKind[] = ['text', 'heading', 'subheading', 'bullet', 'number', 'todo', 'quote', 'divider', 'code']

const CONTINUES = new Set<BlockKind>(['bullet', 'number', 'todo'])

const STYLE: Partial<Record<BlockKind, TextStyle>> = {
    heading: { fontSize: 22, lineHeight: 28, fontFamily: fonts.medium },
    subheading: { fontSize: 18, lineHeight: 24, fontFamily: fonts.medium },
    code: { fontFamily: 'Menlo', fontSize: 14, lineHeight: 20 },
}

type BlockEditorProps = { blocks: Block[]; onChange: (blocks: Block[]) => void; pages: readonly BrainPageSummary[] }

// A page edited in place, one native field per block, like Notion's: return in a list item starts the
// next one, backspace in an empty block joins the one above, the bar over the keyboard turns or
// inserts a block and links a page. The fields go in the page's scroll, the bar outside it, over the
// keyboard.
export function useBlockEditor({ blocks, onChange, pages }: BlockEditorProps): { fields: ReactNode; bar: ReactNode } {
    const theme = useTheme()
    const t = useTranslations('mobileBrain.editor')
    const fields = useRef(new Map<number, ComponentRef<typeof TextInput>>())
    const selection = useRef({ start: 0, end: 0 })
    const [focused, setFocused] = useState<number | null>(blocks.length ? null : 0)
    const list = blocks.length ? blocks : [{ kind: 'text' as const, text: '' }]

    const focus = (index: number) => setTimeout(() => fields.current.get(index)?.focus(), 30)
    // The block the bar acts on: the focused one, kept inside the list once blocks above it went away.
    const target = () => Math.min(focused ?? list.length - 1, list.length - 1)
    const replace = (index: number, next: Block[]) => onChange([...list.slice(0, index), ...next, ...list.slice(index + 1)])

    const edit = (index: number, text: string) => {
        const block = list[index]
        const split = CONTINUES.has(block.kind) || block.kind === 'heading' || block.kind === 'subheading' ? text.indexOf('\n') : block.kind === 'text' ? text.indexOf('\n\n') : -1
        if (split < 0) return replace(index, [{ ...block, text }])
        const rest = text.slice(split).replace(/^\n+/, '')
        const nextKind: BlockKind = CONTINUES.has(block.kind) && block.text.trim() ? block.kind : 'text'
        if (CONTINUES.has(block.kind) && !block.text.trim() && !rest) return replace(index, [{ kind: 'text', text: '' }])
        replace(index, [{ ...block, text: text.slice(0, split) }, { kind: nextKind, text: rest, ...(nextKind === 'todo' ? { checked: false } : {}) }])
        focus(index + 1)
    }

    const removeIfEmpty = (index: number) => {
        if (list[index].text || index === 0) return
        onChange(list.filter((_, at) => at !== index))
        focus(index - 1)
    }

    const turnInto = (kind: BlockKind) => {
        const index = target()
        if (kind === 'divider') {
            replace(index, [list[index], { kind: 'divider', text: '' }, { kind: 'text', text: '' }])
            return focus(index + 2)
        }
        replace(index, [{ kind, text: list[index].text, ...(kind === 'todo' ? { checked: false } : {}) }])
        focus(index)
    }

    const linkPage = (slug: string) => {
        const index = target()
        const { start, end } = selection.current
        const text = list[index].text
        replace(index, [{ ...list[index], text: `${text.slice(0, start)}${pageLinkOf(slug)}${text.slice(end)}` }])
        focus(index)
    }

    const removeDivider = (index: number) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
        onChange(list.filter((_, at) => at !== index))
    }

    const fieldsView = (
            <View style={{ gap: spacing.sm }}>
                {list.map((block, index) =>
                    block.kind === 'divider' ? (
                        <Pressable key={index} onLongPress={() => removeDivider(index)} accessibilityLabel={t('divider')} style={{ paddingVertical: spacing.sm }}>
                            <View style={{ height: 1, backgroundColor: theme.border }} />
                        </Pressable>
                    ) : (
                        <View key={index} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
                            <Marker block={block} number={numberOf(list, index)} onToggle={() => replace(index, [{ ...block, checked: !block.checked }])} />
                            <TextInput
                                ref={field => {
                                    if (field) fields.current.set(index, field)
                                    else fields.current.delete(index)
                                }}
                                value={block.text}
                                onChangeText={text => edit(index, text)}
                                onFocus={() => setFocused(index)}
                                onSelectionChange={event => {
                                    selection.current = event.nativeEvent.selection
                                }}
                                onKeyPress={event => event.nativeEvent.key === 'Backspace' && removeIfEmpty(index)}
                                multiline
                                scrollEnabled={false}
                                placeholder={index === 0 && list.length === 1 ? t('placeholder') : undefined}
                                placeholderTextColor={theme.mutedForeground}
                                style={[{ flex: 1, padding: 0, fontFamily: fonts.regular, fontSize: 16, lineHeight: 24, color: block.kind === 'quote' ? theme.mutedForeground : theme.foreground }, STYLE[block.kind], block.kind === 'code' && { backgroundColor: theme.muted, borderRadius: 8, padding: spacing.sm }]}
                            />
                        </View>
                    )
                )}
            </View>
    )
    const bar = focused !== null && (
                <KeyboardDock>
                    <GlassSurface style={{ height: 48, borderRadius: 24, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, gap: spacing.xs, overflow: 'hidden' }}>
                        <NativeMenu label={t('insert')} trigger={<BarIcon name="plus" />}>
                            {KINDS.map(kind => (
                                <MenuItem key={kind} label={t(`kinds.${kind}`)} onPress={() => turnInto(kind)} />
                            ))}
                        </NativeMenu>
                        {pages.length > 0 && (
                            <NativeMenu label={t('linkPage')} trigger={<BarIcon name="link" />}>
                                <MenuSection title={t('linkPage')}>
                                    {pages.map(page => (
                                        <MenuItem key={page.slug} label={page.title} onPress={() => linkPage(page.slug)} />
                                    ))}
                                </MenuSection>
                            </NativeMenu>
                        )}
                        <View style={{ flex: 1 }} />
                        <Pressable onPress={() => Keyboard.dismiss()} accessibilityRole="button" accessibilityLabel={t('hideKeyboard')} hitSlop={8}>
                            <BarIcon name="chevron-down" />
                        </Pressable>
                    </GlassSurface>
                </KeyboardDock>
    )
    return { fields: fieldsView, bar }
}

function BarIcon({ name }: { name: IconName }) {
    const theme = useTheme()
    return (
        <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={name} size={20} color={theme.foreground} />
        </View>
    )
}

function numberOf(blocks: readonly Block[], index: number): number {
    let number = 1
    for (let at = index - 1; at >= 0 && blocks[at].kind === 'number'; at--) number++
    return number
}

function Marker({ block, number, onToggle }: { block: Block; number: number; onToggle: () => void }) {
    const theme = useTheme()
    if (block.kind === 'bullet') return <AppText style={{ width: 16, lineHeight: 24 }}>•</AppText>
    if (block.kind === 'number') return <AppText style={{ minWidth: 16, lineHeight: 24 }}>{`${number}.`}</AppText>
    if (block.kind === 'todo')
        return (
            <Pressable onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: !!block.checked }} hitSlop={6} style={{ paddingTop: 3 }}>
                <Icon name={block.checked ? 'square-check-fill' : 'square'} size={18} color={block.checked ? theme.foreground : theme.mutedForeground} />
            </Pressable>
        )
    if (block.kind === 'quote') return <View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: theme.border }} />
    return null
}

