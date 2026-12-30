'use client'

import { useCallback, useEffect } from 'react'
import { toast } from 'sonner'

import { useErrorText } from '@/hooks/useErrorText'
import { useAddonsStore } from '@/stores/addons.store'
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
        next =>
            void save(next).then(refused => {
                if (refused) toast.error(errorText(refused))
                else onSaved?.()
            }),
        [save, errorText, onSaved],
    )

    return { addons: shown ? addons : null, refusal: shown ? refusal : null, reload, onChange }
}

/** The channels of the Slack apps, asked of Slack each time its page opens or one of its accounts changes. */
export function useSlackChannels(open: AddonSlug | null | undefined) {
    const slack = useAddonsStore(s => s.addons?.find(addon => addon.slug === 'slack'))
    const loadChannels = useAddonsStore(s => s.loadChannels)
    const accounts = open === 'slack' && slack?.connected ? slack.accounts.map(account => `${account.id}:${account.status}`).join() : null
    useEffect(() => {
        if (accounts !== null) void loadChannels()
    }, [accounts, loadChannels])
}
