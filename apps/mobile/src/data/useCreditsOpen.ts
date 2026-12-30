import { withoutCreditWords, type ChatErrorCopy } from '@rerun/contracts'
import { useMemo } from 'react'
import { useTranslations } from 'use-intl'

import { useAuth } from '@/auth/AuthProvider'

// False once the organization that runs the workspace closed its credits: nothing here speaks of them then.
// A hub older than the setting says nothing, and they are open.
export function useCreditsOpen(): boolean {
    return useAuth().me?.workspace.features?.credits !== false
}

// What a stopped run says, in the words the workspace may read.
export function useChatErrorCopy(): ChatErrorCopy {
    const t = useTranslations('chatErrors')
    const credits = useCreditsOpen()
    return useMemo(() => (credits ? t : withoutCreditWords(t)), [t, credits])
}
