'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { addCoworkerToTeamsAction, disconnectTeamsAction } from '@/app/api/_actions/apps.actions'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useActionRead } from '@/hooks/useActionRead'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'
import { readBootPart } from '@/lib/boot/read-boot-part'
import { useAddonsStore } from '@/stores/addons.store'
import { usePaidAppsStore } from '@/stores/paid-apps.store'
import { useTeamsSetupStore, type TeamsAsked } from '@/stores/teams-setup.store'
import { useSession } from '@/supabase/session/SessionProvider'

import { useAddonActions } from './addon-actions'
import type { AddonBlockProps } from './addon'
import { TeamsInline } from './TeamsInline'

const FOLLOW_EVERY_MS = 4_000

async function readSetup() {
    const read = await readBootPart('teamsSetup')
    if (!read.ok) throw new RefusalError(read)
    return read.value
}

function useMicrosoft(workspaceId: number | undefined, mayConnect: boolean) {
    const { data: setup, error, retry } = useActionRead(mayConnect && workspaceId ? `teams-setup:${workspaceId}` : null, readSetup)
    const asked = useTeamsSetupStore(s => (workspaceId ? s.asked[workspaceId] : undefined))
    const setAsked = useTeamsSetupStore(s => s.setAsked)
    const connected = setup?.status === 'connected'
    const following = connected ? undefined : asked
    useEffect(() => {
        if (connected && asked && workspaceId) setAsked(workspaceId, undefined)
    }, [connected, asked, workspaceId, setAsked])
    useEffect(() => {
        if (!following) return
        const timer = setInterval(() => document.visibilityState === 'visible' && retry(), FOLLOW_EVERY_MS)
        return () => clearInterval(timer)
    }, [following, retry])
    return { setup, error, retry, following, follow: (asking: TeamsAsked) => workspaceId && setAsked(workspaceId, asking) }
}

/** Settings › Add-ons › Microsoft Teams: the organization's sign-in, and the coworkers that are in its Teams. */
export function TeamsAddon({ addon, onChange }: AddonBlockProps) {
    const { workspace } = useSession()
    const errorText = useErrorText()
    const { disconnect } = useAddonActions()
    const load = useAddonsStore(s => s.load)
    const mayConnect = !addon.locked?.connection
    const { setup, error, retry, following, follow } = useMicrosoft(workspace?.id, mayConnect)
    const joining = useTeamsSetupStore(s => s.joining)
    const setJoining = useTeamsSetupStore(s => s.setJoining)
    const [disconnecting, setDisconnecting] = useState(false)

    if (mayConnect && !setup) return error ? <ReadError error={error} onRetry={retry} /> : <TeamsSkeleton />

    const join = async (coworkerId: string) => {
        setJoining(coworkerId, true)
        try {
            const added = await addCoworkerToTeamsAction(coworkerId)
            if (!added.ok) {
                toast.error(errorText(added))
                retry()
            }
            if (workspace) await load(workspace.id)
        } finally {
            setJoining(coworkerId, false)
        }
    }

    const leave = (coworkerId: string) => {
        const row = addon.coworkers.find(coworker => coworker.id === coworkerId)
        const account = addon.accounts.find(item => item.id === row?.accountId)
        if (row && account) disconnect(addon, { ...account, name: row.name })
    }

    const signIn = () => {
        if (!setup) return
        window.open(setup.signInUrl, '_blank', 'noopener,noreferrer')
        follow('signIn')
    }

    return (
        <>
            <TeamsInline
                addon={addon}
                onChange={onChange}
                microsoft={setup ? { status: following === 'admin' ? 'waitingAdmin' : setup.status, organization: setup.organization, adminLink: setup.adminLink } : null}
                joining={joining}
                onSignIn={signIn}
                onAdminLinkCopied={() => follow('admin')}
                onDisconnect={() => setDisconnecting(true)}
                onJoin={coworkerId => void join(coworkerId)}
                onLeave={leave}
            />
            {disconnecting && setup?.organization && <DisconnectMicrosoft organization={setup.organization} coworkers={addon.coworkers.length} onClose={() => setDisconnecting(false)} onDisconnected={retry} />}
        </>
    )
}

function DisconnectMicrosoft({ organization, coworkers, onClose, onDisconnected }: { organization: string; coworkers: number; onClose: () => void; onDisconnected: () => void }) {
    const t = useTranslations('dialogs.teams')
    const tAccounts = useTranslations('apps.accounts')
    const errorText = useErrorText()
    const bumpRevision = usePaidAppsStore(s => s.bumpRevision)
    const [pending, setPending] = useState(false)

    const disconnect = async () => {
        setPending(true)
        const result = await disconnectTeamsAction()
        setPending(false)
        onClose()
        // Refused halfway, some coworkers may have left already.
        bumpRevision()
        onDisconnected()
        if (!result.ok) toast.error(errorText(result))
    }

    return (
        <ConfirmDialog
            open
            onOpenChange={next => !next && !pending && onClose()}
            title={tAccounts('disconnectTitle', { name: organization })}
            description={coworkers > 0 ? t('disconnectDescription', { count: coworkers }) : undefined}
            confirmLabel={tAccounts('disconnect')}
            pending={pending}
            onConfirm={event => {
                event.preventDefault()
                void disconnect()
            }}
        />
    )
}

function TeamsSkeleton() {
    return (
        <div className="flex flex-col gap-6">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-52 rounded-xl" />
        </div>
    )
}
