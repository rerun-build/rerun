'use client'

import { ThemeToggle } from '@rerun/ui/theme'
import { useTranslations } from 'next-intl'

import { HolidayThemeField } from '@/components/settings/HolidayThemeField'
import { ReduceMotionField } from '@/components/settings/ReduceMotionField'
import { Field } from '@/components/ui/field'
import { Segmented } from '@/components/ui/segmented'
import { setChatTextSize, useChatTextSize } from '@/lib/chat/chat-text-size'
import { CHAT_TEXT_SIZES } from '@/lib/chat/chat-text-size-keys'

const OPTION_LABEL = { small: 'small', default: 'default', large: 'large' } as const

// Every row applies at once and stays on this device: there is nothing to save.
export function DisplayPanel() {
    const t = useTranslations('account.display')
    const size = useChatTextSize()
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
            <ReduceMotionField />
            <HolidayThemeField />
        </div>
    )
}
