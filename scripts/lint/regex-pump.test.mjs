import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { superLinearInput, superLinearLiterals } from './regex-pump.mjs'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const PACKAGES = ['contracts', 'ui', 'db', 'i18n', 'analytics'].map(name => `packages/${name}/src`)
const CLOUD = 'cloud/packages/cloud/src'
const SCANNED = ['apps/ui', 'apps/engine/src', ...PACKAGES, CLOUD].filter(dir => existsSync(path.join(REPO_ROOT, dir)))

// Patterns that read more than linearly but only ever read a short text, or one Rerun writes itself.
const BOUNDED = [
    { file: 'apps/ui/ee/services/organization-theme.service.ts', reason: 'the CSS Google Fonts serves' },
    { file: 'apps/ui/lib/auth/two-step/devices.ts', body: String.raw`CFNetwork\/.*Darwin\/`, reason: 'a User-Agent, which Node caps with every header at 16 KB' },
    { file: 'apps/ui/lib/brand/docs.ts', reason: 'our own docs export' },
    { file: 'apps/ui/lib/brand/help-center.ts', reason: 'our own docs export' },
    { file: 'apps/ui/lib/brand/theme-css.ts', body: String.raw`url\s*\(([^)]*)\)`, reason: 'the CSS of a theme, cut at THEME_CSS_MAX_LENGTH (50,000) characters before it is read' },
    { file: 'apps/ui/lib/chat/engine-history.ts', body: String.raw`(^|__)card_[a-z_]+$`, reason: 'a tool name, which the model APIs cap at 64 characters' },
    { file: 'apps/ui/lib/email/tracked-links.ts', body: String.raw`<a\b[^>]*>`, reason: 'the HTML of our own lifecycle emails' },
    { file: 'apps/ui/lib/engine/parse-mcp-config.ts', reason: 'a config a person pastes, read in their own browser' },
    { file: 'apps/ui/lib/templates/use-cases.ts', reason: 'the descriptions of our own templates' },
    { file: 'apps/engine/src/agents/workspace-state.ts', body: String.raw`<([a-z_]+)>\n([\s\S]*?)\n<\/\1>`, reason: 'the state the engine writes itself, every section closed' },
    { file: 'apps/engine/src/agents/grok.ts', body: String.raw`does not exist or your team|does not have access to (?:it|this model)|model .* (?:is )?not available`, reason: 'an error xAI answers' },
    { file: 'apps/engine/src/db/sharedDb.ts', body: String.raw`\/\*[\s\S]*?\*\/`, reason: 'SQL a coworker writes, one answer of its model at most' },
    { file: 'apps/engine/src/db/sqlStore.ts', reason: 'SQL a coworker writes, one answer of its model at most' },
    { file: 'apps/engine/src/paid-data/sources.ts', body: String.raw`^(?:.+\.)?google\.[a-z.]+$`, reason: 'a host name, already checked against HOST' },
    { file: 'packages/contracts/src/chat-error.ts', body: String.raw`openai api credits used up|no credits remaining.*platform\.openai\.com`, reason: 'an error OpenAI answers' },
    { file: 'packages/contracts/src/chat-table-refs.ts', body: String.raw`'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\/|\bon\s+(?:update|delete)\b`, reason: 'SQL a coworker writes, one answer of its model at most' },
    { file: 'packages/contracts/src/message-preview.ts', reason: 'the start of a message, cut at PREVIEW_SOURCE_MAX characters' },
    { file: 'packages/analytics/src/client.ts', body: String.raw`(?:^|; )ph_[^=]*_posthog=`, reason: 'the cookies of the page, in the browser' },
    { file: 'packages/analytics/src/visit.ts', body: String.raw`(^|\.)google\.[a-z.]+$`, reason: 'the host name of the referrer' },
    { file: `${CLOUD}/blog/headings.ts`, reason: 'a post of our own blog' },
    { file: `${CLOUD}/blog/images.ts`, reason: 'a post of our own blog' },
    { file: `${CLOUD}/blog/translate.ts`, reason: 'a post of our own blog' },
    { file: `${CLOUD}/lib/archive/age-header.ts`, body: String.raw`=+$`, reason: 'base64 of a few bytes, two `=` at most' },
    { file: `${CLOUD}/lib/archive/object-storage-fake.ts`, reason: 'a fake of the object storage, for the tests' },
]

const isBounded = literal => BOUNDED.some(entry => entry.file === literal.file && (entry.body === undefined || entry.body === literal.body))

describe('superLinearInput', () => {
    // Measured in time: a busy machine can blur one reading, never several in a row.
    it.each([String.raw`<meta[^>]+og:image`, String.raw`\[\[[^\]]+\]\]`, String.raw`files\(([^)]*)\)`, String.raw`\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b`])('finds the opener a text can repeat: /%s/', { retry: 3, timeout: 60_000 }, body => {
        expect(superLinearInput(body, 'i')).not.toBeNull()
    })

    it.each([String.raw`<meta>`, String.raw`\bdd\s`, String.raw`[a-z]+`])('lets a pattern read once: /%s/', body => {
        expect(superLinearInput(body, '')).toBeNull()
    })
})

describe('regular expressions of the hub, the engine and the packages', () => {
    it('read each text once, or are listed with the reason their text stays short', () => {
        const found = superLinearLiterals(REPO_ROOT, SCANNED, isBounded).map(({ file, line, body, flags, token }) => `${file}:${line} /${body}/${flags} on ${JSON.stringify(token)} repeated`)
        expect(found).toEqual([])
    }, 120_000)
})
