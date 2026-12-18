import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { CountBadge } from '@/components/ui/CountBadge'
import { GlassButton } from '@/components/ui/GlassButton'

export function InboxButton({ count, onPress }: { count: number; onPress: () => void }) {
    const t = useTranslations('mobileHome')
    return (
        <View>
            <GlassButton symbol="bell" label={count > 0 ? t('inbox.bellLabel', { count }) : t('inbox.notifications')} onPress={onPress} />
            {count > 0 && <CountBadge count={count} style={{ position: 'absolute', top: -2, right: -2 }} />}
        </View>
    )
}
