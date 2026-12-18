import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { ForemanOrb } from '@/components/orb/ForemanOrb'
import { AppText } from '@/components/ui/AppText'
import { webHost } from '@/config/environment'
import { spacing } from '@/theme/tokens'

function Notice({ title, body }: { title: string; body: string }) {
    return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xl }}>
            <ForemanOrb size={64} state="idle" />
            <View style={{ alignItems: 'center', gap: spacing.xs }}>
                <AppText variant="title" style={{ textAlign: 'center' }}>
                    {title}
                </AppText>
                <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                    {body}
                </AppText>
            </View>
        </View>
    )
}

// The hub turned the start of the workspace away: the app sells nothing, the web says what to do.
export function BlockedNotice() {
    const t = useTranslations('mobileOnboarding.setup.blocked')
    return <Notice title={t('title')} body={t('body', { host: webHost })} />
}

// No machine is free: the web's waitlist wall. Their answers are kept, and the screen opens on its own
// once a machine frees up.
export function WaitlistNotice() {
    const t = useTranslations('mobileOnboarding.waitlist')
    return <Notice title={t('title')} body={t('body')} />
}
