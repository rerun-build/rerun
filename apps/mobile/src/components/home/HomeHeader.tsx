import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AccountMenu } from '@/components/home/AccountMenu'
import { HOME_GUTTER } from '@/components/home/CoworkerRow'
import { InboxButton } from '@/components/home/InboxButton'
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
    return (
        <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: HOME_GUTTER }}>
            <AccountMenu />

            <View style={{ flex: 1 }} />

            <InboxButton count={inboxCount} onPress={onInbox} />
            <NativeMenu glass="circle" label={t('add')} trigger={<CircleTrigger symbol="plus" />}>
                <MenuItem label={t('newCoworker')} icon="users" onPress={onNewCoworker} />
                <MenuItem label={tBoxes('newBox')} icon="folder" onPress={onNewBox} />
            </NativeMenu>
        </View>
    )
}
