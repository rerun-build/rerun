'use client'

import { useModelsOnOrganizationKey } from '@/components/workspace/workspace-features'
import { rerunCreditOf, type RerunCredit } from '@/lib/engine/ai-sources'
import { useWorkspaceCreditStore } from '@/stores/workspace-credit.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useMemo } from 'react'

// The session's workspace as it loaded, with the credit realtime brought since.
export function useRerunCredit(): RerunCredit {
    const { workspace } = useSession()
    const live = useWorkspaceCreditStore(state => (workspace && state.workspaceId === workspace.id ? state.credit : null))
    const modelsOnOrganizationKey = useModelsOnOrganizationKey()
    return useMemo(() => rerunCreditOf(workspace && live ? { ...workspace, ...live } : workspace, { modelsOnOrganizationKey }), [workspace, live, modelsOnOrganizationKey])
}
