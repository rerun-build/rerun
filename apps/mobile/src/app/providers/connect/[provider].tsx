import { addableProviderSchema } from '@rerun/contracts'
import { useLocalSearchParams } from 'expo-router'

import { useIsWorkspaceAdmin } from '@/auth/AuthProvider'
import { AntigravityConnect, ApiKeyConnect, ChatGptConnect, ClaudeConnect, GrokConnect } from '@/components/providers/connect'
import { ProvidersAdminOnly } from '@/components/providers/screens'

// `reconnect` signs an existing connection in again instead of adding one.
export default function ConnectProviderSheet() {
    const params = useLocalSearchParams<{ provider: string; reconnect?: string }>()
    const provider = addableProviderSchema.safeParse(params.provider)
    const workspaceAdmin = useIsWorkspaceAdmin()
    if (!workspaceAdmin) return <ProvidersAdminOnly />
    if (!provider.success) return null
    const reconnectId = params.reconnect ?? null
    if (provider.data === 'claude') return <ClaudeConnect reconnectId={reconnectId} />
    if (provider.data === 'codex') return <ChatGptConnect reconnectId={reconnectId} />
    if (provider.data === 'grok') return <GrokConnect reconnectId={reconnectId} />
    if (provider.data === 'antigravity') return <AntigravityConnect reconnectId={reconnectId} />
    return <ApiKeyConnect provider={provider.data} reconnectId={reconnectId} />
}
