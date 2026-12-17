import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { GlassButton, GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { spacing } from '@/theme/tokens'

// A form sheet's header lives inside its scroll view: above it, the scroll view covers it.
export function SheetHeader({ title, onBack, onClose }: { title: string; onBack?: () => void; onClose?: () => void }) {
    const t = useTranslations('mobileCommon.actions')
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {onBack ? <GlassButton symbol="chevron-left" label={t('back')} onPress={onBack} /> : onClose ? <GlassButton symbol="x" label={t('close')} onPress={onClose} /> : <View style={{ width: GLASS_BUTTON_SIZE }} />}
            <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flex: 1, textAlign: 'center', paddingHorizontal: spacing.sm }}>
                {title}
            </AppText>
            <View style={{ width: GLASS_BUTTON_SIZE }} />
        </View>
    )
}
