'use client'

import { useEffect, useState } from 'react'

import { createClient } from '@/supabase/client'
import { useSession } from '@/supabase/session/SessionProvider'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

/** The Chief of Staff's row in the database, which the app calls by its name everywhere else. Undefined while it is read, null when there is none. */
export function useForemanRowId(): string | null | undefined {
    const workspaceId = useSession().workspace?.id
    const [read, setRead] = useState<{ workspaceId: number; rowId: string | null } | null>(null)
    useEffect(() => {
        if (!workspaceId) return
        let alive = true
        void selectMaybeSingle(createClient(), 'agents', ['id'] as const, { workspace_id: workspaceId, kind: 'foreman' }).then(({ data }) => {
            if (alive) setRead({ workspaceId, rowId: data?.id ?? null })
        })
        return () => {
            alive = false
        }
    }, [workspaceId])
    return read && read.workspaceId === workspaceId ? read.rowId : undefined
}
