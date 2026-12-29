import { CameraView } from 'expo-camera'
import { useRef, useState } from 'react'
import { Linking, Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassButton } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import * as Haptics from '@/lib/haptics'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const SHUTTER = 68
const RING = 4

export function Camera({ bottomRoom, onShot, onGallery }: { bottomRoom: number; onShot: (uri: string) => void; onGallery: () => void }) {
    const t = useTranslations('mobileChat.composer')
    const camera = useRef<CameraView>(null)
    const [facing, setFacing] = useState<'back' | 'front'>('back')
    const [ready, setReady] = useState(false)
    const [shooting, setShooting] = useState(false)

    const shoot = async () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
        setShooting(true)
        const shot = await camera.current?.takePictureAsync({ quality: 0.8 }).catch(() => null)
        setShooting(false)
        if (shot) onShot(shot.uri)
    }

    return (
        <View style={{ flex: 1, backgroundColor: '#000000' }}>
            <CameraView ref={camera} facing={facing} onCameraReady={() => setReady(true)} style={{ position: 'absolute', inset: 0 }} />
            <View style={{ position: 'absolute', top: spacing.md, end: spacing.md }}>
                <GlassButton symbol="refresh-cw" label={t('flipCamera')} scheme="dark" onPress={() => setFacing(facing === 'back' ? 'front' : 'back')} />
            </View>
            <View style={{ position: 'absolute', bottom: bottomRoom, start: 0, end: 0, alignItems: 'center' }}>
                <Pressable onPress={() => void shoot()} disabled={!ready || shooting} accessibilityRole="button" accessibilityLabel={t('takePhoto')} style={{ width: SHUTTER, height: SHUTTER, borderRadius: SHUTTER / 2, borderWidth: RING, borderColor: '#ffffff', padding: RING }}>
                    {({ pressed }) => <View style={{ flex: 1, borderRadius: SHUTTER / 2, backgroundColor: '#ffffff', transform: [{ scale: pressed ? 0.88 : 1 }] }} />}
                </Pressable>
            </View>
            <View style={{ position: 'absolute', bottom: bottomRoom + (SHUTTER - 44) / 2, start: spacing.lg }}>
                <GlassButton symbol="images" label={t('photos')} scheme="dark" onPress={onGallery} />
            </View>
        </View>
    )
}

export function CameraOff() {
    const theme = useTheme()
    const t = useTranslations('mobileChat.composer')
    return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl }}>
            <Icon name="camera" size={28} color={theme.mutedForeground} />
            <AppText variant="headline">{t('cameraOff')}</AppText>
            <Button label={t('openSettings')} size="sm" variant="outline" onPress={() => void Linking.openSettings()} />
        </View>
    )
}
