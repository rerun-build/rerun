'use client'

import { Field } from '@/components/ui/field'
import { Segmented } from '@/components/ui/segmented'
import type { DesktopLinkTarget } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

export function LinkTargetField({ value, onChange }: { value: DesktopLinkTarget; onChange: (target: DesktopLinkTarget) => void }) {
    const t = useTranslations('desktopShell.settings')
    return (
        <Field orientation="row" label={t('links')} helperText={t('linksHint')}>
            <Segmented
                variant="compact"
                label={t('links')}
                value={value}
                onChange={onChange}
                options={[
                    { value: 'app', label: t('linksInApp') },
                    { value: 'browser', label: t('linksInBrowser') },
                ]}
            />
        </Field>
    )
}
