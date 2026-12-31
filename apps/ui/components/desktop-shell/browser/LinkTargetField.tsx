'use client'

import { PanelRow } from '@/components/ui/panel-row'
import type { LucideIcon } from '@/lib/icons'
import { Segmented } from '@/components/ui/segmented'
import type { DesktopLinkTarget } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

export function LinkTargetField({ icon, description, value, onChange }: { icon: LucideIcon; description?: string; value: DesktopLinkTarget; onChange: (target: DesktopLinkTarget) => void }) {
    const t = useTranslations('desktopShell.settings')
    return (
        <PanelRow
            icon={icon}
            title={t('links')}
            description={description}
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
