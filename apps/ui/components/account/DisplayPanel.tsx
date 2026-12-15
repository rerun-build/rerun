'use client'

import { ThemeToggle } from '@rerun/ui/theme'
import { useClientValue } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { LinkTargetField } from '@/components/desktop-shell/browser/LinkTargetField'
import { HolidayThemeField } from '@/components/settings/HolidayThemeField'
import { ReduceMotionField } from '@/components/settings/ReduceMotionField'
import { Field } from '@/components/ui/field'
import { Segmented } from '@/components/ui/segmented'
import { setLinkTarget, useLinkTarget } from '@/lib/browser/link-target'
import { setChatTextSize, useChatTextSize } from '@/lib/chat/chat-text-size'
import { isDesktopShell } from '@/lib/desktop-shell/client'
import { CHAT_TEXT_SIZES } from '@/lib/chat/chat-text-size-keys'

const OPTION_LABEL = { small: 'small', default: 'default', large: 'large' } as const

// Every row applies at once and stays on this device: there is nothing to save.
export function DisplayPanel() {
    const t = useTranslations('account.display')
    const size = useChatTextSize()
    const linkTarget = useLinkTarget()
    // The desktop app keeps its own choice, under Desktop app.
    const desktop = useClientValue(isDesktopShell, false)
    return (
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-5">
            <Field orientation="row" label={t('theme')}>
                <ThemeToggle className="shrink-0 shadow-none" />
            </Field>
            <Field orientation="row" label={t('chatTextSize')} helperText={t('chatTextSizeHint')}>
                <Segmented
                    variant="compact"
                    label={t('chatTextSize')}
                    value={size}
                    onChange={setChatTextSize}
                    options={CHAT_TEXT_SIZES.map(value => ({ value, label: t(OPTION_LABEL[value]) }))}
                />
            </Field>
            {!desktop && <LinkTargetField value={linkTarget} onChange={setLinkTarget} />}
            <ReduceMotionField />
            <HolidayThemeField />
        </div>
    )
}
