import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { useCan } from '@/auth/AuthProvider'
import { AccountMenu } from '@/components/home/AccountMenu'
import { HOME_GUTTER } from '@/components/home/CoworkerRow'
import { InboxButton } from '@/components/home/InboxButton'
import { useOptionalSide } from '@/components/layout/SideShell'
import { GlassButton } from '@/components/ui/GlassButton'
import { CircleTrigger, MenuItem, NativeMenu } from '@/components/ui/NativeMenu'
import { spacing } from '@/theme/tokens'

type HomeHeaderProps = {
    inboxCount: number
    onInbox: () => void
    onNewCoworker: () => void
    onNewBox: () => void
}

export function HomeHeader({ inboxCount, onInbox, onNewCoworker, onNewBox }: HomeHeaderProps) {
    const t = useTranslations('mobileHome')
    const tBoxes = useTranslations('mobileHome.boxes')
    const side = useOptionalSide()
    const tAccess = useTranslations('mobileCoworker.access')
    const createsCoworkers = useCan('coworkers.create')
    const createsBoxes = useCan('boxes.create')
    return (
        <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: HOME_GUTTER }}>
            {side ? <GlassButton symbol="menu" label={t('rail.menu')} onPress={side.open ? side.hide : side.show} /> : <AccountMenu />}

            <View style={{ flex: 1 }} />

            <InboxButton count={inboxCount} onPress={onInbox} />
            <NativeMenu glass="circle" label={t('add')} trigger={<CircleTrigger symbol="plus" />}>
                <MenuItem label={t('newCoworker')} icon="users" disabled={!createsCoworkers} subtitle={createsCoworkers ? undefined : tAccess('role')} onPress={onNewCoworker} />
                <MenuItem label={tBoxes('newBox')} icon="folder" disabled={!createsBoxes} subtitle={createsBoxes ? undefined : tAccess('role')} onPress={onNewBox} />
            </NativeMenu>
        </View>
    )
}
