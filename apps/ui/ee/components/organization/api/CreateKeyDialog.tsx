'use client'

import type { OrganizationApiAccess } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useId, useState, type FormEvent } from 'react'

import { CopyLine } from '@/components/dialogs/CopyLine'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { NewOrganizationApiKey } from '@/ee/services/organization-api-keys.service'
import { useErrorText } from '@/hooks/useErrorText'
import { KeyIcon, TriangleAlertIcon } from '@/lib/icons'
import { claudeMcpAddCommand } from '@/lib/mcp/connect'

import type { ConsoleResult } from '../types'
import { useHeldDialog, type Hold } from '../useHeldDialog'
import type { CreatedKey } from './useShownKey'

const EXPIRIES = ['never', '30', '90', '365'] as const
type Expiry = (typeof EXPIRIES)[number]

export type CreateApiKey = (input: NewOrganizationApiKey) => Promise<ConsoleResult<CreatedKey>>

type CreateKeyDialogProps = { open: boolean; onOpenChange: (open: boolean) => void; mcpUrl: string; serverName: string; onCreate: CreateApiKey }

export function CreateKeyDialog({ open, onOpenChange, mcpUrl, serverName, onCreate }: CreateKeyDialogProps) {
    const dialog = useHeldDialog(onOpenChange)
    return (
        <Dialog open={open} onOpenChange={dialog.onOpenChange}>
            <DialogContent className="sm:max-w-md">{open && <CreateKeySteps mcpUrl={mcpUrl} serverName={serverName} onCreate={onCreate} hold={dialog.hold} onClose={dialog.close} />}</DialogContent>
        </Dialog>
    )
}

// The key in clear lives in this step alone: the dialog closed, it is gone for good.
function CreateKeySteps({ mcpUrl, serverName, onCreate, hold, onClose }: Omit<CreateKeyDialogProps, 'open' | 'onOpenChange'> & { hold: Hold; onClose: () => void }) {
    const [created, setCreated] = useState<string | null>(null)
    if (created) return <CreatedKeyStep value={created} command={claudeMcpAddCommand(mcpUrl, created, serverName)} onDone={onClose} />
    return <CreateKeyForm onCreate={onCreate} hold={hold} onCreated={setCreated} onClose={onClose} />
}

function CreateKeyForm({ onCreate, hold, onCreated, onClose }: { onCreate: CreateApiKey; hold: Hold; onCreated: (key: string) => void; onClose: () => void }) {
    const t = useTranslations('organization.api.dialog')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const nameId = useId()
    const [name, setName] = useState('')
    const [access, setAccess] = useState<OrganizationApiAccess>('read')
    const [expiry, setExpiry] = useState<Expiry>('never')
    const [sending, setSending] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const expiryLabel = (option: Expiry) => (option === 'never' ? t('never') : t('days', { days: Number(option) }))

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (!name.trim() || sending) return
        setSending(true)
        setError(null)
        const result = await hold(() => onCreate({ name: name.trim(), access, expiresInDays: expiry === 'never' ? null : Number(expiry) }))
        setSending(false)
        if (result.ok) onCreated(result.key)
        else setError(errorText(result))
    }

    return (
        <form onSubmit={submit} className="contents">
            <DialogHeaderBar icon={KeyIcon} title={t('title')} description={t('description')} />
            <div className="space-y-4">
                <Input id={nameId} label={t('name')} placeholder={t('namePlaceholder')} autoFocus autoComplete="off" value={name} onChange={event => (setName(event.target.value), setError(null))} />
                <Field label={t('access')}>
                    <ChoiceCards
                        label={t('access')}
                        value={access}
                        onChange={setAccess}
                        options={[
                            { value: 'read', label: t('read.label'), summary: t('read.summary') },
                            { value: 'write', label: t('write.label'), summary: t('write.summary') },
                        ]}
                    />
                </Field>
                <Field label={t('expiry')}>
                    <Select value={expiry} onValueChange={next => setExpiry(next as Expiry)}>
                        <SelectTrigger aria-label={t('expiry')} className="w-full">
                            <SelectValue>{expiryLabel(expiry)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent position="popper">
                            {EXPIRIES.map(option => (
                                <SelectItem key={option} value={option}>
                                    {expiryLabel(option)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                {error && <p className="text-sm text-destructive">{error}</p>}
            </div>
            <DialogFooter>
                <Button type="button" variant="outline" disabled={sending} onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <Button type="submit" loading={sending} disabled={!name.trim()}>
                    {t('submit')}
                </Button>
            </DialogFooter>
        </form>
    )
}

function CreatedKeyStep({ value, command, onDone }: { value: string; command: string; onDone: () => void }) {
    const t = useTranslations('organization.api.dialog.created')
    return (
        <>
            <DialogHeaderBar icon={KeyIcon} title={t('title')} description={t('description')} />
            <div className="min-w-0 space-y-4">
                <Alert variant="warning" animated={false} glow={false}>
                    <TriangleAlertIcon />
                    <AlertDescription>{t('warning')}</AlertDescription>
                </Alert>
                <Field label={t('key')}>
                    <CopyLine value={value} label={t('copyKey')} />
                </Field>
                <Field label={t('claudeCode')}>
                    <CopyLine value={command} label={t('copyClaudeCode')} />
                </Field>
            </div>
            <DialogFooter>
                <Button type="button" onClick={onDone}>
                    {t('done')}
                </Button>
            </DialogFooter>
        </>
    )
}
