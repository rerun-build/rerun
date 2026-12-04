'use client'

import { ORGANIZATION_API_KEY_PREFIX, type OrganizationApiAccess } from '@rerun/contracts'
import { longDate, timeAgo } from '@rerun/i18n/format'
import { Badge } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useId, useState, type FormEvent } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { CopyLine } from '@/components/dialogs/CopyLine'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ChoiceCards } from '@/components/ui/choice-cards'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { NewOrganizationApiKey, OrganizationApiKeyEntry } from '@/ee/services/organization-api-keys.service'
import { useErrorText } from '@/hooks/useErrorText'
import { BanIcon, ExternalLinkIcon, KeyIcon, PlusIcon, TriangleAlertIcon } from '@/lib/icons'
import { claudeMcpAddCommand } from '@/lib/mcp/connect'
import { docsUrl } from '@/lib/site'

import { Heading, Page, Section } from './parts'
import type { ConsoleResult, WriteBlock } from './types'
import { useBlockReason } from './useBlockReason'
import { useHeldDialog, type Hold } from './useHeldDialog'

const PLACEHOLDER_KEY = `${ORGANIZATION_API_KEY_PREFIX}...`
const ACCESS_TONE = { read: 'green', write: 'orange' } as const
const EXPIRIES = ['never', '30', '90', '365'] as const
type Expiry = (typeof EXPIRIES)[number]

type ApiViewProps = {
    restUrl: string
    mcpUrl: string
    // What an MCP client lists the server under.
    serverName: string
    keys: OrganizationApiKeyEntry[]
    block: WriteBlock | null
    // Revoking stays open to the owner of a suspended organization, whose keys still read.
    revokeBlock: WriteBlock | null
    onCreate: (input: NewOrganizationApiKey) => Promise<ConsoleResult<{ key: string }>>
    onRevoke: (key: OrganizationApiKeyEntry) => void
}

export function ApiView({ restUrl, mcpUrl, serverName, keys, block, revokeBlock, onCreate, onRevoke }: ApiViewProps) {
    const t = useTranslations('organization.api')
    const blockReason = useBlockReason(block)
    const revokeReason = useBlockReason(revokeBlock)
    const [creating, setCreating] = useState(false)
    const [revoking, setRevoking] = useState<OrganizationApiKeyEntry | null>(null)

    return (
        <Page width="max-w-3xl">
            <div className="space-y-10">
                <Heading title={t('title')} meta={t('hint')} actions={<ReferenceLink />} />
                <Section title={t('connect.title')}>
                    <ConnectLine label={t('connect.rest')} value={restUrl} copyLabel={t('connect.copyRest')} />
                    <ConnectLine label={t('connect.mcp')} value={mcpUrl} copyLabel={t('connect.copyMcp')} />
                    <ConnectLine label={t('connect.claudeCode')} value={claudeMcpAddCommand(mcpUrl, PLACEHOLDER_KEY, serverName)} copyLabel={t('connect.copyClaudeCode')} />
                    <ConnectLine label={t('connect.curl')} value={curlCommand(restUrl, PLACEHOLDER_KEY)} copyLabel={t('connect.copyCurl')} />
                </Section>
                <Section
                    title={t('keys.title')}
                    meta={keys.length}
                    actions={
                        <TooltipDisabledReason reason={blockReason}>
                            <Button variant="outline" size="sm" disabled={!!blockReason} onClick={() => setCreating(true)}>
                                <PlusIcon />
                                {t('keys.create')}
                            </Button>
                        </TooltipDisabledReason>
                    }
                >
                    {keys.length === 0 ? <p className="py-3 text-sm text-muted-foreground">{t('keys.empty')}</p> : keys.map(apiKey => <KeyRow key={apiKey.id} apiKey={apiKey} reason={revokeReason} onRevoke={() => setRevoking(apiKey)} />)}
                </Section>
            </div>
            <CreateKeyDialog open={creating} onOpenChange={setCreating} mcpUrl={mcpUrl} serverName={serverName} onCreate={onCreate} />
            <ConfirmDialog
                open={revoking !== null}
                onOpenChange={open => !open && setRevoking(null)}
                title={t('keys.revokeConfirm.title', { name: revoking?.name ?? '' })}
                description={t('keys.revokeConfirm.description')}
                confirmLabel={t('keys.revokeConfirm.confirm')}
                onConfirm={() => revoking && onRevoke(revoking)}
            />
        </Page>
    )
}

const curlCommand = (restUrl: string, key: string) => `curl -H "Authorization: Bearer ${key}" ${restUrl}/organization`

function ReferenceLink() {
    const t = useTranslations('organization.api')
    return (
        <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
            <a href={docsUrl('/api/organization')} target="_blank" rel="noopener noreferrer">
                {t('reference')}
                <ExternalLinkIcon />
            </a>
        </Button>
    )
}

function ConnectLine({ label, value, copyLabel }: { label: string; value: string; copyLabel: string }) {
    return (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 border-b border-border py-3 last:border-b-0 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center sm:gap-4">
            <span className="text-sm text-muted-foreground">{label}</span>
            <CopyLine value={value} label={copyLabel} />
        </div>
    )
}

function KeyRow({ apiKey, reason, onRevoke }: { apiKey: OrganizationApiKeyEntry; reason?: string; onRevoke: () => void }) {
    const t = useTranslations('organization.api.keys')
    const locale = useLocale()
    const { name, prefix, access, createdBy, lastUsedAt, expiresAt } = apiKey
    return (
        <div className="flex items-start gap-3 border-b border-border py-3 last:border-b-0">
            <div className="min-w-0 flex-1 space-y-1">
                <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-medium">{name}</span>
                    <Badge size="xs" tone={ACCESS_TONE[access]} className="shrink-0">
                        {t(`access.${access}`)}
                    </Badge>
                </div>
                <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="font-mono">{prefix}…</span>
                    {createdBy?.email && <span className="max-w-full truncate">{t('createdBy', { email: createdBy.email })}</span>}
                    {/* The visitor's own clock and time zone, which the server rendering this row cannot know. */}
                    <span suppressHydrationWarning>{lastUsedAt ? t('lastUsed', { time: timeAgo(lastUsedAt, locale) }) : t('neverUsed')}</span>
                    <span suppressHydrationWarning>{expiresAt ? t('expires', { date: longDate(expiresAt, locale) }) : t('noExpiry')}</span>
                </p>
            </div>
            <TooltipDisabledReason reason={reason} side="left" className="shrink-0">
                <Button variant="ghost" size="icon-sm" disabled={!!reason} aria-label={t('revoke', { name })} className="shrink-0 text-muted-foreground hover:text-destructive" onClick={onRevoke}>
                    <BanIcon />
                </Button>
            </TooltipDisabledReason>
        </div>
    )
}

type CreateKeyDialogProps = { open: boolean; onOpenChange: (open: boolean) => void; mcpUrl: string; serverName: string; onCreate: ApiViewProps['onCreate'] }

function CreateKeyDialog({ open, onOpenChange, mcpUrl, serverName, onCreate }: CreateKeyDialogProps) {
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
    if (created) return <CreatedKey value={created} command={claudeMcpAddCommand(mcpUrl, created, serverName)} onDone={onClose} />
    return <CreateKeyForm onCreate={onCreate} hold={hold} onCreated={setCreated} onClose={onClose} />
}

function CreateKeyForm({ onCreate, hold, onCreated, onClose }: { onCreate: ApiViewProps['onCreate']; hold: Hold; onCreated: (key: string) => void; onClose: () => void }) {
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

function CreatedKey({ value, command, onDone }: { value: string; command: string; onDone: () => void }) {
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

export function ApiSkeleton() {
    const t = useTranslations('organization.api')
    return (
        <Page width="max-w-3xl">
            <div className="space-y-10">
                <Heading title={t('title')} meta={t('hint')} />
                <Section title={t('connect.title')}>
                    {Array.from({ length: 4 }, (_, index) => (
                        <div key={index} className="grid grid-cols-[minmax(0,1fr)] gap-1.5 border-b border-border py-3 last:border-b-0 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center sm:gap-4">
                            <Skeleton className="h-4 w-24" />
                            <Skeleton className="h-8 w-full rounded-md" />
                        </div>
                    ))}
                </Section>
                <Section title={t('keys.title')}>
                    {Array.from({ length: 2 }, (_, index) => (
                        <div key={index} className="space-y-2 border-b border-border py-3 last:border-b-0">
                            <Skeleton className="h-4 w-40" />
                            <Skeleton className="h-3 w-64 max-w-full" />
                        </div>
                    ))}
                </Section>
            </div>
        </Page>
    )
}
