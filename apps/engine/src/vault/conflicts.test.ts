import { describe, expect, it } from 'vitest'
import { findVaultConflicts } from './conflicts.js'
import type { LoadedVaultItem } from './types.js'

type Footprint = Pick<LoadedVaultItem, 'id' | 'config' | 'env'>

function getxapiAccount(id: string, suffix: string): Footprint {
    const config = {
        kind: 'service',
        slug: 'getxapi',
        name: 'GetXAPI',
        sharedWithAll: false,
        agentIds: ['alice'],
        mcpServers: [{ name: `getxapi${suffix ? `-${suffix}` : ''}`, command: 'npx', args: ['-y', '@getxapi/mcp@latest'] }],
        skills: [{ slug: 'getxapi-usage', name: 'getxapi-usage', description: '', body: '# GetXAPI' }],
    } as unknown as LoadedVaultItem['config']
    return { id, config, env: { [`RERUN_SVC_GETXAPI${suffix ? `_${suffix.toUpperCase()}` : ''}_GETXAPI_KEY`]: id } }
}

function item(id: string, kind: string, env: Record<string, string>, mcpServers: unknown[] = []): Footprint {
    const config = { kind, slug: null, name: id, sharedWithAll: false, agentIds: ['alice'], mcpServers, skills: [] } as unknown as LoadedVaultItem['config']
    return { id, config, env }
}

describe('findVaultConflicts', () => {
    // RER-1750: the key a custom server only sends its host is not in the shell, so a Secret may take its name.
    it('lets a Secret take the name of a key a remote server only sends its host', () => {
        const remote = item('remote', 'mcp', { VAULT_DOCS_AUTHORIZATION: 'server' }, [{ name: 'docs', url: 'https://docs.test/mcp', args: [], env: {}, headers: { Authorization: '${VAULT_DOCS_AUTHORIZATION}' } }])
        const secret = item('secret', 'secret', { VAULT_DOCS_AUTHORIZATION: 'script' })
        expect(findVaultConflicts(secret, [remote], ['alice'])).toEqual([])
        expect(findVaultConflicts(remote, [secret], ['alice'])).toEqual([])
    })

    it('still refuses two servers that each send their host a key of the same name', () => {
        const remote = (id: string) => item(id, 'mcp', { API_KEY: id }, [{ name: id, url: `https://${id}.test/mcp`, args: [], env: {}, headers: { Authorization: 'Bearer ${API_KEY}' } }])
        expect(findVaultConflicts(remote('second'), [remote('first')], ['alice'])).toEqual([{ agentId: 'alice', itemId: 'first', kind: 'env', name: 'API_KEY' }])
    })

    it('still refuses a Secret named like a key the command of a server reads', () => {
        const local = item('local', 'mcp', { CLI_KEY: 'server' }, [{ name: 'local', command: 'node', args: ['--token', '${CLI_KEY}'], env: {}, headers: {} }])
        expect(findVaultConflicts(item('secret', 'secret', { CLI_KEY: 'script' }), [local], ['alice'])).toEqual([{ agentId: 'alice', itemId: 'local', kind: 'env', name: 'CLI_KEY' }])
    })

    it('lets two accounts of one app sit on one coworker once the second has its own names', () => {
        expect(findVaultConflicts(getxapiAccount('second', 'k3x9ab'), [getxapiAccount('first', '')], ['alice'])).toEqual([])
    })

    it('refuses two accounts of one app that share their names', () => {
        const conflicts = findVaultConflicts(getxapiAccount('second', ''), [getxapiAccount('first', '')], ['alice'])
        expect(conflicts).toEqual([
            { agentId: 'alice', itemId: 'first', kind: 'env', name: 'RERUN_SVC_GETXAPI_GETXAPI_KEY' },
            { agentId: 'alice', itemId: 'first', kind: 'server', name: 'getxapi' },
        ])
    })
})
