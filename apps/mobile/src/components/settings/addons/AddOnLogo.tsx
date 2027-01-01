import type { AddonSlug } from '@rerun/contracts'
import { StyleSheet, View } from 'react-native'

import { ConnectorLogo } from '@/components/connectors/ConnectorLogo'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'

// Email and Meetings are Rerun's own: an icon stands where the others have a logo.
const LOOKS: Record<AddonSlug, { logo: string } | { icon: IconName }> = {
    linkedin: { logo: '/services/linkedin.svg' },
    whatsapp: { logo: '/services/whatsapp.svg' },
    email: { icon: 'mail' },
    meetings: { icon: 'calendar' },
    slack: { logo: '/services/slack.png' },
    teams: { logo: '/services/microsoft-teams.png' },
    telegram: { logo: '/services/telegram.svg' },
    x: { logo: '/services/x.svg' },
}

export function addOnLogoPath(slug: AddonSlug): string | null {
    const look = LOOKS[slug]
    return 'logo' in look ? look.logo : null
}

export function AddOnLogo({ slug, size }: { slug: AddonSlug; size: number }) {
    const theme = useTheme()
    const look = LOOKS[slug]
    if ('logo' in look) return <ConnectorLogo app={{ name: slug, icon: look.logo }} size={size} />
    return (
        <View style={{ width: size, height: size, borderRadius: size >= 40 ? 11 : 8, borderCurve: 'continuous', backgroundColor: theme.muted, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={look.icon} size={Math.round(size * 0.5)} color={theme.foreground} />
        </View>
    )
}
