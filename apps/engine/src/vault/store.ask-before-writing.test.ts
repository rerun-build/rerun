import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-vault-ask-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''

const { beforeAll, describe, expect, it } = await import('vitest')
const { migrate } = await import('../db/migrate.js')
const { createVaultItem, getVaultItem, updateVaultItem } = await import('./store.js')

beforeAll(async () => {
    await migrate()
})

// RER-1710: the hub empties an entry whose new key was refused, and reads the person's choice back from the
// entry at its next compile.
describe('Ask before posting on a Vault item', () => {
    const docs = { name: 'docs', url: 'https://docs.test/mcp', args: [], env: {}, headers: {}, askBeforeWriting: true }

    it('outlives a patch that empties the servers', async () => {
        const { id } = await createVaultItem({ kind: 'service', slug: 'docs', name: 'Docs', mcpServers: [docs], askBeforeWriting: true, agentIds: [], createdBy: null })
        await updateVaultItem(id, { status: 'needs_config', mcpServers: [], skills: [], oauth: null })
        const item = await getVaultItem(id)
        expect(item.config.mcpServers).toEqual([])
        expect(item.config.askBeforeWriting).toBe(true)
    })

    it('is switched off by a patch that names it', async () => {
        const { id } = await createVaultItem({ kind: 'service', slug: 'docs', name: 'Docs', mcpServers: [docs], askBeforeWriting: true, agentIds: [], createdBy: null })
        await updateVaultItem(id, { mcpServers: [{ ...docs, askBeforeWriting: false }], askBeforeWriting: false })
        expect((await getVaultItem(id)).config.askBeforeWriting).toBe(false)
    })
})
