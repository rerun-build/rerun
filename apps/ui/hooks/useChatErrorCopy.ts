'use client'

import { withoutCreditWords, type ChatErrorCopy } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useMemo } from 'react'

import { useWorkspaceFeature } from '@/components/workspace/workspace-features'

// What a stopped run says, in the words the workspace may read.
export function useChatErrorCopy(): ChatErrorCopy {
    const t = useTranslations('chatErrors')
    const credits = useWorkspaceFeature('credits')
    return useMemo(() => (credits ? t : withoutCreditWords(t)), [t, credits])
}
