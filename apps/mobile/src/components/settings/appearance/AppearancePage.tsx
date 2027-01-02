import { bestEffort, COWORKER_SWATCH_NAMES } from '@rerun/contracts'
import * as ImagePicker from 'expo-image-picker'
import { Image } from 'expo-image'
import type { ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { AppText } from '@/components/ui/AppText'
import { CheckRow, Rows, Section, SettingsRow, SwitchRow } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { useSettingsPageExit } from '@/components/settings/SettingsSheet'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { AVATAR_BACKDROPS, AVATAR_SIZES, BUBBLE_THEMES, bubbleFillOf, forgetWallpaper, keepWallpaper, TEXT_SIZES, useChatLook, useCoworkerColor, type BubbleTheme } from '@/lib/chat-look'
import { APPEARANCE_LABELS, useAppearancePreference, type AppearancePreference } from '@/theme/appearance'
import { useTheme } from '@/theme/theme'
import { spacing, withAlpha } from '@/theme/tokens'

import { PhonePreview, type PreviewSubject } from './LivePreview'

const SWATCH = { size: 40, gap: 12, padding: 14, ring: 2, ringGap: 3 } as const
const TILE = { width: 64, height: 96, radius: 14 } as const
const MODES: AppearancePreference[] = ['system', 'light', 'dark']

type AppearancePageProps = {
    // The coworker the preview talks to.
    coworker: PreviewSubject
}

export function AppearancePage({ coworker }: AppearancePageProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileSettings.appearance')
    const tPrefs = useTranslations('mobileSettings.preferences')
    const tColors = useTranslations('mobileCoworker.look.colors')
    const exit = useSettingsPageExit()
    const { look, setLook } = useChatLook()
    const [mode, chooseMode] = useAppearancePreference()
    const coworkerColor = useCoworkerColor(coworker.kind === 'foreman' ? null : coworker.id)
    const fillOf = (bubble: BubbleTheme) => bubbleFillOf(bubble, coworkerColor, theme.foreground)
    const themeLabel = (bubble: BubbleTheme) => (bubble === 'coworker' ? t('coworkerColor') : bubble === 'brand' ? t('brandColor') : bubble === 'ink' ? t('ink') : tColors(COWORKER_SWATCH_NAMES[bubble]))

    const choosePhoto = async () => {
        const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 })
        if (!picked.canceled && picked.assets[0]) setLook({ wallpaper: keepWallpaper(picked.assets[0].uri) })
    }

    return (
        <ScrollView nestedScrollEnabled style={{ backgroundColor: theme.background }} contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl, gap: spacing.xl }}>
            <SheetHeader title={t('title')} {...exit} />

            <PhonePreview look={look} coworker={coworker} />

            <Section title={t('chatTheme')}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: SWATCH.gap, padding: SWATCH.padding }} accessibilityRole="radiogroup">
                    {BUBBLE_THEMES.map(bubble => (
                        <Ring key={bubble} selected={bubble === look.bubble} color={bubble === 'coworker' ? fillOf(bubble) : withAlpha(fillOf(bubble), 0.55)} radius={SWATCH.size / 2} label={themeLabel(bubble)} onPress={() => setLook({ bubble })}>
                            <View style={{ width: SWATCH.size, height: SWATCH.size, borderRadius: SWATCH.size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: bubble === 'coworker' ? theme.muted : fillOf(bubble) }}>{bubble === 'coworker' && <CoworkerAvatar coworker={coworker} size={30} facing="right" animated={false} />}</View>
                        </Ring>
                    ))}
                </ScrollView>
            </Section>

            <Section title={t('wallpaper')}>
                <View style={{ flexDirection: 'row', gap: SWATCH.gap, padding: SWATCH.padding }} accessibilityRole="radiogroup">
                    <Tile
                        label={t('wallpaperNone')}
                        selected={!look.wallpaper}
                        ring={withAlpha(fillOf(look.bubble), 0.55)}
                        onPress={() => {
                            setLook({ wallpaper: null })
                            forgetWallpaper()
                        }}
                    >
                        <MiniBubbles fill={fillOf(look.bubble)} />
                    </Tile>
                    {look.wallpaper && (
                        <Tile label={t('wallpaperMine')} selected ring={withAlpha(fillOf(look.bubble), 0.55)}>
                            <Image source={{ uri: look.wallpaper }} style={StyleSheet.absoluteFill} contentFit="cover" />
                            <MiniBubbles fill={fillOf(look.bubble)} />
                        </Tile>
                    )}
                    <Tile label={look.wallpaper ? t('wallpaperChange') : t('wallpaperChoose')} onPress={() => bestEffort(choosePhoto(), 'mobile.chat-look.wallpaper')}>
                        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}>
                            <Icon name="image" size={22} color={theme.mutedForeground} />
                        </View>
                    </Tile>
                </View>
            </Section>

            <Section title={t('avatar')}>
                <Rows>{[<SettingsRow key="size" label={t('avatarSize')} menu={{ options: AVATAR_SIZES.map(size => ({ value: size, label: t(size) })), selected: look.avatarSize, onPick: value => setLook({ avatarSize: value as (typeof AVATAR_SIZES)[number] }) }} />, <SettingsRow key="backdrop" label={t('avatarBackdrop')} menu={{ options: AVATAR_BACKDROPS.map(backdrop => ({ value: backdrop, label: t(backdrop === 'system' ? 'backdropSystem' : 'backdropNone') })), selected: look.avatarBackdrop, onPick: value => setLook({ avatarBackdrop: value as (typeof AVATAR_BACKDROPS)[number] }) }} />]}</Rows>
            </Section>

            <Section title={t('text')}>
                <Rows>{[<SettingsRow key="size" label={t('textSize')} menu={{ options: TEXT_SIZES.map(size => ({ value: size, label: t(size === 'small' ? 'textSmall' : size === 'large' ? 'textLarge' : 'textDefault') })), selected: look.textSize, onPick: value => setLook({ textSize: value as (typeof TEXT_SIZES)[number] }) }} />, <SwitchRow key="bubbles" testID="row-answer-bubbles" label={t('answerBubbles')} value={look.answerBubbles} onValueChange={answerBubbles => setLook({ answerBubbles })} />, <SwitchRow key="context" testID="row-context-gauge" label={t('contextGauge')} value={look.contextGauge} onValueChange={contextGauge => setLook({ contextGauge })} />]}</Rows>
            </Section>

            <Section title={t('mode')}>
                <Rows>
                    {MODES.map(option => (
                        <CheckRow key={option} label={tPrefs(APPEARANCE_LABELS[option])} checked={option === mode} onPress={() => chooseMode(option)} />
                    ))}
                </Rows>
            </Section>
        </ScrollView>
    )
}

// A swatch or a tile, the chosen one ringed in its colour with a gap of the card's.
function Ring({ selected, color, radius, label, onPress, children }: { selected: boolean; color: string; radius: number; label: string; onPress?: () => void; children: ReactNode }) {
    const theme = useTheme()
    return (
        <Pressable onPress={onPress} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected }} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.95 : 1 }] })}>
            <View style={{ padding: SWATCH.ringGap, margin: -SWATCH.ringGap - SWATCH.ring, borderWidth: SWATCH.ring, borderColor: selected ? color : 'transparent', borderRadius: radius + SWATCH.ringGap + SWATCH.ring, borderCurve: 'continuous', backgroundColor: theme.card }}>{children}</View>
        </Pressable>
    )
}

function Tile({ label, selected = false, ring, onPress, children }: { label: string; selected?: boolean; ring?: string; onPress?: () => void; children: ReactNode }) {
    const theme = useTheme()
    return (
        <View style={{ width: TILE.width, alignItems: 'center', gap: spacing.sm }}>
            <Ring selected={selected} color={ring ?? theme.border} radius={TILE.radius} label={label} onPress={onPress}>
                <View style={{ width: TILE.width, height: TILE.height, borderRadius: TILE.radius, borderCurve: 'continuous', overflow: 'hidden', justifyContent: 'flex-end', backgroundColor: theme.background, borderWidth: selected ? 0 : 1, borderColor: theme.border }}>{children}</View>
            </Ring>
            <AppText variant="caption" tone={selected ? 'default' : 'muted'} medium={selected} numberOfLines={1}>
                {label}
            </AppText>
        </View>
    )
}

function MiniBubbles({ fill }: { fill: string }) {
    const theme = useTheme()
    return (
        <View style={{ gap: 4, padding: 7 }}>
            <View style={{ height: 8, width: 36, borderRadius: 4, backgroundColor: theme.muted }} />
            <View style={{ height: 8, width: 32, borderRadius: 4, alignSelf: 'flex-end', backgroundColor: fill }} />
        </View>
    )
}
