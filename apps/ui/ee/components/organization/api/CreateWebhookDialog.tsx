'use client'

import { ORGANIZATION_WEBHOOK_EVENTS, WEBHOOK_MAX_ATTEMPTS, type OrganizationWebhookEventType } from '@rerun/contracts'
import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useId, useState, type FormEvent } from 'react'

import { CopyLine } from '@/components/dialogs/CopyLine'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { EventPicker } from '@/components/dialogs/webhooks/EventPicker'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useErrorText } from '@/hooks/useErrorText'
import { TriangleAlertIcon, WebhookIcon } from '@/lib/icons'

import type { ConsoleResult } from '../types'
import { useHeldDialog, type Hold } from '../useHeldDialog'

export type CreateWebhook = (input: { name: string; url: string; events: string[] }) => Promise<ConsoleResult<{ secret: string }>>

// What went wrong, what waits for someone, and a client that is ready.
const STARTER_EVENTS = ['workspace.ready', 'workspace.setup_failed', 'run.failed', 'approval.requested', 'question.asked', 'credential.requested']

const SETUP_WORDS = { 'workspace.ready': 'ready', 'workspace.setup_failed': 'setupFailed' } as const satisfies Record<OrganizationWebhookEventType, string>

type CreateWebhookDialogProps = { open: boolean; onOpenChange: (open: boolean) => void; brandName: string; onCreate: CreateWebhook }

export function CreateWebhookDialog({ open, onOpenChange, brandName, onCreate }: CreateWebhookDialogProps) {
    const dialog = useHeldDialog(onOpenChange)
    return (
        <Dialog open={open} onOpenChange={dialog.onOpenChange}>
            <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-lg">{open && <CreateWebhookSteps brandName={brandName} onCreate={onCreate} hold={dialog.hold} onClose={dialog.close} />}</DialogContent>
        </Dialog>
    )
}

type StepsProps = { brandName: string; onCreate: CreateWebhook; hold: Hold; onClose: () => void }

// The secret in clear lives in this step alone: the dialog closed, it is gone for good.
function CreateWebhookSteps(props: StepsProps) {
    const [secret, setSecret] = useState<string | null>(null)
    return secret ? <CreatedSecret value={secret} onDone={props.onClose} /> : <CreateWebhookForm {...props} onCreated={setSecret} />
}

function CreateWebhookForm({ brandName, onCreate, hold, onClose, onCreated }: StepsProps & { onCreated: (secret: string) => void }) {
    const t = useTranslations('organization.api.developers')
    const tWebhooks = useTranslations('dialogs.webhooks')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const nameId = useId()
    const urlId = useId()
    const [name, setName] = useState('')
    const [url, setUrl] = useState('')
    const [events, setEvents] = useState<string[]>(STARTER_EVENTS)
    const [sending, setSending] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const ready = !!name.trim() && !!url.trim() && events.length > 0
    const toggle = (event: string) => setEvents(current => (current.includes(event) ? current.filter(each => each !== event) : [...current, event]))

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (!ready || sending) return
        setSending(true)
        setError(null)
        const result = await hold(() => onCreate({ name: name.trim(), url: url.trim(), events }))
        setSending(false)
        if (result.ok) onCreated(result.secret)
        else setError(errorText(result))
    }

    return (
        <form noValidate onSubmit={submit} className="contents">
            <DialogHeaderBar icon={WebhookIcon} title={t('add')} description={t('dialog.description', { brand: brandName })} />
            <ScrollFade className="-mx-1 min-h-0 flex-1 px-1 py-1">
                <div className="space-y-5">
                    <Field label={tWebhooks('new.name')} htmlFor={nameId}>
                        <Input id={nameId} value={name} onChange={event => setName(event.target.value)} placeholder={tWebhooks('new.namePlaceholder')} maxLength={80} autoFocus autoComplete="off" />
                    </Field>
                    <Field label={tWebhooks('new.url')} htmlFor={urlId} helperText={tWebhooks('new.urlHelp', { brand: brandName, attempts: WEBHOOK_MAX_ATTEMPTS })}>
                        <Input id={urlId} type="url" inputMode="url" dir="ltr" value={url} onChange={event => setUrl(event.target.value)} placeholder={tWebhooks('new.urlPlaceholder')} className="font-mono text-xs" autoComplete="off" />
                    </Field>
                    <Field label={t('dialog.setupEvents')}>
                        <div className="space-y-2">
                            {ORGANIZATION_WEBHOOK_EVENTS.map(event => (
                                <label key={event} className="flex items-start gap-2.5">
                                    <Checkbox size="sm" checked={events.includes(event)} onCheckedChange={() => toggle(event)} className="mt-[3px]" />
                                    <span className="min-w-0">
                                        <span className="block font-mono text-[13px] font-semibold break-all">{event}</span>
                                        <span className="block text-xs text-muted-foreground">{t(`dialog.${SETUP_WORDS[event]}`)}</span>
                                    </span>
                                </label>
                            ))}
                        </div>
                    </Field>
                    <Field label={t('dialog.clientEvents')} error={events.length === 0 ? tWebhooks('events.needsOne') : undefined}>
                        <EventPicker selected={events} onChange={setEvents} />
                    </Field>
                </div>
            </ScrollFade>
            {error && (
                <p role="alert" className="text-sm text-destructive">
                    {error}
                </p>
            )}
            <DialogFooter>
                <Button type="button" variant="outline" disabled={sending} onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <Button type="submit" loading={sending} disabled={!ready}>
                    {tWebhooks('new.create')}
                </Button>
            </DialogFooter>
        </form>
    )
}

function CreatedSecret({ value, onDone }: { value: string; onDone: () => void }) {
    const t = useTranslations('organization.api.developers.created')
    return (
        <>
            <DialogHeaderBar icon={WebhookIcon} title={t('title')} description={t('description')} />
            <div className="min-w-0 space-y-4">
                <Alert variant="warning" animated={false} glow={false}>
                    <TriangleAlertIcon />
                    <AlertDescription>{t('warning')}</AlertDescription>
                </Alert>
                <Field label={t('secret')}>
                    <CopyLine value={value} label={t('copySecret')} />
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
