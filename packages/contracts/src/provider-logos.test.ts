import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { GOOGLE_LOGO, OPENCODE_LOGO, PROVIDER_LOGO_PATHS } from './provider-logos'

const fingerprint = (paths: string[]) => createHash('sha256').update(paths.join('\n')).digest('hex').slice(0, 16)

// Taken from the web kit and from the mobile app while each drew its own copy: a path edited by mistake
// breaks a logo on every surface at once, and nothing else would say so.
const DRAWN: Record<keyof typeof PROVIDER_LOGO_PATHS, string> = {
    claude: '0442033dcc3824e5',
    anthropic: '4da3f62d2b09e87e',
    openai: '50968374c71fdb48',
    openrouter: '19691de0562c53b4',
    gemini: 'a27790dcbe07c23d',
    grok: 'b1c7535771ab4ca5',
    moonshot: '1aa6b19e4ecd9828',
    azure: '8344d87b4c9ee00b',
    microsoft: '1fe27487ebe2e14a',
}

describe('provider logos', () => {
    it.each(Object.entries(DRAWN))('%s keeps its drawing', (logo, drawn) => {
        expect(fingerprint(PROVIDER_LOGO_PATHS[logo as keyof typeof DRAWN])).toBe(drawn)
    })

    it('keeps the drawings of OpenCode and Google', () => {
        expect(fingerprint([OPENCODE_LOGO.frame, OPENCODE_LOGO.core])).toBe('f5b34b05cc2859d1')
        expect(fingerprint(GOOGLE_LOGO.map(({ fill, d }) => `${fill} ${d}`))).toBe('9687b7664e3d87e4')
    })
})
