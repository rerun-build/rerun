import { CameraView, useCameraPermissions } from 'expo-camera'
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'
import { useTranslations } from 'use-intl'

import { GALLERY_EMBEDDED, holdGalleryItem, releaseGalleryItem, type GalleryItem } from '@/chat/attach-gallery'
import { usePaneSize } from '@/components/layout/PaneSize'
import { CHAT_COLUMN_MAX_WIDTH } from '@/components/layout/split'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { GlassButton } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import * as Haptics from '@/lib/haptics'
import { useSystemBack } from '@/lib/system-back'
import { FADE_IN, FADE_OUT, PANEL_TRAVEL } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

import { galleryAttachment, imageAttachment } from '../attachments'
import { AttachButton } from './AttachButton'
import { AttachPanelProvider, useAttachPanel } from './AttachPanelProvider'
import { AttachRows, type AttachAction } from './AttachRows'
import { Camera, CameraOff } from './Camera'
import { Gallery, GALLERY_REOPENS_PICKED } from './Gallery'
import { usePhotoAccess } from './photo-access'
import { PhotosTile } from './PhotosTile'

const MARGIN = spacing.sm
const PANEL_RADIUS = 36
const GRABBER = { width: 36, height: 5 } as const
const ATTACH_ROOM = 44
const ATTACH_FADE = { height: 60, solid: 24 } as const
const TILE = 92
const TRAY_TOP = spacing.xl
const BESIDE_CAMERA = spacing.lg + TILE + spacing.sm
const CLOSE_PULL = 90
const FLICK = 900
// Android's gallery is drawn over the rest of the app: the buttons stand around it, not on it.
const GALLERY_COVERS = Platform.OS === 'android'
const TOP_BAR = 64

// What the panel leaves free at its tallest: a composer with files in it.
const COMPOSER_ROOM = 150

// A screen whose composers and cards open the panel, drawn over its bottom. `topBar`: the height of its header.
export function AttachPanelScope({ topBar, children }: { topBar: number; children: ReactNode }) {
    return (
        <AttachPanelProvider>
            {children}
            <AttachPanel topBar={topBar} />
        </AttachPanelProvider>
    )
}

function AttachPanel({ topBar }: { topBar: number }) {
    const panel = useAttachPanel()
    const insets = useSafeAreaInsets()
    return panel.view ? <OpenPanel topRoom={insets.top + topBar + COMPOSER_ROOM} /> : null
}

// The same panel for a screen without a composer: over the whole app, its tab bar included, closed by a
// tap beside it.
export function AttachSheetScope({ children }: { children: ReactNode }) {
    return (
        <AttachPanelProvider>
            {children}
            <AttachSheet />
        </AttachPanelProvider>
    )
}

function AttachSheet() {
    const panel = useAttachPanel()
    const insets = useSafeAreaInsets()
    const tCommon = useTranslations('mobileCommon')
    if (!panel.view) return null
    return (
        <Modal transparent statusBarTranslucent navigationBarTranslucent onRequestClose={() => (panel.view === 'tray' ? panel.close() : panel.show('tray'))}>
            <GestureHandlerRootView style={{ flex: 1 }}>
                <Animated.View entering={FADE_IN} exiting={FADE_OUT} style={StyleSheet.absoluteFill}>
                    <Pressable accessibilityRole="button" accessibilityLabel={tCommon('actions.close')} onPress={() => panel.close()} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.2)' }} />
                </Animated.View>
                <OpenPanel topRoom={insets.top} />
            </GestureHandlerRootView>
        </Modal>
    )
}

function OpenPanel({ topRoom }: { topRoom: number }) {
    const panel = useAttachPanel()
    const { base, height, room } = panel
    const view = panel.view ?? 'tray'
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const pane = usePaneSize()
    const t = useTranslations('mobileChat.composer')
    const tCommon = useTranslations('mobileCommon')
    const [permission, requestPermission] = useCameraPermissions()
    const { access: photoAccess, ask: askForPhotos } = usePhotoAccess()
    const [picked, setPicked] = useState<GalleryItem[]>([])
    const start = useSharedValue(0)
    const tallest = Math.max(base, pane.height - topRoom)

    // iOS's gallery sizes its photos once: opened over the home bar, it would leave room for it.
    const clear = insets.bottom + MARGIN + TRAY_TOP + TILE
    const [risen, setRisen] = useState(() => height.get() >= clear)
    useAnimatedReaction(
        () => height.get() >= clear,
        up => {
            if (up) scheduleOnRN(setRisen, true)
        }
    )

    const frame = useAnimatedStyle(() => {
        const shown = height.get()
        return { height: Math.max(base, shown) - MARGIN, transform: [{ translateY: Math.max(0, base - shown) }] }
    })

    // Once attached, an item belongs to the message being written.
    const held = useRef(new Set<string>())
    const hold = (items: GalleryItem[]) => {
        const next = new Set(items.map(item => item.id))
        for (const id of held.current) if (!next.has(id)) releaseGalleryItem(id)
        for (const id of next) if (!held.current.has(id)) holdGalleryItem(id)
        held.current = next
    }
    const pick = (items: GalleryItem[]) => {
        if (items.length !== picked.length) Haptics.selectionAsync()
        hold(items)
        setPicked(items)
    }
    const letGo = useEffectEvent(() => hold([]))
    useEffect(() => () => letGo(), [])
    const takePicked = () => {
        const taken = picked.filter(item => held.current.has(item.id))
        held.current = new Set()
        setPicked([])
        return taken.map(galleryAttachment)
    }
    const handPicked = () => {
        if (picked.length > 0) panel.target()?.add(takePicked())
    }

    const travel = (to: number) => height.set(withTiming(to, PANEL_TRAVEL))
    const back = () => {
        if (view === 'tray') return panel.close()
        panel.show('tray')
    }
    useSystemBack(true, back)

    const attach = () => {
        if (picked.length === 0) return panel.close()
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        panel.target()?.add(takePicked())
        panel.close({ toKeyboard: true })
    }
    const attachShot = (uri: string) => {
        panel.target()?.add([...takePicked(), imageAttachment(uri, 0)])
        panel.close({ toKeyboard: true })
    }
    const openCamera = async () => {
        if (!permission?.granted) await requestPermission()
        // Android's gallery would come back with nothing picked: what was goes to the message first.
        if (!GALLERY_REOPENS_PICKED) handPicked()
        panel.show('camera')
    }

    const pull = Gesture.Pan()
        .onStart(() => start.set(height.get()))
        .onUpdate(event => height.set(Math.min(tallest, Math.max(0, start.get() - event.translationY))))
        .onEnd(event => {
            const at = height.get()
            if (at < base - CLOSE_PULL || (at < base && event.velocityY > FLICK)) scheduleOnRN(panel.close, { toKeyboard: false })
            else height.set(withTiming(at > (base + tallest) / 2 || event.velocityY < -FLICK ? tallest : base, PANEL_TRAVEL))
        })

    const full = room === 0
    const filled = picked.length >= room
    const foot = Math.max(insets.bottom - MARGIN, spacing.md)
    const shooting = view === 'camera' && permission?.granted === true
    const galleryUnder = view === 'photos' && !GALLERY_COVERS
    const target = panel.target()
    const pickElsewhere = async (pickWithSystem: () => Promise<boolean>) => {
        if (await pickWithSystem()) panel.close({ toKeyboard: true })
    }
    const pickPhotos = () => {
        if (!GALLERY_EMBEDDED) return void (target && pickElsewhere(target.pickPhotos))
        panel.show('photos')
        // Android's grid comes with its own tabs and its own Done: it needs the room.
        if (GALLERY_COVERS) travel(tallest)
    }
    // The photos chosen in iOS's own question are only ones the app may see: none comes back picked.
    const showRecentPhotos = async () => {
        if ((await askForPhotos()) !== 'all') pickPhotos()
    }
    const tileOpensPhotos = GALLERY_EMBEDDED && photoAccess === 'off'
    const actions: AttachAction[] = [
        ...(GALLERY_EMBEDDED ? [] : [{ key: 'camera', label: t('camera'), icon: 'camera' as const, disabled: filled, onPress: () => void openCamera() }]),
        ...(tileOpensPhotos ? [] : [{ key: 'photos', label: t('allPhotos'), icon: 'images' as const, disabled: full, onPress: pickPhotos }]),
        { key: 'files', label: t('files'), icon: 'folder', disabled: filled, onPress: () => void (target && pickElsewhere(() => target.pickFiles(takePicked))) },
        ...(target?.actions ?? []).map(action => ({
            ...action,
            onPress: () => {
                handPicked()
                action.onPress()
                panel.close({ toKeyboard: true })
            },
        })),
    ]

    const tile = { width: TILE, height: TILE, borderRadius: radius.lg, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' } as const
    const galleryPlace = view === 'tray' ? { top: TRAY_TOP, start: BESIDE_CAMERA, end: 0, height: TILE } : GALLERY_COVERS ? { top: TOP_BAR, start: spacing.sm, end: spacing.sm, bottom: foot } : { inset: 0 }

    return (
        <View pointerEvents="box-none" style={{ position: 'absolute', start: 0, end: 0, bottom: MARGIN, alignItems: 'center' }}>
            <Animated.View testID="attach-panel" style={[{ width: Math.min(pane.width, CHAT_COLUMN_MAX_WIDTH) - 2 * MARGIN, borderRadius: PANEL_RADIUS, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: theme.card, boxShadow: theme.scheme === 'dark' ? 'inset 0 0 0 1px rgba(255,255,255,0.08)' : '0 0 0 1px rgba(0,0,0,0.06)' }, frame]}>
                {view === 'tray' && (
                    <Animated.View entering={FADE_IN} style={{ flex: 1, paddingTop: TRAY_TOP }}>
                        {GALLERY_EMBEDDED && (
                            <Pressable onPress={() => void openCamera()} disabled={filled} accessibilityRole="button" accessibilityLabel={t('camera')} accessibilityState={{ disabled: filled }} style={{ ...tile, marginStart: spacing.lg, marginBottom: spacing.md, backgroundColor: '#000000', opacity: filled ? 0.4 : 1 }}>
                                {permission?.granted && !filled && <CameraView style={{ position: 'absolute', inset: 0, opacity: 0.7 }} />}
                                <Icon name="camera" size={26} color="#ffffff" />
                            </Pressable>
                        )}
                        {GALLERY_EMBEDDED && (photoAccess === 'ask' || photoAccess === 'off') && (
                            <PhotosTile label={tileOpensPhotos ? t('allPhotos') : t('showRecentPhotos')} disabled={full} onPress={tileOpensPhotos ? pickPhotos : () => void showRecentPhotos()} style={{ position: 'absolute', top: TRAY_TOP, start: BESIDE_CAMERA, end: spacing.lg, height: TILE }} />
                        )}
                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: picked.length > 0 ? foot + ATTACH_ROOM : foot }}>
                            <AttachRows actions={actions} />
                        </ScrollView>
                    </Animated.View>
                )}
                {risen && view !== 'camera' && !full && (view === 'photos' || photoAccess === 'all') && <Gallery mode={view === 'tray' ? 'strip' : 'grid'} room={room} picked={picked} onPick={pick} onDone={attach} style={{ position: 'absolute', ...galleryPlace }} />}
                {view === 'camera' && (
                    <Animated.View entering={FADE_IN} style={{ flex: 1 }}>
                        {shooting ? <Camera bottomRoom={foot + spacing.xs} onShot={attachShot} onGallery={pickPhotos} /> : <CameraOff />}
                    </Animated.View>
                )}

                {view !== 'tray' && (
                    <View style={{ position: 'absolute', top: spacing.md, start: spacing.md }}>
                        <GlassButton symbol="chevron-left" label={tCommon('actions.back')} scheme={shooting ? 'dark' : theme.scheme} onPress={back} />
                    </View>
                )}
                <GestureDetector gesture={pull}>
                    <View style={{ position: 'absolute', top: 0, alignSelf: 'center', paddingTop: 7, paddingBottom: spacing.lg, paddingHorizontal: 60 }}>
                        <View style={{ ...GRABBER, borderRadius: GRABBER.height / 2, backgroundColor: shooting || galleryUnder ? 'rgba(255,255,255,0.85)' : theme.input, boxShadow: galleryUnder ? '0 0 4px rgba(0,0,0,0.35)' : undefined }} />
                    </View>
                </GestureDetector>
                {view === 'tray' && picked.length > 0 && (
                    <Animated.View entering={FADE_IN} exiting={FADE_OUT} pointerEvents="none" style={{ position: 'absolute', start: 0, end: 0, bottom: 0, height: foot + ATTACH_FADE.height }}>
                        <EdgeFade edge="bottom" height={foot + ATTACH_FADE.height} solid={foot + ATTACH_FADE.solid} color={theme.card} />
                    </Animated.View>
                )}
                {picked.length > 0 && (view === 'tray' || galleryUnder) && (
                    <View pointerEvents="box-none" style={{ position: 'absolute', bottom: foot, start: 0, end: 0 }}>
                        <AttachButton count={picked.length} onPress={attach} />
                    </View>
                )}
            </Animated.View>
        </View>
    )
}
