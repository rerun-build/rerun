'use client'

import { ProviderIcon } from '@/lib/engine/provider-icons'

// The providers behind the API key road, shown as a logo strip so the word "key" is not the only
// thing saying what it covers.
const KEY_LOGOS = ['openrouter', 'anthropic', 'openai', 'google'] as const

export function KeyLogos({ className = 'size-3.5' }: { className?: string }) {
    return (
        <span className="flex items-center gap-2">
            {KEY_LOGOS.map(provider => (
                <ProviderIcon key={provider} provider={provider} className={className} />
            ))}
        </span>
    )
}
