import { facebookProvider } from './providers/facebook'
import { typeformProvider } from './providers/typeform'
import { xProvider } from './providers/x'
import type { ManagedProvider } from './types'

const PROVIDERS: Record<string, ManagedProvider> = {
    [facebookProvider.id]: facebookProvider,
    [typeformProvider.id]: typeformProvider,
    [xProvider.id]: xProvider,
}

export function getManagedProvider(id: string): ManagedProvider | undefined {
    return PROVIDERS[id]
}
