'use client'

import { ThemeToggle } from '@rerun/ui/theme'
import { useClientValue } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { LinkTargetField } from '@/components/desktop-shell/browser/LinkTargetField'
import { HolidayThemeField } from '@/components/settings/HolidayThemeField'
import { ReduceMotionField } from '@/components/settings/ReduceMotionField'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import { useModKeyLabel } from '@/hooks/useModKeyLabel'
import { setLinkTarget, useLinkTarget } from '@/lib/browser/link-target'
import { setChatTextSize, useChatTextSize } from '@/lib/chat/chat-text-size'
import { isDesktopShell } from '@/lib/desktop-shell/client'
import { CHAT_TEXT_SIZES } from '@/lib/chat/chat-text-size-keys'
import { ENTER_KEY_MODES, setEnterKey, useEnterKey } from '@/lib/chat/enter-key'

const OPTION_LABEL = { small: 'small', default: 'default', large: 'large' } as const
const ENTER_KEY_LABEL = { send: 'enterKeySend', newline: 'enterKeyNewLine' } as const

// Every row applies at once and stays on this device: there is nothing to save.
export function DisplayPanel() {
    const t = useTranslations('account.display')
    const size = useChatTextSize()
    const enterKey = useEnterKey()
    const mod = useModKeyLabel()
    const linkTarget = useLinkTarget()
    // The desktop app keeps its own choice, under Desktop app.
    const desktop = useClientValue(isDesktopShell, false)
    return (
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-5">
            <PanelList>
                <PanelRow title={t('theme')} actions={<ThemeToggle className="shrink-0 shadow-none" />} />
                <PanelRow
                    title={t('chatTextSize')}
                    description={t('chatTextSizeHint')}
                    actions={<Segmented variant="compact" label={t('chatTextSize')} value={size} onChange={setChatTextSize} options={CHAT_TEXT_SIZES.map(value => ({ value, label: t(OPTION_LABEL[value]) }))} />}
                />
                <PanelRow
                    title={t('enterKey')}
                    description={enterKey === 'newline' ? t('enterKeyNewLineHint', { mod }) : t('enterKeySendHint')}
                    actions={<Segmented variant="compact" label={t('enterKey')} value={enterKey} onChange={setEnterKey} options={ENTER_KEY_MODES.map(value => ({ value, label: t(ENTER_KEY_LABEL[value]) }))} />}
                />
                {!desktop && <LinkTargetField value={linkTarget} onChange={setLinkTarget} />}
            </PanelList>
            <PanelList>
                <ReduceMotionField />
                <HolidayThemeField />
            </PanelList>
        </div>
    )
}
