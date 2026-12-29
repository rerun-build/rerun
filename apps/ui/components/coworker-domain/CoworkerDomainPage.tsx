'use client'

import { Icon, PanelList, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { GlobeIcon, MailIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { CoworkerDomainViewProps } from './coworker-domain'
import { AddressPreview, CheckButton, DomainMenu, DomainStatusChip } from './CoworkerDomainParts'
import { CoworkerDomainWizard } from './CoworkerDomainWizard'

// The domain the addresses are on: Rerun's until the workspace adds its own, then that one and where it stands.
function DomainSection({ sharedDomain, domain, checking, blockReason, onUpgrade, onCheck, onRemove, onOpenWizard }: Pick<CoworkerDomainViewProps, 'sharedDomain' | 'domain' | 'checking' | 'blockReason' | 'onUpgrade' | 'onCheck' | 'onRemove'> & { onOpenWizard: () => void }) {
    const t = useTranslations('workspace.settings.coworkerDomain')
    const tCoworker = useTranslations('organization.domains.coworkerEmail')
    const verified = domain?.status === 'verified'
    // A row of one line is barely taller than the tile: the padding gives it room.
    const leading = <Icon icon={GlobeIcon} size="md" />
    const rowClass = 'py-2'
    return (
        <PanelSection
            label={t('domainSection')}
            aside={
                !domain && (
                    <TooltipDisabledReason reason={blockReason}>
                        <Button variant="outline" size="sm" disabled={!!blockReason && !onUpgrade} className={cn(blockReason && 'opacity-50')} onClick={blockReason ? onUpgrade : onOpenWizard}>
                            <MailIcon />
                            {tCoworker('add')}
                        </Button>
                    </TooltipDisabledReason>
                )
            }
        >
            <PanelList>
                {domain ? (
                    <PanelRow
                        leading={leading}
                        className={rowClass}
                        title={<span className="font-mono">{domain.domain}</span>}
                        description={verified ? undefined : (domain.problem ?? undefined)}
                        actions={
                            <>
                                {/* With the actions, not beside the title: on a narrow page they wrap under the domain and leave it whole. */}
                                <DomainStatusChip status={domain.status} />
                                {!verified && (
                                    <>
                                        <CheckButton checking={checking} blockReason={blockReason} onCheck={onCheck} />
                                        <Button variant="outline" size="sm" onClick={onOpenWizard}>
                                            {t('wizard.recordsTitle')}
                                        </Button>
                                    </>
                                )}
                                <DomainMenu domain={domain.domain} onRemove={onRemove} />
                            </>
                        }
                    />
                ) : (
                    <PanelRow leading={leading} className={rowClass} title={<span className="font-mono">{sharedDomain}</span>} />
                )}
            </PanelList>
        </PanelSection>
    )
}

// The Email page of Settings: the domain the workspace's coworkers' addresses are on, then each
// coworker's address on it.
export function CoworkerDomainPage(props: CoworkerDomainViewProps) {
    const t = useTranslations('workspace.settings.coworkerDomain')
    const { sharedDomain, domain, coworkers } = props
    const [wizardOpen, setWizardOpen] = useState(false)
    const verified = domain?.status === 'verified'

    return (
        <div className="flex flex-col gap-8 px-4 pt-2 pb-8">
            <DomainSection {...props} onOpenWizard={() => setWizardOpen(true)} />
            <PanelSection label={t('coworkersSection')}>
                <AddressPreview coworkers={coworkers} domain={verified ? domain.domain : sharedDomain} copyable />
            </PanelSection>
            <CoworkerDomainWizard {...props} open={wizardOpen} onOpenChange={setWizardOpen} />
        </div>
    )
}
