'use client'

import { useTranslations } from 'next-intl'

import { PanelSection } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { MailIcon } from '@/lib/icons'

// One switch for the whole workspace, Chief of Staff included: off, no coworker's address wakes it,
// whatever each one says.
export function WorkspaceInboundMail({ receives, onChange, disabledReason }: { receives: boolean; onChange: (receives: boolean) => void; disabledReason?: string }) {
    const t = useTranslations('workspace.settings.inboundMail')
    return (
        <PanelSection label={t('label')}>
            <PanelToggle icon={MailIcon} title={t('title')} description={t('description')} checked={receives} onCheckedChange={onChange} disabledReason={disabledReason} />
        </PanelSection>
    )
}
