import type { MachineRestartMode } from '@rerun/contracts'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { cancelMachineRestart, restartMachine } from '@/api/machine'
import type { MachineRestartView } from '@/components/settings/machine/useMachineLine'
import { useMachineRequest } from '@/components/settings/machine/useMachineRequest'
import { ICON_ROW_INSET, Section, Separator, SettingsRow } from '@/components/ui/GroupedList'

// The restart of the machine, for whoever manages it. It asks first, and work in progress can end before
// it. A machine that looks at rest is asked to restart once idle: work started since is not cut.
export function RestartSection({ restart, onChanged }: { restart: MachineRestartView; onChanged: () => Promise<unknown> }) {
    const t = useTranslations('mobileSettings.machine.restart')
    const tCommon = useTranslations('mobileCommon')
    const { pending, send } = useMachineRequest(t('action'), onChanged)

    const start = (mode: MachineRestartMode) => () => send(caller => restartMachine(caller, mode))
    const cancel = { text: tCommon('actions.cancel'), style: 'cancel' } as const

    const askNow = () => Alert.alert(t('title'), t('stops'), [cancel, { text: t('now'), style: 'destructive', onPress: start('now') }])
    const ask = () =>
        restart.working
            ? Alert.alert(t('title'), t('stops'), [cancel, { text: t('now'), style: 'destructive', onPress: start('now') }, { text: t('whenIdle'), isPreferred: true, onPress: start('idle') }])
            : Alert.alert(t('title'), t('idle'), [cancel, { text: t('confirm'), isPreferred: true, onPress: start('idle') }])

    if (!restart.waiting) {
        return (
            <Section>
                <SettingsRow testID="machine-restart" icon="rotate-cw" label={t('action')} accessory="chevron" disabled={pending} onPress={ask} />
            </Section>
        )
    }
    return (
        <Section>
            <SettingsRow testID="machine-restart" icon="clock" label={t('scheduled')} />
            <Separator inset={ICON_ROW_INSET} />
            <SettingsRow testID="machine-restart-now" icon="rotate-cw" label={t('now')} accessory="chevron" disabled={pending} onPress={askNow} />
            <Separator inset={ICON_ROW_INSET} />
            <SettingsRow testID="machine-restart-cancel" icon="x" label={t('cancel')} disabled={pending} onPress={() => send(cancelMachineRestart)} />
        </Section>
    )
}
