'use client'

import { useTranslations } from 'next-intl'

import { Field } from '@/components/ui/field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { MailIcon } from '@/lib/icons'

import type { CoworkerEmailViewProps } from './coworker-email'
import { AddressField, CopyAddressButton, RemoveSenderButton, SenderInput, SenderNameInput, UnknownSendersSegmented } from './CoworkerEmailParts'

// The coworker's own address under its name: copied in one click, or opened on who may write to it.
export function CoworkerEmailLine(props: CoworkerEmailViewProps) {
    const t = useTranslations('agent.coworkerEmail')
    const { email } = props

    return (
        <div className="flex max-w-full items-center justify-center">
            <Popover>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        aria-label={t('open', { address: email.address })}
                        className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 font-mono text-xs text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground"
                    >
                        <MailIcon className="size-3 shrink-0" />
                        <span className="truncate">{email.address}</span>
                    </button>
                </PopoverTrigger>
                <PopoverContent side="bottom" align="center" aria-label={t('title')} className="w-80 max-w-[calc(100vw-24px)] p-0">
                    <CoworkerEmailSettings {...props} />
                </PopoverContent>
            </Popover>
            <CopyAddressButton address={email.address} variant="ghost" />
        </div>
    )
}

function CoworkerEmailSettings({ name, email, onChange, manageReason }: CoworkerEmailViewProps) {
    const t = useTranslations('agent.coworkerEmail')
    const remove = (sender: string) => onChange({ ...email, allowedSenders: email.allowedSenders.filter(item => item !== sender) })

    return (
        <div className="flex flex-col gap-4 p-4">
            <Field label={t('addressLabel', { name })}>
                <AddressField address={email.address} locked />
            </Field>
            <Field label={t('senderNameLabel')}>
                <SenderNameInput value={email.senderName} coworkerName={name} manageReason={manageReason} onSave={senderName => onChange({ ...email, senderName })} />
            </Field>
            <Field label={t('allowedLabel')} helperText={t('allowedHelper')}>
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
            <Field label={t('unknownLabel')}>
                <UnknownSendersSegmented value={email.unknownSenders} manageReason={manageReason} onChange={unknownSenders => onChange({ ...email, unknownSenders })} />
            </Field>
        </div>
    )
}
