import type { CoworkerShareFormat, CoworkerShareView } from '@rerun/contracts'
import { Image } from 'expo-image'
import { router, useLocalSearchParams } from 'expo-router'
import { useMemo, useState } from 'react'
import { Alert, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native'
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { coworkerCardUrl, downloadCoworkerCard, fetchCoworkerShare, shareCoworker, unshareCoworker } from '@/api/coworker-share'
import { fileHeaders } from '@/api/files'
import { useAuth } from '@/auth/AuthProvider'
import { canSaveImage, saveImage } from '@/components/share/save-image'
import { copyLink, shareByMessages, shareByWhatsApp, shareWithSystem, type SharePayload } from '@/components/share/share-actions'
import { ShareBar, type ShareTarget } from '@/components/share/ShareBar'
import { ShareToast, toastOf, type ToastSignal } from '@/components/share/ShareToast'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassButton, GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import { CircleTrigger, MenuItem, NativeMenu } from '@/components/ui/NativeMenu'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { Skeleton } from '@/components/ui/Skeleton'
import { useHub } from '@/data/hub-store'
import { hubAssetUrl } from '@/lib/hub-asset'
import { offsetFromStart } from '@/lib/reading-direction'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const GAP = 14
const CORNER = 18
const SIDE_ROOM = 72
const DOTS_HEIGHT = 28
const SHARE_ROW_HEIGHT = 118
const RESTING_SCALE = 0.94
const RESTING_OPACITY = 0.7

// A coworker's share sheet: its cards as a story or a square, the centred one sent where the row
// says. The link only goes out once its page is public, which is asked the first time.
export default function CoworkerShareSheet() {
    const { id } = useLocalSearchParams<{ id: string }>()
    const t = useTranslations('mobileCoworker.share')
    const ts = useTranslations('mobileHome.share')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const { width: screenWidth } = useWindowDimensions()
    const { session, me } = useAuth()
    const caller = session?.access_token && me ? { accessToken: session.access_token, workspaceId: me.workspace.id } : null
    const { value: view, failed, reload } = useHub<CoworkerShareView>(caller && id ? `coworker-share:${caller.workspaceId}:${id}` : null, () => fetchCoworkerShare(caller!, id))
    const [format, setFormat] = useState<CoworkerShareFormat>('story')
    const [index, setIndex] = useState(0)
    const [stage, setStage] = useState(0)
    const [shared, setShared] = useState<boolean | null>(null)
    const [busy, setBusy] = useState(false)
    const [toast, setToast] = useState<ToastSignal>(null)
    // The link the hub gave when the page went public: a new one after Stop sharing.
    const [publishedLink, setPublishedLink] = useState<string | null>(null)
    // The cards are drawn again on each opening and after a new link, never kept from an earlier one.
    const [drawnAt, setDrawnAt] = useState(() => Date.now())
    const scrollX = useSharedValue(0)

    const isShared = shared ?? view?.shared ?? false
    const cards = view?.cards ?? []
    const card = cards[Math.min(index, cards.length - 1)]
    const room = screenWidth - SIDE_ROOM
    const cardHeight = format === 'story' ? Math.min(stage, (room * 16) / 9) : Math.min(stage, room)
    const cardWidth = format === 'story' ? (cardHeight * 9) / 16 : cardHeight
    const step = cardWidth + GAP
    const inset = Math.max(spacing.lg, (screenWidth - cardWidth) / 2)
    const onScroll = useAnimatedScrollHandler(event => {
        scrollX.value = offsetFromStart(event)
    })

    const link = publishedLink ?? view?.link ?? ''
    const payload = (url: string, image?: string | null): SharePayload => ({ text: t('shareMessage', { name: view?.name ?? '', link: url }), url, image })

    // The page goes public once, on the person's word; it then stays until they stop sharing. Its
    // link, null when it stays private.
    const published = (): Promise<string | null> =>
        isShared || !caller || !view
            ? Promise.resolve(isShared ? link : null)
            : new Promise(resolve => {
                  Alert.alert(t('publishTitle', { name: view.name }), t('publishBody'), [
                      { text: t('cancel'), style: 'cancel', onPress: () => resolve(null) },
                      {
                          text: t('publish'),
                          style: 'default',
                          isPreferred: true,
                          onPress: () =>
                              shareCoworker(caller, id)
                                  .then(url => {
                                      setShared(true)
                                      setPublishedLink(url)
                                      resolve(url)
                                  })
                                  .catch(() => {
                                      Alert.alert(t('failed'))
                                      resolve(null)
                                  }),
                      },
                  ])
              })

    const picture = () => (caller && card ? downloadCoworkerCard(caller, id, card, format) : Promise.reject(new Error('no card')))

    const run = (action: () => Promise<void>) => {
        if (busy) return
        setBusy(true)
        void action()
            .catch(() => Alert.alert(t('failed')))
            .finally(() => setBusy(false))
    }

    const withLink = (send: (payload: SharePayload) => Promise<void>, withPicture = false) =>
        run(async () => {
            const url = await published()
            if (!url) return
            await send(payload(url, withPicture ? await picture() : null))
        })

    const targets: ShareTarget[] = [
        { id: 'more', label: ts('more'), icon: 'share', onPress: () => withLink(shareWithSystem, true) },
        { id: 'messages', label: ts('messages'), icon: 'message-circle', onPress: () => withLink(shareByMessages) },
        { id: 'whatsapp', label: ts('whatsapp'), logo: { uri: hubAssetUrl('/services/whatsapp.svg') ?? undefined }, onPress: () => withLink(shareByWhatsApp) },
        ...(canSaveImage
            ? [
                  {
                      id: 'save' as const,
                      label: ts('save'),
                      icon: 'download' as const,
                      onPress: () =>
                          run(async () => {
                              if (await saveImage(await picture())) setToast(toastOf(ts('saved')))
                          }),
                  },
              ]
            : []),
        {
            id: 'copy',
            label: ts('copyLink'),
            icon: 'link',
            onPress: () =>
                withLink(async current => {
                    await copyLink(current)
                    setToast(toastOf(ts('copied')))
                }),
        },
    ]

    const stopSharing = () => {
        if (!caller) return
        void unshareCoworker(caller, id)
            .then(() => {
                setShared(false)
                setPublishedLink(null)
                setDrawnAt(Date.now())
                return reload()
            })
            .catch(() => Alert.alert(t('failed')))
    }

    const switchFormat = (next: CoworkerShareFormat) => {
        setFormat(next)
        scrollX.set(0)
        setIndex(0)
    }

    // Kept as a view of its own: flattened, the row of cards would be taken for the sheet's scroll view
    // and laid over the header by react-native-screens.
    return (
        <View collapsable={false} style={{ flex: 1, backgroundColor: theme.background }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.xl }}>
                <GlassButton symbol="x" label={t('cancel')} onPress={() => router.back()} />
                <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flex: 1, textAlign: 'center', paddingHorizontal: spacing.sm }}>
                    {t('title', { name: view?.name ?? '' })}
                </AppText>
                {isShared ? (
                    <NativeMenu glass="circle" label={t('more')} trigger={<CircleTrigger symbol="ellipsis" />}>
                        <MenuItem label={t('stopSharing')} icon="link" destructive onPress={stopSharing} />
                    </NativeMenu>
                ) : (
                    <View style={{ width: GLASS_BUTTON_SIZE }} />
                )}
            </View>
            <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.md }}>
                <SegmentedControl
                    options={[
                        { value: 'story', label: t('story') },
                        { value: 'square', label: t('square') },
                    ]}
                    value={format}
                    onChange={switchFormat}
                />
            </View>
            <View style={{ flex: 1, paddingTop: spacing.lg }} onLayout={(event: LayoutChangeEvent) => setStage(Math.max(0, event.nativeEvent.layout.height - spacing.lg - DOTS_HEIGHT))}>
                {stage > 0 && view && caller ? (
                    <Animated.FlatList
                        key={format}
                        data={cards}
                        horizontal
                        keyExtractor={item => item}
                        showsHorizontalScrollIndicator={false}
                        snapToInterval={step}
                        decelerationRate="fast"
                        disableIntervalMomentum
                        onScroll={onScroll}
                        scrollEventThrottle={16}
                        onMomentumScrollEnd={event => setIndex(Math.round(offsetFromStart(event.nativeEvent) / step))}
                        contentContainerStyle={{ paddingHorizontal: inset, gap: GAP, alignItems: 'center' }}
                        renderItem={({ item, index: position }) => (
                            <CardSlide uri={coworkerCardUrl(id, item, format)} cacheKey={`${coworkerCardUrl(id, item, format)}|${view.link}|${drawnAt}`} headers={fileHeaders(caller)} width={cardWidth} height={cardHeight} position={position} step={step} scrollX={scrollX} label={t('card', { label: t(`label.${item}`), index: position + 1, count: cards.length })} />
                        )}
                    />
                ) : failed && !view ? (
                    <LoadFailed onRetry={() => void reload()} />
                ) : (
                    stage > 0 && <LoadingCards width={cardWidth} height={cardHeight} gap={GAP} />
                )}
                {view && <Dots count={cards.length} active={index} />}
            </View>
            <ShareBar targets={targets} layout="scroll" disabled={!view || busy} bottomInset={insets.bottom} />
            <ShareToast signal={toast} bottom={insets.bottom + SHARE_ROW_HEIGHT + spacing.md} />
        </View>
    )
}

function CardSlide({ uri, cacheKey, headers, width, height, position, step, scrollX, label }: { uri: string; cacheKey: string; headers: Record<string, string>; width: number; height: number; position: number; step: number; scrollX: SharedValue<number>; label: string }) {
    const theme = useTheme()
    const source = useMemo(() => ({ uri, headers, cacheKey }), [uri, headers, cacheKey])
    const style = useAnimatedStyle(() => {
        const distance = Math.min(1, Math.abs(scrollX.value - position * step) / step)
        return { opacity: interpolate(distance, [0, 1], [1, RESTING_OPACITY]), transform: [{ scale: interpolate(distance, [0, 1], [1, RESTING_SCALE]) }] }
    })
    return (
        <Animated.View accessible accessibilityRole="image" accessibilityLabel={label} style={[{ width, height, borderRadius: CORNER, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: theme.muted, boxShadow: '0 12px 32px rgba(0,0,0,0.16)' }, style]}>
            <Image source={source} contentFit="cover" cachePolicy="memory" transition={160} style={{ width, height }} />
        </Animated.View>
    )
}

function Dots({ count, active }: { count: number; active: number }) {
    const theme = useTheme()
    return (
        <View style={{ height: DOTS_HEIGHT, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.sm }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {Array.from({ length: count }, (_, position) => (
                <View key={position} style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: theme.foreground, opacity: position === active ? 1 : 0.2 }} />
            ))}
        </View>
    )
}

function LoadingCards({ width, height, gap }: { width: number; height: number; gap: number }) {
    return (
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap, height }}>
            <Skeleton style={{ width, height: height * RESTING_SCALE, borderRadius: CORNER, opacity: 0.6 }} />
            <Skeleton style={{ width, height, borderRadius: CORNER }} />
            <Skeleton style={{ width, height: height * RESTING_SCALE, borderRadius: CORNER, opacity: 0.6 }} />
        </View>
    )
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations('mobileCoworker.share')
    const theme = useTheme()
    return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl }}>
            <Icon name="triangle-alert" size={28} color={theme.mutedForeground} />
            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                {t('loadFailed')}
            </AppText>
            <Button label={t('retry')} variant="secondary" size="sm" symbol="rotate-cw" onPress={onRetry} />
        </View>
    )
}
