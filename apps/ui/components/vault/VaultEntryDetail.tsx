'use client'

import { FOREMAN_AGENT_ID, VAULT_ACCOUNT_LABEL_MAX, VAULT_ENTRY_NAME_MAX, vaultAccountLabel, type VaultEntryView, type VaultListing } from '@rerun/contracts'
import { useRenameField } from '@rerun/ui/forms'
import { clippedWhileMoving, MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { attachVaultEntryAction, deleteVaultEntryAction, detachVaultEntryAction, markVaultEntryAuthorizedAction, renameVaultEntryAction, replaceVaultSecretAction, setVaultEntryAskBeforeWritingAction, setVaultEntryCoworkersAction, shareVaultEntryAction, vaultCatalogAction, vaultEntryUsageAction } from '@/app/api/_actions/vault.actions'
import { McpOAuthAuthorize, type AskCoworker } from '@/components/agent/McpOAuthAuthorize'
import { Group } from '@/components/connections/AiProvidersPanel'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { ComposioConnect } from '@/components/services/ComposioConnect'
import { ConnectButton } from '@/components/services/connect-link/ConnectButton'
import type { SignInStart } from '@/components/services/connect-link/connect-link'
import { ManagedConnect } from '@/components/services/ManagedConnect'
import { ServiceConfigForm } from '@/components/services/ServiceConfigForm'
import { ConnectionTestBadge, type ConnectionTestState } from '@/components/services/ConnectionTestSteps'
import { ServiceSetupDriverProvider } from '@/components/services/service-setup-driver'
import { useAskCoworkerInBrowser } from '@/components/services/useAskCoworkerInBrowser'
import { openPendingSignInPopup } from '@/components/services/sign-in-popup'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PanelScroller } from '@/components/ui/panel-list'
import { Spinner } from '@/components/ui/spinner'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import { useCatalogServices } from '@/hooks/useCatalogServices'
import { categoryColors } from '@/lib/band-colors'
import { PencilIcon, Trash2Icon } from '@/lib/icons'
import type { AuthMethodSummary } from '@/lib/services/types'
import { cn } from '@/lib/utils'
import { askBeforeWritingOf } from '@/lib/vault/ask-before-writing'
import { neverSignedIn } from '@/lib/vault/health'
import type { SignInService } from '@/lib/oauth/sign-in-window'
import type { VaultCatalogApp } from '@/lib/vault/types'
import { showsConnectionHealth, VaultConnectionHealth, type VaultHealthRun } from './VaultConnectionHealth'
import { VaultCoworkersGroup } from './VaultCoworkersGroup'
import { VaultMcpServerGroup } from './VaultMcpServerGroup'
import { VaultApiGroup } from './VaultApiGroup'
import { VaultLoginGroup } from './VaultLoginGroup'
import { customEntryDetail } from './vault-text'
import { VaultApprovalGroup } from './VaultApprovalGroup'
import { VaultEntryDriveAccess } from './VaultDriveAccess'
import { VaultCreditBillingGroup } from './VaultCreditBillingGroup'
import { VaultStatusBadge } from './VaultPanel'
import { VaultAppBand } from './VaultAppBand'
import { VaultAppDetail } from './VaultAppDetail'
import { vaultSetupDriver } from './vault-setup-driver'

// `signIn` and `onTestChange` are held by the panel, whose header shows the status and Reconnect.
// `accounts`: the entries of the same app, this one among them; `onOpen` opens one, starting its
// sign-in when the click on its tile already opened the window for it.
type Props = {
    entry: VaultEntryView
    listing: VaultListing
    app: VaultCatalogApp | null
    iconOf: (size: 'xs' | 'md') => ReactNode
    accounts: VaultEntryView[]
    onOpen: (id: string, attempt?: SignInAttempt) => void
    onCoworkers: () => void
    onAddAccount?: () => void
    signIn: SignInAttempt | null
    onSignIn: (attempt: SignInAttempt | null) => void
    onTestChange: (state: ConnectionTestState | null) => void
    onBack: () => void
    onChanged: () => Promise<void>
    health?: VaultHealthRun
}

// One entry of the Vault: what its connection lets a coworker do, the accounts of its app, who uses
// it, its server, its test and its keys, and Delete in the footer.
export function VaultEntryDetail({ entry, listing, app, iconOf, accounts, onOpen, onCoworkers, onAddAccount, signIn, onSignIn, onTestChange, onBack, onChanged, health }: Props) {
    const t = useTranslations('vault')
    const signInKind = signInKindOf(entry)
    const deleted = async () => {
        onBack()
        await onChanged()
    }
    const tools = entry.health?.tools ?? null
    const toolCount = entry.health?.toolCount ?? tools?.length ?? null
    const hero = showsConnectionHealth(entry) && toolCount !== null && (
        <VaultAppBand app={{ slug: entry.slug ?? '', name: entry.name, icon: app?.icon ?? null }} icon={iconOf('md')} colors={categoryColors(app?.category ?? 'other')} toolCount={toolCount} tools={tools} />
    )

    return (
        <VaultAppDetail
            name={entry.name}
            icon={iconOf}
            hero={hero}
            notice={
                <>
                    {app?.usagePrice && <VaultCreditBillingGroup price={app.usagePrice} />}
                    <SignInSection entry={entry} kind={signInKind} canAdd={listing.canAdd} signIn={signIn} onSignIn={onSignIn} onChanged={onChanged} onTestChange={onTestChange} />
                </>
            }
            accounts={accounts.map(account => ({
                key: account.id,
                label: vaultAccountLabel(account) ?? account.name,
                status: <VaultStatusBadge entry={account} />,
                attention: account.status !== 'active' || !!account.health?.lostAt,
                onOpen: () => onOpen(account.id),
                signIn: account.status === 'needs_auth' && signInKindOf(account) && !(signIn?.link && account.id === entry.id) && <SignInAgainButton entry={account} canAdd={listing.canAdd} onSignIn={attempt => (account.id === entry.id ? onSignIn(attempt) : onOpen(account.id, attempt))} />,
            }))}
            activeKey={entry.id}
            usage={entry}
            onCoworkers={onCoworkers}
            onAddAccount={onAddAccount}
            addReason={listing.canAdd ? undefined : t('reasons.manageAny')}
            footer={<DeleteEntry entry={entry} isAdmin={listing.isAdmin} onDeleted={deleted} />}
        >
            <VaultMcpServerGroup entry={entry} editReason={changeReason(entry, t)} onChanged={onChanged} />
            <VaultApprovalGroup asks={askBeforeWritingOf(entry).askBeforeWriting} save={ask => setVaultEntryAskBeforeWritingAction(entry.id, ask)} changeReason={changeReason(entry, t)} onChanged={onChanged} />
            <VaultEntryDriveAccess entry={entry} changeReason={changeReason(entry, t)} onChanged={onChanged} />
            {health && showsConnectionHealth(entry) && <VaultConnectionHealth entry={entry} {...health} />}
            {entry.api && <VaultApiGroup api={entry.api} />}
            {entry.login && <VaultLoginGroup login={entry.login} />}
            {entry.envKeys.length > 0 && !entry.api && <VariablesGroup entry={entry} onChanged={onChanged} onTestChange={onTestChange} />}
        </VaultAppDetail>
    )
}

// Who uses an entry, on a page of its own under the entry's.
export function VaultEntryCoworkers({ entry, listing, onChanged }: { entry: VaultEntryView; listing: VaultListing; onChanged: () => Promise<void> }) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const [busy, setBusy] = useState(false)

    const run = async (action: () => Promise<{ ok: true } | { ok: false; error: string; code?: string }>) => {
        setBusy(true)
        const res = await action()
        if (!res.ok) toast.error(errorText(res as never, t('errors.changeFailed')))
        await onChanged()
        setBusy(false)
    }
    const everyoneReason = !listing.isAdmin ? t('reasons.adminOnly') : entry.app ? t('reasons.paidAppEveryone') : undefined

    return (
        <PanelScroller className="p-4">
            <VaultCoworkersGroup
                coworkers={listing.coworkers}
                isOn={coworker => entry.sharedWithAll || entry.agentIds.includes(coworker.engineAgentId)}
                onToggle={(coworker, on) => void run(() => (on ? attachVaultEntryAction(entry.id, coworker.id) : detachVaultEntryAction(entry.id, coworker.id)))}
                onToggleMany={(coworkers, on) => void run(() => setVaultEntryCoworkersAction(entry.id, coworkers.map(coworker => coworker.id), on))}
                everyone={entry.sharedWithAll}
                everyoneReason={everyoneReason}
                onEveryone={on => void run(() => shareVaultEntryAction(entry.id, on))}
                hiddenCoworkers={entry.hiddenCoworkers}
                busy={busy}
            />
        </PanelScroller>
    )
}

// The header of an entry: its status (or the key test under way) and Reconnect on the right, and for
// an app account the account's name under the app's, with the pencil that renames it in place. An
// emptied field gives it back the name its connection reported.
export function VaultEntryActions({ entry, listing, test, signIn, onSignIn }: { entry: VaultEntryView; listing: VaultListing; test: ConnectionTestState | null; signIn: SignInAttempt | null; onSignIn: (attempt: SignInAttempt) => void }) {
    const signInKind = signInKindOf(entry)
    return (
        <>
            {/* A narrow header has no room for both: the connection's state is on the page, in its ladder. */}
            <span className={cn('contents', showsConnectionHealth(entry) && 'max-sm:hidden')}>{test ? <ConnectionTestBadge state={test} /> : <VaultStatusBadge entry={entry} />}</span>
            {signInKind && entry.status !== 'needs_auth' && !signIn && !asksMoreScopes(entry) && <ReconnectButton entry={entry} kind={signInKind} canAdd={listing.canAdd} onSignIn={onSignIn} />}
        </>
    )
}

type EntryRenameProps = { entry: VaultEntryView; listing: VaultListing; onChanged: () => Promise<void> }

export function VaultEntrySubtitle({ entry, listing, onChanged }: EntryRenameProps) {
    const t = useTranslations('vault')
    const rename = useEntryRename(entry, onChanged)
    if (entry.kind !== 'service') return entry.label || customEntryDetail(entry) || null
    const label = vaultAccountLabel(entry)
    const reason = !listing.canRename ? t('reasons.updateBox') : changeReason(entry, t)

    const save = (name: string) => (!name && !entry.customLabel ? rename.stop() : rename.save(name || null))

    if (rename.editing) return <EntryNameField size="subtitle" name={label ?? ''} label={t('detail.accountName')} placeholder={entry.label ?? t('detail.namePlaceholder')} maxLength={VAULT_ACCOUNT_LABEL_MAX} allowEmpty busy={rename.saving} onSubmit={name => void save(name)} onCancel={rename.stop} />
    return (
        <span className="flex min-w-0 items-center gap-1">
            {label ? <span className="truncate">{label}</span> : <span className="truncate opacity-70">{t('detail.namePlaceholder')}</span>}
            <RenamePencil label={t('detail.rename')} reason={reason} size="subtitle" onClick={rename.start} />
        </span>
    )
}

// A secret is known by its own name, so its pencil sits on the title; every other entry keeps its
// app's name, or the one its server was added under.
export function VaultEntryTitle({ entry, onChanged }: Omit<EntryRenameProps, 'listing'>) {
    const t = useTranslations('vault')
    const rename = useEntryRename(entry, onChanged)
    if (entry.kind !== 'secret') return entry.name

    if (rename.editing) return <EntryNameField size="title" name={entry.name} label={t('detail.secretName')} placeholder={entry.name} maxLength={VAULT_ENTRY_NAME_MAX} busy={rename.saving} onSubmit={name => void rename.save(name)} onCancel={rename.stop} />
    return (
        <span className="flex min-w-0 items-center gap-1">
            <span className="truncate">{entry.name}</span>
            <RenamePencil label={t('detail.renameSecret')} reason={changeReason(entry, t)} size="title" onClick={rename.start} />
        </span>
    )
}

function changeReason(entry: VaultEntryView, t: (key: 'reasons.adminOnly' | 'reasons.manageBox') => string): string | undefined {
    if (entry.canChange) return undefined
    return entry.sharedWithAll ? t('reasons.adminOnly') : t('reasons.manageBox')
}

function useEntryRename(entry: VaultEntryView, onChanged: () => Promise<void>) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const [editing, setEditing] = useState(false)
    const [saving, setSaving] = useState(false)
    return {
        editing,
        saving,
        start: () => setEditing(true),
        stop: () => setEditing(false),
        save: async (name: string | null) => {
            setSaving(true)
            const res = await renameVaultEntryAction(entry.id, name)
            if (!res.ok) toast.error(errorText(res as never, t('errors.changeFailed')))
            await onChanged()
            setSaving(false)
            setEditing(false)
        },
    }
}

const NAME_SIZES = {
    title: { pencil: 'size-6', icon: 'size-3.5', field: 'h-6', spinner: 'size-3.5' },
    subtitle: { pencil: 'size-5', icon: 'size-3', field: 'h-5 text-xs', spinner: 'size-3' },
}

function RenamePencil({ label, reason, size, onClick }: { label: string; reason: string | undefined; size: keyof typeof NAME_SIZES; onClick: () => void }) {
    return (
        <TooltipDisabledReason reason={reason} className="shrink-0">
            <Button aria-label={label} title={reason ? undefined : label} variant="ghost" size="icon-xs" className={cn(NAME_SIZES[size].pencil, 'shrink-0 text-muted-foreground')} disabled={!!reason} onClick={onClick}>
                <PencilIcon className={NAME_SIZES[size].icon} />
            </Button>
        </TooltipDisabledReason>
    )
}

type EntryNameFieldProps = { name: string; label: string; placeholder: string; maxLength: number; allowEmpty?: boolean; busy: boolean; size: keyof typeof NAME_SIZES; onSubmit: (name: string) => void; onCancel: () => void }

function EntryNameField({ name, label, placeholder, maxLength, allowEmpty = false, busy, size, onSubmit, onCancel }: EntryNameFieldProps) {
    const { inputProps } = useRenameField({ name, onSubmit, onCancel, busy, allowEmpty })
    return (
        <span className={cn('flex items-center gap-1 rounded-md bg-background pe-1.5 ps-1.5 ring-1 ring-primary ring-inset', NAME_SIZES[size].field)}>
            <input {...inputProps} data-vault-entry-name aria-label={label} placeholder={placeholder} maxLength={maxLength} readOnly={busy} className="min-w-0 flex-1 bg-transparent outline-none selection:bg-foreground/20 read-only:opacity-60" />
            {busy && <Spinner className={cn(NAME_SIZES[size].spinner, 'text-muted-foreground')} />}
        </span>
    )
}

type SignInKind = 'oauth' | 'brokered'
// The sign-in under way: the window its click opened when Rerun brokers it, or the link it is copying.
// `startedAt` tells two clicks apart: the browser hands the second one the same window while the first
// is still open.
export type SignInAttempt = SignInStart & { startedAt: number }

const isNotSetUp = (entry: VaultEntryView) => entry.status === 'needs_config' && !!entry.slug

// A call was refused for a scope the sign-in did not grant: the next one asks for it too (RER-710).
const asksMoreScopes = (entry: VaultEntryView) => entry.status === 'active' && (entry.oauth?.missingScopes?.length ?? 0) > 0

function signInKindOf(entry: VaultEntryView): SignInKind | null {
    if (isNotSetUp(entry)) return null
    if (entry.oauth) return 'oauth'
    return entry.managed || entry.composio ? 'brokered' : null
}

// The entry as the sign-in window shows it, with its app's look when it comes from the catalog.
function useEntryService(entry: VaultEntryView): SignInService {
    const { resolved } = useCatalogServices(entry.slug ? [entry.slug] : [])
    const app = entry.slug ? resolved.get(entry.slug) : undefined
    return { name: entry.name, icon: app?.icon ?? null, category: app?.category }
}

// A browser only lets the click itself open a window: a brokered sign-in opens its own here.
function ReconnectButton({ entry, kind, canAdd, onSignIn }: { entry: VaultEntryView; kind: SignInKind; canAdd: boolean; onSignIn: (attempt: SignInAttempt) => void }) {
    const t = useTranslations('vault')
    const service = useEntryService(entry)
    const reason = kind === 'brokered' && !canAdd ? t('reasons.manageAny') : undefined
    return (
        <TooltipDisabledReason reason={reason} className="shrink-0">
            <ConnectButton
                size="xs"
                variant="outline"
                disabled={!!reason}
                onConnect={() => onSignIn({ popup: kind === 'brokered' ? openPendingSignInPopup(service) : null, startedAt: Date.now() })}
                onCopyLink={link => onSignIn({ popup: null, link, startedAt: Date.now() })}
            >
                {t('detail.reconnect')}
            </ConnectButton>
        </TooltipDisabledReason>
    )
}

// The way back in for a signed-out account, on its tile: the click opens the window the sign-in goes on in.
function SignInAgainButton({ entry, canAdd, onSignIn }: { entry: VaultEntryView; canAdd: boolean; onSignIn: (attempt: SignInAttempt) => void }) {
    const t = useTranslations('vault')
    const service = useEntryService(entry)
    const reason = signInKindOf(entry) === 'brokered' && !canAdd ? t('reasons.manageAny') : undefined
    return (
        <TooltipDisabledReason reason={reason} className="shrink-0">
            <ConnectButton size="xs" variant="outline" disabled={!!reason} onConnect={() => onSignIn({ popup: openPendingSignInPopup(service), startedAt: Date.now() })} onCopyLink={link => onSignIn({ popup: null, link, startedAt: Date.now() })}>
                {t(neverSignedIn(entry) ? 'apps.signInFirst' : 'apps.signIn')}
            </ConnectButton>
        </TooltipDisabledReason>
    )
}

type SignInSectionProps = { entry: VaultEntryView; kind: SignInKind | null; canAdd: boolean; signIn: SignInAttempt | null; onSignIn: (attempt: SignInAttempt | null) => void; onChanged: () => Promise<void>; onTestChange: (state: ConnectionTestState | null) => void }

function SignInSection({ entry, kind, canAdd, signIn, onSignIn, onChanged, onTestChange }: SignInSectionProps) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const service = useEntryService(entry)

    // The one coworker that uses the entry, or else the Chief of Staff where there is one, picks the app up in its browser.
    const coworkers = entry.coworkers.filter(coworker => coworker.id !== FOREMAN_AGENT_ID)
    const askCoworker = useAskCoworkerInBrowser(entry.name, coworkers.length === 1 ? coworkers[0] : null)

    if (isNotSetUp(entry)) {
        return (
            <Alert>
                <AlertDescription className="space-y-3">
                    <p>{t('detail.notSetUp', { name: entry.name })}</p>
                    <SetupForm entry={entry} onDone={onChanged} onTestChange={onTestChange} askCoworker={askCoworker} />
                </AlertDescription>
            </Alert>
        )
    }

    const moreScopes = asksMoreScopes(entry) ? (entry.oauth?.missingScopes ?? []) : []
    if (!kind) return null
    if (kind === 'brokered' && signIn) return <BrokeredSignIn key={signIn.startedAt} entry={entry} attempt={signIn} onSignIn={onSignIn} onChanged={onChanged} />
    const underWay = !!signIn?.popup || !!signIn?.link
    const authorize = () =>
        entry.oauth && (
            <McpOAuthAuthorize
                key={signIn?.startedAt}
                url={entry.oauth.url}
                agentId=""
                vaultItemId={entry.id}
                serverName={entry.oauth.serverName}
                service={service}
                autoStart={underWay}
                pendingPopup={signIn?.popup ?? null}
                pendingLink={signIn?.link}
                askCoworker={askCoworker}
                onAuthorized={async () => {
                    const marked = await markVaultEntryAuthorizedAction(entry.id)
                    if (!marked.ok) toast.error(errorText(marked))
                    onSignIn(null)
                    await onChanged()
                }}
            />
        )
    if (moreScopes.length > 0)
        return (
            <Alert variant="warning">
                <AlertDescription className="space-y-3">
                    <div className="space-y-2">
                        <p>{t('detail.moreScopes', { name: entry.name, count: moreScopes.length })}</p>
                        <div className="flex flex-wrap gap-1.5">
                            {moreScopes.map(scope => (
                                <code key={scope} className="break-all rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                                    {scope}
                                </code>
                            ))}
                        </div>
                    </div>
                    {kind === 'oauth' ? authorize() : <ReconnectButton entry={entry} kind={kind} canAdd={canAdd} onSignIn={onSignIn} />}
                </AlertDescription>
            </Alert>
        )
    // A sign-in under way, started from the header or from the account's tile: the window is open when the click opened it.
    if (kind === 'oauth' && signIn) return authorize()
    return null
}

// A managed or Composio account signed in again, once for every coworker using it. The click opened the
// window and this starts the sign-in, whose callback turns the entry active.
function BrokeredSignIn({ entry, attempt, onSignIn, onChanged }: { entry: VaultEntryView; attempt: SignInAttempt; onSignIn: (attempt: SignInAttempt | null) => void; onChanged: () => Promise<void> }) {
    const service = useEntryService(entry)
    const connect = {
        agentId: '',
        vaultItemId: entry.id,
        instanceKey: entry.id,
        service,
        autoStart: true,
        pendingPopup: attempt.popup,
        pendingLink: attempt.link,
        onAuthorized: async () => {
            await onChanged()
            onSignIn(null)
        },
    }
    return entry.managed ? <ManagedConnect {...connect} provider={entry.managed.provider} serverName={entry.managed.serverName} /> : <ComposioConnect {...connect} />
}

// A catalog app connected with a key: nothing signs it in again, so its form typed anew is how a
// wrong or expired key is changed, for every coworker using it, the entry and its variables kept.
const changesCredentials = (entry: VaultEntryView) => entry.kind === 'service' && !!entry.slug && entry.status === 'active' && !entry.oauth && !entry.managed && !entry.composio && !entry.app

const FORM_FOLD = clippedWhileMoving(MOTION.collapse)

function VariablesGroup({ entry, onChanged, onTestChange }: { entry: VaultEntryView; onChanged: () => Promise<void>; onTestChange: (state: ConnectionTestState | null) => void }) {
    const t = useTranslations('vault')
    const tCommon = useTranslations('common')
    const [editing, setEditing] = useState(false)
    const [testing, setTesting] = useState(false)
    const reason = changeReason(entry, t)
    // Whatever was sent may already have changed the entry: closing reads it again.
    const cancel = async () => {
        setEditing(false)
        onTestChange(null)
        await onChanged()
    }
    const secret = entry.kind === 'secret'
    const change = (secret || changesCredentials(entry)) && (
        <TooltipDisabledReason reason={reason} className="shrink-0">
            <Button size="xs" variant="outline" disabled={!!reason || testing} onClick={editing ? () => void cancel() : () => setEditing(true)}>
                {editing ? tCommon('cancel') : t(secret ? 'detail.replaceValue' : 'detail.changeCredentials')}
            </Button>
        </TooltipDisabledReason>
    )
    // A key the app refuses is not kept: the hub empties the entry, which then shows as not set up.
    const report = (state: ConnectionTestState | null) => {
        setTesting(state?.phase === 'testing')
        onTestChange(state)
        if (state?.phase === 'done' && state.problem && state.problem !== 'outage') void onChanged()
    }
    const done = async () => {
        setEditing(false)
        await onChanged()
    }
    return (
        <Group title={t('detail.variables')} addMenu={change || undefined}>
            <div className="flex flex-wrap gap-1.5">
                {entry.envKeys.map(key => (
                    <code key={key} className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                        {key}
                    </code>
                ))}
            </div>
            <AnimatePresence initial={false}>
                {editing && (
                    <motion.div key="form" {...FORM_FOLD}>
                        <div className="pt-2">{secret ? <SecretValueForm entry={entry} onDone={done} /> : <SetupForm entry={entry} onDone={done} onTestChange={report} />}</div>
                    </motion.div>
                )}
            </AnimatePresence>
        </Group>
    )
}

// A secret's new values, one masked field per variable: a field left empty keeps its value. The
// entry, its name and the coworkers it is lent to stay.
function SecretValueForm({ entry, onDone }: { entry: VaultEntryView; onDone: () => Promise<void> }) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const [values, setValues] = useState<Record<string, string>>({})
    const [error, setError] = useState<string | null>(null)
    const [pending, setPending] = useState(false)
    const typed = Object.fromEntries(Object.entries(values).filter(([, value]) => value))
    const ready = Object.keys(typed).length > 0 && !pending
    // The chips above already name a single variable.
    const named = entry.envKeys.length > 1

    const submit = async () => {
        setPending(true)
        setError(null)
        const res = await replaceVaultSecretAction(entry.id, typed)
        setPending(false)
        if (!res.ok) return setError(errorText(res))
        toast.success(t('detail.valueReplaced'))
        await onDone()
    }

    return (
        <form
            className="space-y-3"
            onSubmit={e => {
                e.preventDefault()
                if (ready) void submit()
            }}
        >
            {entry.envKeys.map((key, index) => (
                <Field key={key} label={named ? key : undefined} htmlFor={`vault-secret-value-${key}`}>
                    <Input id={`vault-secret-value-${key}`} aria-label={key} type="password" autoComplete="off" autoFocus={index === 0} maxLength={10_000} readOnly={pending} value={values[key] ?? ''} onChange={e => setValues(current => ({ ...current, [key]: e.target.value }))} />
                </Field>
            ))}
            {error && <p className="text-xs text-destructive">{error}</p>}
            <div className="flex justify-end">
                <Button type="submit" size="sm" loading={pending} disabled={!ready}>
                    {t('detail.replace')}
                </Button>
            </div>
        </form>
    )
}

// The install form of the entry's app, filled in again with what the entry kept of it: its sign-in
// methods come from the catalog.
function SetupForm({ entry, onDone, onTestChange, askCoworker }: { entry: VaultEntryView; onDone: () => Promise<void>; onTestChange: (state: ConnectionTestState | null) => void; askCoworker?: AskCoworker }) {
    const service = useEntryService(entry)
    const [methods, setMethods] = useState<AuthMethodSummary[] | null>(null)
    const driver = useMemo(() => vaultSetupDriver({ itemId: entry.id, agentIds: [], onItem: () => {} }, entry.name), [entry.id, entry.name])

    useEffect(() => {
        let cancelled = false
        void vaultCatalogAction(entry.slug ?? '').then(res => {
            if (!cancelled) setMethods(res.ok ? (res.result.find(app => app.slug === entry.slug)?.authMethods ?? []) : [])
        })
        return () => {
            cancelled = true
        }
    }, [entry.slug])

    if (!methods || methods.length === 0) return null
    return (
        <ServiceSetupDriverProvider value={driver}>
            <ServiceConfigForm vault agentId="" slug={entry.slug ?? ''} instanceKey={entry.id} name={entry.name} icon={service.icon} authMethods={methods} initialMethodId={entry.authMethodId} initialValues={entry.config} onTestChange={onTestChange} onInstalled={() => void onDone()} askCoworker={askCoworker} />
        </ServiceSetupDriverProvider>
    )
}

function DeleteEntry({ entry, isAdmin, onDeleted }: { entry: VaultEntryView; isAdmin: boolean; onDeleted: () => Promise<void> }) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const [open, setOpen] = useState(false)
    const [loses, setLoses] = useState<string | null>(null)
    const [pending, setPending] = useState(false)

    const ask = async () => {
        setOpen(true)
        setLoses(null)
        const res = await vaultEntryUsageAction(entry.id)
        if (!res.ok) return setLoses('')
        const names = res.result.coworkers.map(c => c.name)
        if (res.result.hidden > 0) names.push(t('detail.hiddenCoworkers', { count: res.result.hidden }))
        setLoses(names.length > 0 ? t('delete.loses', { names: names.join(', ') }) : t('delete.nobody'))
    }

    return (
        <>
            <TooltipDisabledReason reason={isAdmin ? undefined : t('reasons.adminOnly')}>
                <Button size="sm" variant="destructive" disabled={!isAdmin} onClick={() => void ask()}>
                    <Trash2Icon />
                    {t('delete.button')}
                </Button>
            </TooltipDisabledReason>
            <ConfirmDialog
                open={open}
                onOpenChange={setOpen}
                title={t('delete.title', { name: entry.name })}
                description={loses ?? '…'}
                confirmLabel={t('delete.confirm')}
                confirmVariant="destructive"
                pending={pending || loses === null}
                onConfirm={async () => {
                    setPending(true)
                    const res = await deleteVaultEntryAction(entry.id)
                    setPending(false)
                    setOpen(false)
                    if (!res.ok) return void toast.error(errorText(res))
                    toast.success(t('delete.deleted', { name: entry.name }))
                    await onDeleted()
                }}
            />
        </>
    )
}
