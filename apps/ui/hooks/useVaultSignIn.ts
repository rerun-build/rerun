'use client'

import { useEffect, useState } from 'react'

import type { McpSignInServer } from '@/lib/services/types'

// The entry of the Vault a sign-in card names, read each time a card opens so its status is never an old
// one. A failed read settles on none: the card then only knows the coworker's own servers. `probe` off
// leaves the server undialed, for a receipt that only names it; without an `agentId` nothing is read.
export function useVaultSignIn(agentId: string | undefined, name: string, { probe = true }: { probe?: boolean } = {}): { entry: McpSignInServer | null; loaded: boolean } {
    const [read, setRead] = useState<{ key: string; entry: McpSignInServer | null } | null>(null)
    const key = `${agentId}/${name}`

    useEffect(() => {
        if (!agentId) return
        let stale = false
        fetch(`/api/agents/${agentId}/mcp-sign-in?name=${encodeURIComponent(name)}${probe ? '' : '&probe=off'}`)
            .then(async res => (res.ok ? ((await res.json()) as { entry: McpSignInServer | null }).entry : null))
            .catch(() => null)
            .then(entry => {
                if (!stale) setRead({ key, entry: entry ?? null })
            })
        return () => {
            stale = true
        }
    }, [agentId, name, key, probe])

    return read?.key === key ? { entry: read.entry, loaded: true } : { entry: null, loaded: false }
}
