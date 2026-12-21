import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { useCan } from '@/auth/AuthProvider'
import { HOME_GUTTER } from '@/components/home/CoworkerRow'
import { InboxButton } from '@/components/home/InboxButton'
import { WorkspaceMenu } from '@/components/home/WorkspaceMenu'
import { useOptionalSide } from '@/components/layout/SideShell'
import { GlassButton } from '@/components/ui/GlassButton'
import { CircleTrigger, MenuItem, NativeMenu } from '@/components/ui/NativeMenu'
import { spacing } from '@/theme/tokens'

type HomeHeaderProps = {
    // The list beside the conversation on a wide window: ☰ folds its rail. A phone switches workspace here.
    sidebar?: boolean
    inboxCount: number
    onInbox: () => void
    onNewCoworker: () => void
    onFromTemplate: () => void
    onNewBox: () => void
}

export function HomeHeader({ sidebar = false, inboxCount, onInbox, onNewCoworker, onFromTemplate, onNewBox }: HomeHeaderProps) {
    const t = useTranslations('mobileHome')
    const tBoxes = useTranslations('mobileHome.boxes')
    const side = useOptionalSide()
    const tAccess = useTranslations('mobileCoworker.access')
    const createsCoworkers = useCan('coworkers.create')
    const createsBoxes = useCan('boxes.create')
    return (
        <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: HOME_GUTTER }}>
            {sidebar && side ? <GlassButton symbol="menu" label={t('rail.menu')} onPress={side.open ? side.hide : side.show} /> : <WorkspaceMenu />}

            <View style={{ flex: 1 }} />

            <InboxButton count={inboxCount} onPress={onInbox} />
            <NativeMenu glass="circle" label={t('add')} trigger={<CircleTrigger symbol="plus" />}>
                <MenuItem label={t('newCoworker')} icon="users" disabled={!createsCoworkers} subtitle={createsCoworkers ? undefined : tAccess('role')} onPress={onNewCoworker} />
                <MenuItem label={t('templates.fromTemplate')} icon="layout-grid" disabled={!createsCoworkers} subtitle={createsCoworkers ? undefined : tAccess('role')} onPress={onFromTemplate} />
                <MenuItem label={tBoxes('newBox')} icon="folder" disabled={!createsBoxes} subtitle={createsBoxes ? undefined : tAccess('role')} onPress={onNewBox} />
            </NativeMenu>
        </View>
    )
}
