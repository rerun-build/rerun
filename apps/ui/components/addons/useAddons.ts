'use client'

import { useCallback, useEffect } from 'react'
import { toast } from 'sonner'

import { useErrorText } from '@/hooks/useErrorText'
import { hasChannels, useAddonsStore } from '@/stores/addons.store'
import { usePaidAppsStore } from '@/stores/paid-apps.store'
import { useSession } from '@/supabase/session/SessionProvider'

import type { AddonChange, AddonSlug } from './addon'

/** The add-ons of the workspace, read again each time an account is connected or removed. `onSaved` runs once a change made here is kept. */
export function useAddons({ onSaved }: { onSaved?: () => void } = {}) {
    const workspaceId = useSession().workspace?.id ?? null
    const revision = usePaidAppsStore(s => s.revision)
    const shown = useAddonsStore(s => s.workspaceId === workspaceId)
    const addons = useAddonsStore(s => s.addons)
    const refusal = useAddonsStore(s => s.refusal)
    const load = useAddonsStore(s => s.load)
    const save = useAddonsStore(s => s.change)
    const errorText = useErrorText()

    const reload = useCallback(() => {
        if (workspaceId !== null) void load(workspaceId)
    }, [load, workspaceId])

    useEffect(() => reload(), [reload, revision])

    const onChange: AddonChange = useCallback(
        async next => {
            const refused = await save(next)
            if (refused) toast.error(errorText(refused))
            else onSaved?.()
            return !refused
        },
        [save, errorText, onSaved],
    )

    return { addons: shown ? addons : null, refusal: shown ? refusal : null, reload, onChange }
}

/** The channels of Slack or Teams, asked of it each time its page opens or one of its accounts changes. */
export function useAddonChannels(open: AddonSlug | null | undefined) {
    const slug = hasChannels(open) ? open : null
    const addon = useAddonsStore(s => s.addons?.find(item => item.slug === slug))
    const loadChannels = useAddonsStore(s => s.loadChannels)
    const accounts = addon?.connected ? addon.accounts.map(account => `${account.id}:${account.status}`).join() : null
    useEffect(() => {
        if (slug && accounts !== null) void loadChannels(slug)
    }, [slug, accounts, loadChannels])
}
