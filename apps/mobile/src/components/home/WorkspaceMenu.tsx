import type { WorkspaceSummary } from '@rerun/contracts'
import { useEffect, useMemo } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchWorkspaces } from '@/api/account'
import { useAuth } from '@/auth/AuthProvider'
import { useBrandWordmark } from '@/components/home/BrandWordmark'
import { WorkspaceLogo } from '@/components/home/WorkspaceLogo'
import { WorkspaceLogoBackup } from '@/components/home/WorkspaceLogoBackup'
import { useWorkspaceLogoFiles, workspaceInitials, workspaceLabel } from '@/components/home/workspace-logos'
import { AppText } from '@/components/ui/AppText'
import { GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import { MenuToggle, NativeMenu, SubMenu } from '@/components/ui/NativeMenu'
import { useHub } from '@/data/hub-store'
import { cachedWorkspaces } from '@/data/local-cache'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const EMPTY_WORKSPACES: WorkspaceSummary[] = []

export function WorkspaceMenu() {
    const { me, switchWorkspace } = useAuth()
    const workspaces = useWorkspaces()
    return <WorkspaceMenuView current={me?.workspace} workspaces={workspaces} onSwitch={switchWorkspace} />
}

export function WorkspaceSubmenu() {
    const { me, switchWorkspace } = useAuth()
    const t = useTranslations('mobileHome')
    const workspaces = useWorkspaces()
    return (
        <SubMenu label={workspaceLabel(me?.workspace, t)} icon="layers">
            <WorkspaceToggles current={me?.workspace} workspaces={workspaces} onSwitch={switchWorkspace} />
        </SubMenu>
    )
}

// Read again when the app comes back to the foreground, and when the phone moves to a workspace the
// list does not hold yet: one joined from an invitation, or from the web.
export function useWorkspaces(): WorkspaceSummary[] {
    const { me, session } = useAuth()
    const accessToken = session?.access_token
    const userId = session?.user.id
    const currentId = me?.workspace.id
    const persisted = useMemo(() => (userId ? cachedWorkspaces(userId) : undefined), [userId])
    const { value, reload } = useHub(accessToken && userId ? `workspaces:${userId}` : null, () => fetchWorkspaces({ accessToken: accessToken! }), { persisted })
    const workspaces = value ?? EMPTY_WORKSPACES
    const unknown = currentId !== undefined && value !== null && !workspaces.some(workspace => workspace.id === currentId)

    useEffect(() => {
        if (unknown) void reload()
    }, [unknown, currentId, reload])

    return workspaces
}

type WorkspaceSwitchProps = { current: WorkspaceSummary | undefined; workspaces: WorkspaceSummary[]; onSwitch: (workspaceId: number) => void }

function WorkspaceMenuView({ current, workspaces, onSwitch }: WorkspaceSwitchProps) {
    const theme = useTheme()
    const t = useTranslations('mobileHome')
    const name = workspaceLabel(current, t)
    const wordmark = useBrandWordmark({ height: GLASS_BUTTON_SIZE - 2 * spacing.md, maxWidth: 140 })

    return (
        <NativeMenu
            glass="capsule"
            label={t('workspace.menuLabel', { name })}
            trigger={
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: GLASS_BUTTON_SIZE, maxWidth: 180, paddingLeft: spacing.sm, paddingRight: spacing.md }}>
                    {wordmark ?? (
                        <>
                            <WorkspaceLogoBackup size={GLASS_BUTTON_SIZE - 2 * spacing.sm}>
                                <WorkspaceLogo workspace={current} size={GLASS_BUTTON_SIZE - 2 * spacing.sm} />
                            </WorkspaceLogoBackup>
                            <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flexShrink: 1 }}>
                                {name}
                            </AppText>
                        </>
                    )}
                    <Icon name="chevrons-up-down" size={13} color={theme.foreground} />
                </View>
            }
        >
            <WorkspaceToggles current={current} workspaces={workspaces} onSwitch={onSwitch} />
        </NativeMenu>
    )
}

function WorkspaceToggles({ current, workspaces, onSwitch }: WorkspaceSwitchProps) {
    const logoFiles = useWorkspaceLogoFiles(workspaces)
    const t = useTranslations('mobileHome')
    return workspaces.map(workspace => {
        const logoFile = logoFiles.get(workspace.id)
        return <MenuToggle key={workspace.id} label={workspaceLabel(workspace, t)} badge={logoFile ? { imageUri: logoFile } : { initials: workspaceInitials(workspace) }} isOn={workspace.id === current?.id} onChange={() => onSwitch(workspace.id)} />
    })
}
