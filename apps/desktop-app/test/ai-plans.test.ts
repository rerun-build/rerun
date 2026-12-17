import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { detectAiPlans, type AiPlansEnv } from '../src/main/ai-plans-detect'

const posix = process.platform !== 'win32'

function fakeHome() {
    const home = mkdtempSync(join(tmpdir(), 'rerun-ai-plans-'))
    const bin = join(home, 'bin')
    mkdirSync(bin, { recursive: true })
    return { home, bin }
}

// A binary on the PATH: an executable file findOnPath can access with X_OK.
function putBinary(bin: string, name: string) {
    const path = join(bin, name)
    writeFileSync(path, '#!/bin/sh\n')
    chmodSync(path, 0o755)
}

function dirs(home: string, bin: string, over: Partial<AiPlansEnv> = {}): AiPlansEnv {
    return {
        home,
        env: { PATH: bin },
        platform: 'linux',
        exists: async path => {
            try {
                const { access } = await import('node:fs/promises')
                await access(path)
                return true
            } catch {
                return false
            }
        },
        hasKeychainItem: () => Promise.resolve(false),
        ...over,
    }
}

describe.skipIf(!posix)('detecting the AI plans signed in on this computer', () => {
    it('finds a plan installed and signed in from its files, nothing else', async () => {
        const { home, bin } = fakeHome()
        putBinary(bin, 'codex')
        mkdirSync(join(home, '.codex'), { recursive: true })
        writeFileSync(join(home, '.codex', 'auth.json'), '{}')

        const plans = await detectAiPlans(dirs(home, bin))
        const codex = plans.find(p => p.provider === 'codex')
        expect(codex).toEqual({ provider: 'codex', installed: true, signedIn: true })
        // Not touched: no file, no binary.
        expect(plans.find(p => p.provider === 'claude')).toEqual({ provider: 'claude', installed: false, signedIn: false })
    })

    it('tells an installed but signed-out CLI apart', async () => {
        const { home, bin } = fakeHome()
        putBinary(bin, 'codex')
        const plans = await detectAiPlans(dirs(home, bin))
        expect(plans.find(p => p.provider === 'codex')).toEqual({ provider: 'codex', installed: true, signedIn: false })
    })

    it('reads Claude from a keychain item on macOS, never a file', async () => {
        const { home, bin } = fakeHome()
        const asked: string[] = []
        const plans = await detectAiPlans(
            dirs(home, bin, {
                platform: 'darwin',
                hasKeychainItem: service => {
                    asked.push(service)
                    return Promise.resolve(service === 'Claude Code-credentials')
                },
            }),
        )
        expect(asked).toContain('Claude Code-credentials')
        expect(plans.find(p => p.provider === 'claude')?.signedIn).toBe(true)
    })

    it('reads Claude from a credentials file off macOS', async () => {
        const { home, bin } = fakeHome()
        mkdirSync(join(home, '.claude'), { recursive: true })
        writeFileSync(join(home, '.claude', '.credentials.json'), '{}')
        const plans = await detectAiPlans(dirs(home, bin))
        expect(plans.find(p => p.provider === 'claude')?.signedIn).toBe(true)
    })

    it('returns one entry per known provider', async () => {
        const { home, bin } = fakeHome()
        const plans = await detectAiPlans(dirs(home, bin))
        expect(plans.map(p => p.provider).sort()).toEqual(['claude', 'codex'])
    })
})
