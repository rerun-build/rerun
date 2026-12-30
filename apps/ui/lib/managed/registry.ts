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

export function managedProviders(): ManagedProvider[] {
    return Object.values(PROVIDERS)
}

// The providers whose calls are sold on the Rerun credit, by the catalogue row each one signs in.
export function creditSoldServiceSlugs(): string[] {
    return Object.values(PROVIDERS).flatMap(provider => (provider.pricing && provider.serviceSlug ? [provider.serviceSlug] : []))
}
