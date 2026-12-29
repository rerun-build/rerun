'use client'

import { useStepper, StepTransition } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { useEffect } from 'react'

import { StepDialogHeader } from '@/components/dialogs/StepDialogHeader'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { MailIcon } from '@/lib/icons'

import type { CoworkerDomainViewProps } from './coworker-domain'
import { AddressPreview, DomainField, DomainRecords, useDomainForm } from './CoworkerDomainParts'

const STEPS = ['domain', 'records', 'live'] as const
const PREVIEWED = 3

type WizardProps = CoworkerDomainViewProps & { open: boolean; onOpenChange: (open: boolean) => void }

// The domain, its records, then every coworker on it: one step at a time, reopened where it was left.
export function CoworkerDomainWizard(props: WizardProps) {
    const { open, onOpenChange } = props
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">{open && <WizardSteps {...props} />}</DialogContent>
        </Dialog>
    )
}

function startStep(domain: CoworkerDomainViewProps['domain']): number {
    if (!domain) return 0
    return domain.status === 'verified' ? 2 : 1
}

function WizardSteps({ sharedDomain, domain, coworkers, checking, blockReason, onAdd, onCheck, onOpenChange }: WizardProps) {
    const t = useTranslations('workspace.settings.coworkerDomain')
    const tCommon = useTranslations('common')
    const tDomains = useTranslations('organization.domains')
    const stepper = useStepper(STEPS.length, startStep(domain))
    const form = useDomainForm(onAdd, stepper.goForward)
    const step = STEPS[stepper.index]
    const verified = domain?.status === 'verified'
    const close = () => onOpenChange(false)

    useEffect(() => {
        if (verified && step === 'records') stepper.goForward()
    }, [verified, step, stepper])

    const copy = {
        domain: { title: t('wizard.domainTitle'), description: t('wizard.domainDescription') },
        records: { title: t('wizard.recordsTitle'), description: t('wizard.recordsDescription') },
        live: { title: t('wizard.liveTitle'), description: undefined },
    }[step]

    return (
        <form onSubmit={form.submit} className="contents">
            <StepDialogHeader icon={MailIcon} count={STEPS.length} index={stepper.index} direction={stepper.direction} title={copy.title} description={copy.description} />
            <StepTransition stepKey={step} direction={stepper.direction} className="flex min-w-0 flex-col gap-4">
                {step === 'domain' && (
                    <>
                        <DomainField id="coworker-domain-wizard" form={form} autoFocus />
                        <AddressPreview coworkers={coworkers.slice(0, PREVIEWED)} domain={form.domain ?? sharedDomain} muted={!form.domain} />
                    </>
                )}
                {step === 'records' && domain && <DomainRecords domain={domain} />}
                {step === 'live' && domain && <AddressPreview coworkers={coworkers} domain={domain.domain} />}
            </StepTransition>
            <DialogFooter>
                {step === 'domain' && (
                    <>
                        <Button type="button" variant="outline" disabled={form.sending} onClick={close}>
                            {tCommon('cancel')}
                        </Button>
                        <Button type="submit" loading={form.sending} disabled={!form.canSubmit || !!blockReason}>
                            {t('next')}
                        </Button>
                    </>
                )}
                {step === 'records' && domain && (
                    <>
                        <Button type="button" variant="outline" onClick={close}>
                            {tCommon('cancel')}
                        </Button>
                        <Button type="button" loading={checking} disabled={!!blockReason} onClick={onCheck}>
                            {tDomains('check')}
                        </Button>
                    </>
                )}
                {step === 'live' && (
                    <Button type="button" onClick={close}>
                        {t('done')}
                    </Button>
                )}
            </DialogFooter>
        </form>
    )
}
