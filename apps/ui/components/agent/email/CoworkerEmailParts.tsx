'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Tooltip, TooltipContent, TooltipDisabledReason, TooltipTrigger } from '@/components/ui/tooltip'
import { CopyIcon, LockIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useCopy } from '@/lib/use-copy'

import { checkSender, UNKNOWN_SENDER_POLICIES, type UnknownSenderPolicy } from '@/lib/email/coworker-senders'

export function CopyAddressButton({ address, variant = 'outline' }: { address: string; variant?: 'outline' | 'ghost' }) {
    const t = useTranslations('agent.coworkerEmail')
    const { copied, copy } = useCopy()
    return (
        <Button size="icon-sm" variant={variant} aria-label={t('copy')} className="shrink-0" onClick={() => copy(address)}>
            {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-3.5" />}
        </Button>
    )
}

// `locked`: the address is confirmed, a rename leaves it as it is.
export function AddressField({ address, locked, className }: { address: string; locked?: boolean; className?: string }) {
    const t = useTranslations('agent.coworkerEmail')
    return (
        <div className={cn('flex items-center gap-1.5', className)}>
            <code className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md border border-input bg-muted/40 px-3 font-mono text-xs">
                <span className="truncate">{address}</span>
                {locked && (
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <span role="img" aria-label={t('locked')} className="ms-auto flex shrink-0 text-muted-foreground">
                                <LockIcon className="size-3" />
                            </span>
                        </TooltipTrigger>
                        <TooltipContent>{t('locked')}</TooltipContent>
                    </Tooltip>
                )}
            </code>
            <CopyAddressButton address={address} />
        </div>
    )
}

export function UnknownSendersSegmented({ value, onChange, manageReason, variant = 'field' }: { value: UnknownSenderPolicy; onChange: (value: UnknownSenderPolicy) => void; manageReason?: string; variant?: 'field' | 'compact' }) {
    const t = useTranslations('agent.coworkerEmail')
    return (
        <TooltipDisabledReason reason={manageReason}>
            <Segmented variant={variant} label={t('unknownLabel')} options={UNKNOWN_SENDER_POLICIES.map(value => ({ value, label: t(`unknown.${value}`) }))} value={value} onChange={onChange} disabled={!!manageReason} />
        </TooltipDisabledReason>
    )
}

export function RemoveSenderButton({ sender, onRemove, manageReason }: { sender: string; onRemove: () => void; manageReason?: string }) {
    const t = useTranslations('agent.coworkerEmail')
    return (
        <TooltipDisabledReason reason={manageReason}>
            <Button size="icon-xs" variant="ghost" aria-label={t('remove', { sender })} className="shrink-0 text-muted-foreground" disabled={!!manageReason} onClick={onRemove}>
                <XIcon />
            </Button>
        </TooltipDisabledReason>
    )
}

// Saved when the field is left or on Enter, the way a name is typed: not at each key. Emptied, the
// coworker signs with its own name, the placeholder.
export function SenderNameInput({ value, coworkerName, onSave, manageReason }: { value: string | null; coworkerName: string; onSave: (senderName: string | null) => void; manageReason?: string }) {
    const t = useTranslations('agent.coworkerEmail')
    const [draft, setDraft] = useState(value ?? '')
    const [saved, setSaved] = useState(value)
    if (saved !== value) {
        setSaved(value)
        setDraft(value ?? '')
    }

    const save = () => {
        const next = draft.trim() || null
        if (next !== value) onSave(next)
    }

    return (
        <TooltipDisabledReason reason={manageReason}>
            <Input
                value={draft}
                onChange={event => setDraft(event.target.value)}
                onBlur={save}
                onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur()
                    if (event.key === 'Escape') setDraft(value ?? '')
                }}
                placeholder={coworkerName}
                aria-label={t('senderNameLabel')}
                maxLength={64}
                disabled={!!manageReason}
                className="h-8 text-xs"
                autoComplete="off"
            />
        </TooltipDisabledReason>
    )
}

// Checked on submit only: a half-typed address is not an error yet.
export function SenderInput({ allowed, onAdd, manageReason, autoFocus, onCancel }: { allowed: readonly string[]; onAdd: (sender: string) => void; manageReason?: string; autoFocus?: boolean; onCancel?: () => void }) {
    const t = useTranslations('agent.coworkerEmail')
    const [draft, setDraft] = useState('')
    const [error, setError] = useState<'invalid' | 'duplicate' | null>(null)

    const submit = (event: FormEvent) => {
        event.preventDefault()
        const check = checkSender(draft, allowed)
        if (!check.ok) {
            setError(check.reason)
            return
        }
        onAdd(check.sender)
        setDraft('')
        setError(null)
    }

    return (
        <form onSubmit={submit} className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5">
                <Input
                    value={draft}
                    onChange={event => {
                        setDraft(event.target.value)
                        setError(null)
                    }}
                    onKeyDown={event => {
                        if (event.key === 'Escape') onCancel?.()
                    }}
                    placeholder={t('addPlaceholder')}
                    aria-label={t('addSender')}
                    aria-invalid={!!error}
                    disabled={!!manageReason}
                    autoFocus={autoFocus}
                    className="h-8 min-w-0 flex-1 text-xs"
                    inputMode="email"
                    autoComplete="off"
                />
                <TooltipDisabledReason reason={manageReason}>
                    <Button type="submit" size="sm" variant="outline" disabled={!!manageReason || !draft.trim()}>
                        {t('add')}
                    </Button>
                </TooltipDisabledReason>
            </div>
            {error && <p className="text-xs text-destructive">{t(`senderError.${error}`)}</p>}
        </form>
    )
}
