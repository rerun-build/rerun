import { reportBestEffortFailure, type AuthMethodSummary, type WorkspaceVaultEntry } from '@rerun/contracts'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { useTranslations } from 'use-intl'

import { readService } from '@/api/services'
import { addToVault, keyVaultEntry, readWorkspaceVault, removeVaultEntry, renameVaultEntry } from '@/api/vault'
import { webHost } from '@/config/environment'
import type { VaultLending } from '@/data/useVaultAccounts'
import { addService } from '@/lib/add-service'
import { runVaultConnect } from '@/lib/oauth-connect'
import { paidAppScreen } from '@/components/paid-apps/paid-app-model'
import { methodOf } from '@/components/services/ServiceSetupFields'

import { accountNaming, recommendedMethod, type AccountNaming, type Connector } from './connectors-model'
import type { ConnectPhase } from './ConnectSheet'
import type { ConnectorsDoor } from './useConnectors'

type Flow = {
    phase: ConnectPhase
    method: AuthMethodSummary | null
    values: Record<string, string>
    setValue: (key: string, text: string) => void
    account: string
    setAccount: (id: string) => void
    connectedAs: string | null
    failure: string | null
    // The Vault entry the sheet connected, for "Who can use it?".
    itemId: string | null
    // "Name this account", between the sign-in and "is connected".
    naming: AccountNaming | null
    savingName: boolean
    nameFailure: string | null
    saveName: (name: string) => void
    start: () => void
    retry: () => void
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : null)

// An entry the Vault already holds for the app and that waits for its key or its sign-in (an app
// picked at the onboarding, one that lost its sign-in): connected in place, never added twice.
const pendingEntryOf = (entries: readonly WorkspaceVaultEntry[]) => entries.find(entry => entry.state !== 'connected') ?? null

// The steps of the "Connect" sheet. From the Vault: the app is added (or its waiting entry reused),
// then keyed or signed in. From a coworker: an account of the Vault is lent, or the app is put on the
// coworker, keyed or signed in, which files it in the Vault too.
export function useConnectFlow({ door, connector, agentId, lending }: { door: ConnectorsDoor; connector: Connector | null; agentId: string | null; lending: VaultLending }): Flow {
    const t = useTranslations('mobileConnectors.sheet')
    const [phase, setPhase] = useState<ConnectPhase>('intro')
    const [values, setValues] = useState<Record<string, string>>({})
    // From the Vault the catalog carries the key form; a coworker's door reads it.
    const [readMethod, setMethod] = useState<AuthMethodSummary | null>(null)
    const method = connector?.authMethods ? recommendedMethod(connector.authMethods) : readMethod
    const accounts = connector && agentId ? lending.accountsFor(connector.slug) : []
    // The first account of the Vault until the person picks another, or a new sign-in.
    const [pickedAccount, setAccount] = useState<string | null>(null)
    const account = pickedAccount ?? accounts[0]?.id ?? 'new'
    const [connectedAs, setConnectedAs] = useState<string | null>(null)
    const [failure, setFailure] = useState<string | null>(null)
    const [itemId, setItemId] = useState<string | null>(null)
    const [naming, setNaming] = useState<AccountNaming | null>(null)
    const [savingName, setSavingName] = useState(false)
    const [nameFailure, setNameFailure] = useState<string | null>(null)
    // The entry this sheet added and left waiting (a sign-in left half-way, a key refused), reused by the
    // next "Connect" until the Vault read again lists it.
    const [kept, setKept] = useState<Pick<WorkspaceVaultEntry, 'id' | 'signsIn' | 'account'> | null>(null)
    // Bumped by "Retry", so a key form that could not be read is read again.
    const [attempt, setAttempt] = useState(0)
    const caller = door.caller
    const slug = connector?.slug ?? null

    useEffect(() => {
        if (!caller || !agentId || !slug || !connector?.requiresSecrets || readMethod) return
        let alive = true
        readService(caller, agentId, slug)
            .then(service => alive && setMethod(methodOf(service) ?? null))
            .catch(err => {
                if (!alive) return
                setFailure(messageOf(err))
                setPhase('failed')
            })
        return () => {
            alive = false
        }
    }, [caller, agentId, slug, connector?.requiresSecrets, readMethod, attempt])

    const fail = (message: string | null) => {
        setFailure(message)
        setPhase('failed')
    }

    const done = (signedInAs: string | null) => {
        setConnectedAs(signedInAs)
        setPhase('success')
        door.reload()
    }

    // An account the Vault just took in is named first, as on the web, when the box keeps a name. Read
    // again for the name its sign-in reported and the names its app's other accounts already have.
    const nameOrDone = async (id: string, account: string | null) => {
        if (!caller || !connector) return done(account)
        const vault = await readWorkspaceVault(caller).catch(err => (reportBestEffortFailure(err, 'mobile.connectors.readNaming'), null))
        const entry = vault?.entries.find(candidate => candidate.id === id)
        if (!vault?.canRename || entry?.kind !== 'service') return done(entry?.account ?? account)
        door.reload()
        setNaming(accountNaming(entry, vault.entries.filter(candidate => candidate.slug === entry.slug), connector.name))
        setPhase('name')
    }

    const saveName = (name: string) => {
        if (!caller || !itemId) return
        setSavingName(true)
        setNameFailure(null)
        renameVaultEntry(caller, itemId, name).then(
            () => {
                setSavingName(false)
                done(name)
            },
            err => {
                setSavingName(false)
                setNameFailure(messageOf(err) ?? t('nameFailed'))
            },
        )
    }

    const fromCoworker = async () => {
        if (!caller || !connector || !agentId) return
        const lent = accounts.find(entry => entry.id === account)
        if (lent) {
            setPhase('connecting')
            if (await lending.lend(lent)) return done(lent.label)
            return fail(lending.errorFor(connector.slug))
        }
        if (connector.requiresSecrets && phase === 'intro') return setPhase('key')
        setPhase('connecting')
        const outcome = await addService(caller, agentId, connector.slug, connector.requiresSecrets ? values : {}, connector.requiresSecrets ? (method?.id ?? undefined) : undefined)
        if (outcome.status === 'added') return done(null)
        if (outcome.status === 'cancelled') return setPhase(connector.requiresSecrets ? 'key' : 'intro')
        if (outcome.status === 'paid_app') return router.replace(paidAppScreen(outcome.app, { agentId, icon: connector.icon }))
        if (outcome.status === 'web_only') return fail(t('webOnly', { host: webHost }))
        if (outcome.status === 'needs_config') return setPhase('key')
        fail(outcome.message)
    }

    const fromVault = async () => {
        if (!caller || !connector) return
        if (connector.requiresSecrets && phase === 'intro') return setPhase('key')
        setPhase('connecting')
        const pending = pendingEntryOf(door.entriesOf(connector.slug))
        const waiting = pending ?? kept
        // An account that lost its sign-in keeps the name it had; one never connected is named.
        const named = (id: string, account: string | null) => (pending?.state === 'signedOut' ? done(account) : nameOrDone(id, account))
        const keyed = connector.requiresSecrets && !waiting?.signsIn
        if (keyed) {
            const added = waiting ? await keyVaultEntry(caller, waiting.id, values, method?.id) : await addToVault(caller, connector.slug, { values, authMethodId: method?.id })
            setItemId(added.itemId)
            if (added.status === 'installed') return named(added.itemId, added.account)
            setKept({ id: added.itemId, signsIn: false, account: added.account })
            door.reload()
            return fail(null)
        }
        const added = waiting ? { status: 'needs_auth' as const, itemId: waiting.id, account: waiting.account } : await addToVault(caller, connector.slug)
        setItemId(added.itemId)
        if (added.status === 'installed') return named(added.itemId, added.account)
        const outcome = await runVaultConnect(caller, added.itemId)
        if (outcome.status === 'connected') return named(added.itemId, null)
        // A sign-in left half-way takes back the entry it added, which only an admin may remove: for anyone
        // else it stays "to connect", and the next "Connect" signs that one in rather than adding another.
        const removed = !waiting && door.vault?.isAdmin ? await removeVaultEntry(caller, added.itemId).then(() => true, err => (reportBestEffortFailure(err, 'mobile.connectors.dropHalfSignIn'), false)) : false
        setKept(removed ? null : { id: added.itemId, signsIn: true, account: added.account })
        door.reload()
        if (outcome.status === 'cancelled') return setPhase('intro')
        fail(outcome.message)
    }

    const start = () => {
        setFailure(null)
        ;(agentId ? fromCoworker() : fromVault()).catch(err => fail(messageOf(err)))
    }

    return {
        phase,
        method,
        values,
        setValue: (key, text) => setValues(current => ({ ...current, [key]: text })),
        account,
        setAccount,
        connectedAs,
        failure,
        itemId,
        naming,
        savingName,
        nameFailure,
        saveName,
        start,
        retry: () => {
            setFailure(null)
            setAttempt(current => current + 1)
            setPhase(connector?.requiresSecrets ? 'key' : 'intro')
        },
    }
}
