import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { ProviderIcon, providerGlyph } from './provider-icons'

const PROVIDERS = ['rerun', 'anthropic', 'claude', 'openai', 'codex', 'cursor', 'google', 'apple', 'openrouter', 'opencode', 'grok', 'antigravity', 'kimi', 'azure', 'microsoft']

describe('ProviderIcon', () => {
    it.each(PROVIDERS)('draws the mark of %s', provider => {
        expect(renderToStaticMarkup(<ProviderIcon provider={provider} />)).toMatchSnapshot()
    })

    it('gives the glyph of a provider at the size its tile asks for', () => {
        const Glyph = providerGlyph('claude')
        expect(renderToStaticMarkup(<Glyph className="size-6" />)).toBe(renderToStaticMarkup(<ProviderIcon provider="claude" className="size-6" />))
        expect(renderToStaticMarkup(<Glyph className="size-6" />)).toContain('class="size-6"')
    })

    it('falls back to the server for a provider without a logo, and to nothing without a provider', () => {
        const server = renderToStaticMarkup(<ProviderIcon provider="my-own-router" />)
        expect(server).toContain('<svg')
        expect(PROVIDERS.map(provider => renderToStaticMarkup(<ProviderIcon provider={provider} />))).not.toContain(server)
        expect(renderToStaticMarkup(<ProviderIcon provider={null} />)).toBe('')
    })
})
