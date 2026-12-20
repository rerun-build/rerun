import { addableProviderSchema } from '@rerun/contracts'
import { useLocalSearchParams } from 'expo-router'

import { useCan } from '@/auth/AuthProvider'
import { AntigravityConnect, ApiKeyConnect, ChatGptConnect, ClaudeConnect, DeviceCodeConnect, MicrosoftConnect } from '@/components/providers/connect'
import { ProvidersNotAllowed } from '@/components/providers/screens'

// `reconnect` signs an existing connection in again instead of adding one.
export default function ConnectProviderSheet() {
    const params = useLocalSearchParams<{ provider: string; reconnect?: string }>()
    const provider = addableProviderSchema.safeParse(params.provider)
    const allowed = useCan('ai.providers')
    if (!allowed) return <ProvidersNotAllowed />
    if (!provider.success) return null
    const reconnectId = params.reconnect ?? null
    if (provider.data === 'claude') return <ClaudeConnect reconnectId={reconnectId} />
    if (provider.data === 'codex') return <ChatGptConnect reconnectId={reconnectId} />
    if (provider.data === 'grok' || provider.data === 'kimi') return <DeviceCodeConnect provider={provider.data} reconnectId={reconnectId} />
    if (provider.data === 'antigravity') return <AntigravityConnect reconnectId={reconnectId} />
    if (provider.data === 'microsoft') return <MicrosoftConnect reconnectId={reconnectId} />
    return <ApiKeyConnect provider={provider.data} reconnectId={reconnectId} />
}
