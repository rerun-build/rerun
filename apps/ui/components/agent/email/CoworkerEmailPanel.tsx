'use client'

import { COWORKER_MAIL_LEVELS, type CoworkerMailLevel } from '@rerun/contracts'
import { PanelRadioGroup } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'

import { Field } from '@/components/ui/field'
import { PanelRow } from '@/components/ui/panel-row'
import { MailIcon, ShieldCheckIcon, ZapOffIcon } from '@/lib/icons'

import type { CoworkerEmailViewProps } from './coworker-email'
import { AddressField, NewAddressButton, RemoveSenderButton, SenderInput, SenderNameInput, UnknownSendersSegmented } from './CoworkerEmailParts'

// The popover of a coworker's address: the address itself, who may write to it, and what a mail may
// make the coworker do, picked as one of three levels.
export function CoworkerEmailPanel(props: CoworkerEmailViewProps) {
    return (
        <div className="flex flex-col gap-4 p-4">
            <AddressBlock {...props} />
            <LevelsLayout {...props} />
        </div>
    )
}

function AddressBlock({ name, email, onChange, onNewAddress, manageReason }: CoworkerEmailViewProps) {
    const t = useTranslations('agent.coworkerEmail')
    return (
        <div className="flex flex-col gap-4">
            <Field label={t('addressLabel', { name })}>
                <div className="flex flex-col gap-1">
                    <AddressField address={email.address} />
                    <NewAddressButton onConfirm={onNewAddress} manageReason={manageReason} />
                </div>
            </Field>
            <Field label={t('senderNameLabel')}>
                <SenderNameInput value={email.senderName} coworkerName={name} manageReason={manageReason} onSave={senderName => onChange({ ...email, senderName })} />
            </Field>
        </div>
    )
}

function AllowedSenders({ email, onChange, manageReason, label }: CoworkerEmailViewProps & { label: string }) {
    const remove = (sender: string) => onChange({ ...email, allowedSenders: email.allowedSenders.filter(item => item !== sender) })
    return (
        <Field label={label}>
            <div className="flex flex-col gap-2">
                {email.allowedSenders.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5">
                        {email.allowedSenders.map(sender => (
                            <li key={sender} className="flex min-w-0 max-w-full items-center gap-0.5 rounded-full border border-border py-0.5 ps-2.5 pe-0.5 text-xs">
                                <span className="truncate">{sender}</span>
                                <RemoveSenderButton sender={sender} manageReason={manageReason} onRemove={() => remove(sender)} />
                            </li>
                        ))}
                    </ul>
                )}
                <SenderInput allowed={email.allowedSenders} manageReason={manageReason} onAdd={sender => onChange({ ...email, allowedSenders: [...email.allowedSenders, sender] })} />
            </div>
        </Field>
    )
}

const LEVEL_ICONS = { open: MailIcon, strict: ShieldCheckIcon, off: ZapOffIcon } as const

// Each level says in a line what it lets in; the list stays to fill, and at `open` what a stranger's
// mail does. Strict ignores strangers on its own, keeping the choice for a return to `open`.
function LevelsLayout(props: CoworkerEmailViewProps) {
    const t = useTranslations('agent.coworkerEmail')
    const { workspaceReceives, email, onChange, manageReason } = props
    const level: CoworkerMailLevel = workspaceReceives ? email.level : 'off'
    return (
        <>
            <div className="flex flex-col gap-1.5">
                <PanelRadioGroup label={t('levelLabel')}>
                    {COWORKER_MAIL_LEVELS.map(value => (
                        <PanelRow key={value} icon={LEVEL_ICONS[value]} title={t(`level.${value}.title`)} description={t(`level.${value}.description`)} checked={level === value} onClick={() => value !== email.level && onChange({ ...email, level: value })} disabled={!workspaceReceives || !!manageReason} />
                    ))}
                </PanelRadioGroup>
                {!workspaceReceives && <p className="text-xs text-muted-foreground">{t('offForWorkspace')}</p>}
            </div>
            <AnimatedSize>
                {level !== 'off' && (
                    <div className="flex flex-col gap-4">
                        <AllowedSenders {...props} label={level === 'open' ? t('allowedLabel') : t('listLabel')} />
                        {level === 'open' && (
                            <Field label={t('unknownLabel')}>
                                <UnknownSendersSegmented value={email.unknownSenders} manageReason={manageReason} onChange={unknownSenders => onChange({ ...email, unknownSenders })} />
                            </Field>
                        )}
                    </div>
                )}
            </AnimatedSize>
        </>
    )
}
