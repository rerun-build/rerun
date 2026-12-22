import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-vault-sealed-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_HUB_BASE_URL = ''

const { randomBytes } = await import('node:crypto')
const { beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { mkdir, readFile, rm, writeFile } = await import('node:fs/promises')
const { vaultItemDir, vaultItemEnvPath, vaultTokenPath, vaultTokensDir } = await import('../config/paths.js')
const { migrate } = await import('../db/migrate.js')
const { createVaultItem, forgetVaultCache, getVaultItem, listVaultItemsSync, sealVaultFiles, updateVaultItemEnv } = await import('./store.js')
const { copyVaultTokens, loadVaultToken, saveVaultToken } = await import('./tokens.js')
const { resetKeyringForTests, secretsHealth, setDataKeysForTests, whenDataKeysHeld } = await import('../secrets/keyring.js')
const { SealedSecretError, sealContent, sealedKeyId } = await import('../secrets/seal.js')

const key = { id: '3333333333333333', key: randomBytes(32) }
const token = { accessToken: 'notion-token', obtainedAt: 1 }
let id = ''

beforeAll(async () => {
    await migrate()
    id = (await createVaultItem({ kind: 'secret', name: 'Stripe', env: {}, agentIds: [], createdBy: null })).id
    await saveVaultToken(id, 'notion', token)
    await writeFile(vaultItemEnvPath(id), sealContent('STRIPE_KEY=sk-live', 'env', key))
    await writeFile(vaultTokenPath(id, 'notion'), sealContent(JSON.stringify(token), 'json', key))
})

beforeEach(() => {
    resetKeyringForTests()
    forgetVaultCache()
})

describe('a Vault whose secrets are sealed', () => {
    it('is closed as a whole without the key, never listed without the sealed item', async () => {
        expect(() => listVaultItemsSync()).toThrow(SealedSecretError)
        await expect(getVaultItem(id)).rejects.toBeInstanceOf(SealedSecretError)
        await expect(loadVaultToken(id, 'notion')).rejects.toBeInstanceOf(SealedSecretError)
    })

    it('keeps its files byte for byte when written to without the key', async () => {
        const env = await readFile(vaultItemEnvPath(id), 'utf8')
        await expect(updateVaultItemEnv(id, { set: { OTHER: '1' }, remove: [] })).rejects.toBeInstanceOf(SealedSecretError)
        await expect(copyVaultTokens(id, { notion: 'notion2' })).rejects.toBeInstanceOf(SealedSecretError)
        expect(await readFile(vaultItemEnvPath(id), 'utf8')).toBe(env)
    })

    it('opens with the key, synchronously as a run reads it', async () => {
        await setDataKeysForTests([key])
        expect(listVaultItemsSync().find(item => item.id === id)?.env).toEqual({ STRIPE_KEY: 'sk-live' })
        await expect(loadVaultToken(id, 'notion')).resolves.toEqual(token)
        await copyVaultTokens(id, { notion: 'notion2' })
        await expect(loadVaultToken(id, 'notion2')).resolves.toEqual(token)
        expect((await updateVaultItemEnv(id, { set: { OTHER: '1' }, remove: [] })).env).toEqual({ STRIPE_KEY: 'sk-live', OTHER: '1' })
    })
})

// RER-1627: the key of a server sat in clear in the data-dir, where a plain read of the files found it.
describe('sealing the Vault', () => {
    // An entry an engine wrote in clear, before it sealed the Vault or while it held no key.
    async function clearItem(value: string): Promise<string> {
        await setDataKeysForTests([key])
        const created = (await createVaultItem({ kind: 'mcp', name: `CMS ${value}`, env: {}, agentIds: [], createdBy: null })).id
        await writeFile(vaultItemEnvPath(created), `CMS_${value.toUpperCase()}=${value}`)
        await mkdir(vaultTokensDir(created), { recursive: true })
        await writeFile(vaultTokenPath(created, 'cms'), JSON.stringify({ accessToken: `${value}-access`, obtainedAt: 1 }))
        forgetVaultCache()
        resetKeyringForTests()
        return created
    }

    it('writes an entry and its sign-in token sealed once the engine holds the key', async () => {
        await setDataKeysForTests([key])
        const sealedId = (await createVaultItem({ kind: 'mcp', name: 'CMS sealed', env: { CMS_TOKEN: 'cms-secret' }, agentIds: [], createdBy: null })).id
        const onDisk = await readFile(vaultItemEnvPath(sealedId), 'utf8')
        expect(onDisk).not.toContain('cms-secret')
        expect(sealedKeyId(onDisk, 'env')).toBe(key.id)
        forgetVaultCache()
        expect((await getVaultItem(sealedId)).env).toEqual({ CMS_TOKEN: 'cms-secret' })
        await saveVaultToken(sealedId, 'cms', { accessToken: 'cms-access', obtainedAt: 2 })
        const tokenOnDisk = await readFile(vaultTokenPath(sealedId, 'cms'), 'utf8')
        expect(tokenOnDisk).not.toContain('cms-access')
        expect(sealedKeyId(tokenOnDisk, 'json')).toBe(key.id)
        await expect(loadVaultToken(sealedId, 'cms')).resolves.toEqual({ accessToken: 'cms-access', obtainedAt: 2 })
        await rm(vaultItemDir(sealedId), { recursive: true, force: true })
    })

    it('seals the entries left in clear as soon as the key comes, and changes nothing run again', async () => {
        const plain = await clearItem('legacy')
        const alreadySealed = await readFile(vaultItemEnvPath(id), 'utf8')
        await whenDataKeysHeld(sealVaultFiles)
        expect(await readFile(vaultItemEnvPath(plain), 'utf8')).toBe('CMS_LEGACY=legacy')
        expect(await readFile(vaultTokenPath(plain, 'cms'), 'utf8')).toContain('legacy-access')
        await setDataKeysForTests([key])
        const onDisk = await readFile(vaultItemEnvPath(plain), 'utf8')
        expect(onDisk).not.toContain('legacy')
        const tokenOnDisk = await readFile(vaultTokenPath(plain, 'cms'), 'utf8')
        expect(sealedKeyId(tokenOnDisk, 'json')).toBe(key.id)
        expect(await readFile(vaultItemEnvPath(id), 'utf8')).toBe(alreadySealed)
        expect(secretsHealth().sealedFiles).toBeGreaterThanOrEqual(2)
        expect(await sealVaultFiles()).toBe(0)
        expect(await readFile(vaultItemEnvPath(plain), 'utf8')).toBe(onDisk)
        expect(await readFile(vaultTokenPath(plain, 'cms'), 'utf8')).toBe(tokenOnDisk)
        forgetVaultCache()
        expect((await getVaultItem(plain)).env).toEqual({ CMS_LEGACY: 'legacy' })
        await expect(loadVaultToken(plain, 'cms')).resolves.toEqual({ accessToken: 'legacy-access', obtainedAt: 1 })
        await rm(vaultItemDir(plain), { recursive: true, force: true })
    })
})
