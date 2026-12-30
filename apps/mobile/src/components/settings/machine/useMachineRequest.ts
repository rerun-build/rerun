import { useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { ApiError, type Caller } from '@/api/client'
import { useAuth } from '@/auth/AuthProvider'

// What a row asks of the machine: held while the hub answers, and an alert says why it refused.
export function useMachineRequest(failedTitle: string, onDone: () => unknown): { pending: boolean; send: (request: (caller: Caller) => Promise<void>) => void } {
    const tCommon = useTranslations('mobileCommon')
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const [pending, setPending] = useState(false)

    const send = (request: (caller: Caller) => Promise<void>) => {
        if (!accessToken || !workspaceId) return
        setPending(true)
        request({ accessToken, workspaceId })
            .then(onDone, (err: unknown) => Alert.alert(failedTitle, err instanceof ApiError ? err.message : tCommon('errors.tryAgainShortly')))
            .finally(() => setPending(false))
    }
    return { pending, send }
}
