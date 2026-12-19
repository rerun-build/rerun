import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { PINS_FILE, bump, bumpKind, changelogSection, check, readPins, sources, writePins, writeSdkOverride } from './cli-pins.mjs'

const sha = char => char.repeat(64)

const PINS = {
    codex: { version: '0.177.1' },
    kimi: { version: '2.10.1', sha256: { 'linux-x64': { archive: sha('a'), binary: sha('b') } } },
    antigravity: { version: '1.5.32', sha256: { linux_x64: sha('c') } },
    claudeAgentSdk: { version: '0.3.322' },
}

// What npm and GitHub answer, by URL.
function fakeRegistry(extra = {}) {
    const responses = {
        'https://registry.npmjs.org/@openai/codex/latest': { version: '0.179.0' },
        'https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk/latest': { version: '0.3.353' },
        'https://registry.npmjs.org/@moonshot-ai/kimi-code/latest': { version: '2.11.0' },
        'https://api.github.com/repos/google-antigravity/antigravity-cli/releases?per_page=20': [
            { tag_name: '2.0.0-beta.1', prerelease: true },
            { tag_name: '1.6.1', prerelease: false },
            { tag_name: '1.6.0', prerelease: false },
        ],
        'https://api.github.com/repos/google-antigravity/antigravity-cli/releases/tags/1.6.1': {
            body: '- Added plugins',
            assets: [{ name: 'agy_cli_linux_x64.tar.gz', digest: `sha256:${sha('d')}` }],
        },
        'https://api.github.com/repos/MoonshotAI/kimi-code/releases/tags/%40moonshot-ai/kimi-code%402.11.0': {
            body: 'Kimi notes',
            assets: [
                { name: 'kimi-code-linux-x64.tar.gz', digest: `sha256:${sha('e')}` },
                { name: 'manifest.json', browser_download_url: 'https://example.test/kimi/manifest.json' },
            ],
        },
        'https://example.test/kimi/manifest.json': { platforms: { 'linux-x64': { checksum: sha('f') } } },
        'https://api.github.com/repos/openai/codex/releases/tags/rust-v0.179.0': { body: '## New Features' },
        ...extra,
    }
    const fetchJson = async url => {
        if (!(url in responses)) throw new Error(`unexpected ${url}`)
        return responses[url]
    }
    const fetchText = async url => {
        if (url.endsWith('CHANGELOG.md')) return '# Changelog\n\n## 0.3.353\n\n- Fixed a thing\n\n## 0.3.352\n\n- Older'
        throw new Error(`unexpected ${url}`)
    }
    return sources({ fetchJson, fetchText })
}

describe('bumpKind', () => {
    it('reads a move of the first number as the only major', () => {
        expect(bumpKind('0.177.1', '0.177.2')).toBe('patch')
        expect(bumpKind('0.177.1', '0.179.0')).toBe('minor')
        expect(bumpKind('1.5.32', '2.0.0')).toBe('major')
        expect(bumpKind('0.177.1', '1.0.0')).toBe('major')
        expect(bumpKind('1.5.32', '1.5.32')).toBe('none')
        expect(bumpKind('1.6.0', '1.5.32')).toBe('downgrade')
    })

    it('refuses a prerelease', () => {
        expect(() => bumpKind('1.5.32', '2.0.0-beta.1')).toThrow(/not a release version/)
    })
})

describe('check', () => {
    it('lists every CLI with the step to its latest release', async () => {
        const rows = await check(fakeRegistry(), PINS)
        expect(rows.map(({ cli, latest, kind }) => [cli, latest, kind])).toEqual([
            ['codex', '0.179.0', 'minor'],
            ['kimi', '2.11.0', 'minor'],
            ['antigravity', '1.6.1', 'minor'],
            ['claudeAgentSdk', '0.3.353', 'patch'],
        ])
    })

    it('keeps going past a source that does not answer', async () => {
        const src = fakeRegistry()
        src.kimi.latest = async () => {
            throw new Error('503')
        }
        const rows = await check(src, PINS)
        expect(rows.find(row => row.cli === 'kimi')).toMatchObject({ latest: null, kind: 'unknown', error: '503' })
        expect(rows.find(row => row.cli === 'codex')?.kind).toBe('minor')
    })
})

describe('bump', () => {
    it('moves Antigravity with the digest GitHub publishes for each asset it downloads', async () => {
        const result = await bump(fakeRegistry(), PINS, 'antigravity')
        expect(result).toMatchObject({ from: '1.5.32', to: '1.6.1', kind: 'minor', changelog: '- Added plugins', liveTest: 'antigravity' })
        expect(result.pins.antigravity).toEqual({ version: '1.6.1', sha256: { linux_x64: sha('d') } })
        expect(result.pins.codex).toBe(PINS.codex)
    })

    it('moves Kimi with the archive digest and the binary checksum of its manifest', async () => {
        const result = await bump(fakeRegistry(), PINS, 'kimi')
        expect(result.pins.kimi).toEqual({ version: '2.11.0', sha256: { 'linux-x64': { archive: sha('e'), binary: sha('f') } } })
    })

    it('stops on a release that lacks the checksum of an asset a box downloads', async () => {
        const src = fakeRegistry({
            'https://api.github.com/repos/google-antigravity/antigravity-cli/releases/tags/1.6.1': { body: '', assets: [] },
        })
        await expect(bump(src, PINS, 'antigravity')).rejects.toThrow(/missing the checksum of linux_x64/)
    })

    it('takes the section of the Agent SDK changelog for its version', async () => {
        const result = await bump(fakeRegistry(), PINS, 'claudeAgentSdk')
        expect(result).toMatchObject({ to: '0.3.353', kind: 'patch', changelog: '- Fixed a thing', liveTest: 'claude' })
    })

    it('says a major is a major, for the watcher to leave it to a human', async () => {
        const src = fakeRegistry({ 'https://api.github.com/repos/openai/codex/releases/tags/rust-v1.0.0': { body: '' } })
        const result = await bump(src, PINS, 'codex', '1.0.0')
        expect(result.kind).toBe('major')
    })

    it('writes nothing new for the pinned version and refuses an older one', async () => {
        expect((await bump(fakeRegistry(), PINS, 'codex', '0.177.1')).kind).toBe('none')
        await expect(bump(fakeRegistry(), PINS, 'codex', '0.170.0')).rejects.toThrow(/older than the pin/)
    })
})

describe('files', () => {
    it('round-trips the pins and moves the override of the Agent SDK', () => {
        const repo = mkdtempSync(join(tmpdir(), 'cli-pins-'))
        mkdirSync(dirname(join(repo, PINS_FILE)), { recursive: true })
        writePins(PINS, repo)
        expect(readPins(repo)).toEqual(PINS)
        writeFileSync(join(repo, 'package.json'), '{\n    "pnpm": { "overrides": { "@anthropic-ai/claude-agent-sdk": "0.3.322" } }\n}\n')
        writeSdkOverride('0.3.353', repo)
        expect(JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).pnpm.overrides['@anthropic-ai/claude-agent-sdk']).toBe('0.3.353')
    })

    it('reads a changelog section up to the next version', () => {
        expect(changelogSection('## 1.1.0\n- a\n### Fixed\n- b\n## 1.0.0\n- c', '1.1.0')).toBe('- a\n### Fixed\n- b')
        expect(changelogSection('## 1.0.0\n- c', '2.0.0')).toBe('')
    })
})
