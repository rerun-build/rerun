// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { admin, conn, item, managerOfA, resetVault } from './vault.harness'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getVaultItem, patchVaultItem } from '@/lib/engine/vault-client'
import { setVaultEntryAskBeforeWriting } from './vault.service'

beforeEach(resetVault)

const server = (name: string, over: Record<string, unknown> = {}) => ({ name, url: `https://${name}.test/mcp`, args: [], env: {}, headers: {}, ...over })

describe('Ask before posting', () => {
    it('switches on every server of an app whose catalog entry never asked (Gmail)', async () => {
        vi.mocked(getVaultItem).mockResolvedValue(item({ mcpServers: [server('gmail'), server('gmail-send')] }) as never)
        await setVaultEntryAskBeforeWriting('item-1', true, managerOfA)
        expect(patchVaultItem).toHaveBeenLastCalledWith(conn, 'item-1', { mcpServers: [server('gmail', { askBeforeWriting: true }), server('gmail-send', { askBeforeWriting: true })], askBeforeWriting: true })
    })

    it('switches off an app that asks by default (X)', async () => {
        vi.mocked(getVaultItem).mockResolvedValue(item({ slug: 'x', name: 'X', mcpServers: [server('x', { askBeforeWriting: true })] }) as never)
        await setVaultEntryAskBeforeWriting('item-1', false, admin)
        expect(patchVaultItem).toHaveBeenLastCalledWith(conn, 'item-1', { mcpServers: [server('x', { askBeforeWriting: false })], askBeforeWriting: false })
    })

    it('refuses an entry with no MCP server, such as a secret', async () => {
        vi.mocked(getVaultItem).mockResolvedValue(item({ kind: 'secret', slug: null, mcpServers: [] }) as never)
        await expect(setVaultEntryAskBeforeWriting('item-1', true, admin)).rejects.toThrow('Only an entry with an MCP server')
        expect(patchVaultItem).not.toHaveBeenCalled()
    })

    it("lets a coworker's run switch it on, never off", async () => {
        const throughCoworker = { ...admin, throughCoworker: { spaceId: 'box-a' } } as typeof admin
        vi.mocked(getVaultItem).mockResolvedValue(item({ mcpServers: [server('gmail', { askBeforeWriting: true })] }) as never)
        await expect(setVaultEntryAskBeforeWriting('item-1', false, throughCoworker)).rejects.toThrow('A coworker cannot switch off')
        expect(patchVaultItem).not.toHaveBeenCalled()
        await setVaultEntryAskBeforeWriting('item-1', true, throughCoworker)
        expect(patchVaultItem).toHaveBeenCalledTimes(1)
    })

    it('follows who may change the entry', async () => {
        vi.mocked(getVaultItem).mockResolvedValue(item({ sharedWithAll: true, agentIds: [], mcpServers: [server('gmail')] }) as never)
        await expect(setVaultEntryAskBeforeWriting('item-1', true, managerOfA)).rejects.toMatchObject({ code: 'vaultAdminOnly' })
        expect(patchVaultItem).not.toHaveBeenCalled()
    })
})
