import type { WorkspaceSummary } from '@rerun/contracts'
import { router } from 'expo-router'
import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { useAuth } from '@/auth/AuthProvider'
import { supportAction } from '@/components/home/account-actions'
import { AccountAvatar } from '@/components/home/AccountMenu'
import type { HomeTranslator } from '@/components/home/board'
import { useBrandWordmark } from '@/components/home/BrandWordmark'
import { WorkspaceLogo } from '@/components/home/WorkspaceLogo'
import { WorkspaceLogoBackup } from '@/components/home/WorkspaceLogoBackup'
import { useWorkspaceLogoFiles, workspaceInitials, workspaceLabel } from '@/components/home/workspace-logos'
import { useWorkspaces } from '@/components/home/WorkspaceMenu'
import { usePaneSize } from '@/components/layout/PaneSize'
import { useOptionalSide } from '@/components/layout/SideShell'
import { AppText } from '@/components/ui/AppText'
import { GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { Section, SettingsRow } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { MenuItem, MenuToggle, NativeMenu } from '@/components/ui/NativeMenu'
import { useReferral } from '@/data/useReferral'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const RAIL_GUTTER = spacing.lg
const LOGO = 44
const ACCOUNT_HEIGHT = 56

// The plan of a workspace and how many coworkers it holds, as its row of the switcher says it.
export function planLabel(workspace: Pick<WorkspaceSummary, 'plan' | 'subscribed' | 'coworkerCount'>, t: HomeTranslator): string {
    const plan = workspace.subscribed ? t('rail.plan', { plan: workspace.plan }) : t('rail.noPlan')
    return workspace.coworkerCount === undefined ? plan : t('rail.planAndCoworkers', { plan, count: workspace.coworkerCount })
}

// The panel of the Home: the workspace on top (its name switches to another), the places of the
// workspace and the rest in two grouped lists, the account at the bottom.
export function SideRail() {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const side = useOptionalSide()
    const { me, signOut } = useAuth()
    const t = useTranslations('mobileHome')
    const features = me?.workspace.features
    const contactSupport = supportAction(me)
    const { value: referral } = useReferral()
    // The rail's own width: the phone's panel, the iPad's column or its overlay.
    const inner = usePaneSize().width - 2 * RAIL_GUTTER

    const leave = (then?: () => void) => {
        if (!side?.docked) side?.hide()
        then?.()
    }

    return (
        <View style={{ flex: 1, paddingTop: insets.top + spacing.sm, paddingBottom: Math.max(insets.bottom - 6, spacing.sm) }}>
            <ScrollView contentContainerStyle={{ paddingHorizontal: RAIL_GUTTER, paddingBottom: spacing.lg, gap: spacing.xl }} showsVerticalScrollIndicator={false}>
                <WorkspaceSwitcher width={inner} />
                <Section title={t('rail.workspaceSection')}>
                    {!side?.docked && <SettingsRow label={t('rail.coworkers')} icon="users" accessory="chevron" onPress={() => leave()} />}
                    {features?.brain !== false && <SettingsRow label={t('rail.brain')} icon="brain" accessory="chevron" onPress={() => leave(() => router.push('/brain'))} />}
                    {features?.vault !== false && <SettingsRow label={t('rail.vault')} icon="lock-keyhole" accessory="chevron" onPress={() => leave(() => router.push('/vault'))} />}
                </Section>
                <Section title={t('rail.moreSection')}>
                    {referral && <SettingsRow label={t('rail.inviteFriends')} icon="gift" accessory="chevron" onPress={() => leave(() => router.push('/referral'))} />}
                    <SettingsRow label={t('rail.settings')} icon="settings" accessory="chevron" onPress={() => leave(() => router.push('/settings'))} />
                    {contactSupport && <SettingsRow label={t('rail.support')} icon="life-buoy" accessory="chevron" onPress={() => leave(contactSupport)} />}
                </Section>
            </ScrollView>
            <View style={{ paddingHorizontal: RAIL_GUTTER }}>
                <NativeMenu
                    glass="capsule"
                    label={t('rail.account', { name: me?.user?.name ?? me?.user?.email ?? '' })}
                    trigger={
                        <View style={{ width: inner, height: ACCOUNT_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingLeft: 6, paddingRight: spacing.lg }}>
                            <AccountAvatar size={GLASS_BUTTON_SIZE} backdrop={theme.muted} />
                            <View style={{ flex: 1 }}>
                                <AppText variant="callout" medium numberOfLines={1}>
                                    {me?.user?.name ?? me?.user?.email ?? ''}
                                </AppText>
                                {me?.user?.name && me.user.email ? (
                                    <AppText variant="caption" tone="muted" numberOfLines={1}>
                                        {me.user.email}
                                    </AppText>
                                ) : null}
                            </View>
                            <Icon name="ellipsis" size={18} color={theme.mutedForeground} />
                        </View>
                    }
                >
                    <MenuItem label={t('account.signOut')} icon="log-out" destructive onPress={signOut} />
                </NativeMenu>
            </View>
        </View>
    )
}

// The workspace's logo, its name and plan; with more than one, a tap opens the system menu to switch.
function WorkspaceSwitcher({ width }: { width: number }) {
    const theme = useTheme()
    const { me, switchWorkspace } = useAuth()
    const t = useTranslations('mobileHome')
    const workspaces = useWorkspaces()
    const logoFiles = useWorkspaceLogoFiles(workspaces)
    const current = workspaces.find(workspace => workspace.id === me?.workspace.id) ?? me?.workspace
    const name = workspaceLabel(current, t)
    const subtitle = current ? planLabel(current, t) : null
    const canSwitch = workspaces.length > 1
    const wordmark = useBrandWordmark({ height: 28, maxWidth: width - 40 })

    const card = (
        <View style={{ width, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm }}>
            {!wordmark && (
                <WorkspaceLogoBackup size={LOGO}>
                    <WorkspaceLogo workspace={current} size={LOGO} />
                </WorkspaceLogoBackup>
            )}
            <View style={{ flex: 1, gap: wordmark ? spacing.xs : 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {wordmark ?? (
                        <AppText variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
                            {name}
                        </AppText>
                    )}
                    {canSwitch && <Icon name="chevron-down" size={16} bold color={theme.foreground} />}
                </View>
                {subtitle && (
                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                        {subtitle}
                    </AppText>
                )}
            </View>
        </View>
    )
    if (!canSwitch) return card

    return (
        <NativeMenu label={t('rail.switchWorkspace', { name })} trigger={card}>
            {workspaces.map(workspace => {
                const logoFile = logoFiles.get(workspace.id)
                return <MenuToggle key={workspace.id} label={workspaceLabel(workspace, t)} subtitle={planLabel(workspace, t)} badge={logoFile ? { imageUri: logoFile } : { initials: workspaceInitials(workspace) }} isOn={workspace.id === me?.workspace.id} onChange={() => switchWorkspace(workspace.id)} />
            })}
        </NativeMenu>
    )
}
