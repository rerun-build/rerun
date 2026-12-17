'use client'

import { PanelRow } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import type { DesktopLinkTarget } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

export function LinkTargetField({ value, onChange }: { value: DesktopLinkTarget; onChange: (target: DesktopLinkTarget) => void }) {
    const t = useTranslations('desktopShell.settings')
    return (
        <PanelRow
            title={t('links')}
            description={t('linksHint')}
            actions={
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
            }
        />
    )
}
