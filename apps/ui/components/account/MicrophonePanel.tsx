'use client'

import { PanelList, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { PanelRow } from '@/components/ui/panel-row'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { MicIcon } from '@/lib/icons'
import { setMicrophone, useMicrophone, useMicrophones } from '@/lib/voice/microphone'

const SYSTEM_DEFAULT = 'system'
// A microphone's name can be long: its text may shrink, so the list stays on screen and the name ends in an ellipsis.
const SHRINKING_ITEM = '*:[span]:last:min-w-0'

// Applies at once and stays on this device, like Display above it.
export function MicrophonePanel() {
    const t = useTranslations('account.microphone')
    const tDisplay = useTranslations('account.display')
    const chosen = useMicrophone()
    const { microphones, unlock } = useMicrophones()
    // A microphone that is unplugged records from the default: the picker says so, and keeps the choice.
    const value = chosen && microphones.some(microphone => microphone.deviceId === chosen) ? chosen : SYSTEM_DEFAULT

    return (
        <PanelSection label={t('title')} description={tDisplay('thisDevice')}>
            <PanelList>
                <PanelRow
                    icon={MicIcon}
                    title={t('input')}
                    actions={
                        <Select value={value} onValueChange={next => setMicrophone(next === SYSTEM_DEFAULT ? null : next)} onOpenChange={open => open && void unlock()}>
                            <SelectTrigger id="account-microphone" aria-label={t('input')} className="w-44 shrink-0 sm:w-56">
                                <SelectValue className="min-w-0" />
                            </SelectTrigger>
                            <SelectContent position="popper" align="end" className="max-w-(--radix-select-content-available-width)">
                                <SelectItem value={SYSTEM_DEFAULT} className={SHRINKING_ITEM}>
                                    <span className="min-w-0 truncate">{t('systemDefault')}</span>
                                </SelectItem>
                                {microphones.map((microphone, index) => (
                                    <SelectItem key={microphone.deviceId} value={microphone.deviceId} className={SHRINKING_ITEM}>
                                        <span className="min-w-0 truncate">{microphone.label || t('numbered', { index: index + 1 })}</span>
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    }
                />
            </PanelList>
        </PanelSection>
    )
}
