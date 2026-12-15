import { describe, expect, it } from 'vitest'

import { vaultMcpInputOf, type ServerForm } from './mcp-server-form'

const KEY = 'sk_live_51HxQwErTyUiOpAsDfGhJkL'

function form(patch: Partial<ServerForm>): ServerForm {
    return { name: 'acme', transport: 'http', command: '', argsText: '', url: '', envText: '', headersText: '', runsOn: null, ...patch }
}

describe('a server of the MCP tab, as the Vault takes it', () => {
    it('keeps the headers of a remote server as pairs, for the entry to hold', () => {
        expect(vaultMcpInputOf(form({ url: 'https://mcp.acme.co/mcp', headersText: `Authorization=Bearer ${KEY}` }))).toEqual({
            name: 'acme',
            url: 'https://mcp.acme.co/mcp',
            transport: 'http',
            headers: [{ name: 'Authorization', value: `Bearer ${KEY}` }],
            env: [],
            query: [],
        })
    })

    it('takes the key of the address out of it, the other parameters staying', () => {
        const input = vaultMcpInputOf(form({ transport: 'sse', url: `https://mcp.acme.co/sse?region=eu&api_key=${KEY}#top` }))
        expect(input).toMatchObject({ url: 'https://mcp.acme.co/sse?region=eu#top', transport: 'sse', query: [{ name: 'api_key', value: KEY }] })
    })

    it('gives the key of the address back decoded, as the Vault encodes it itself', () => {
        expect(vaultMcpInputOf(form({ url: 'https://mcp.acme.co/mcp?token=abc%2Bdef%2Fghi%3D123456' }))?.query).toEqual([{ name: 'token', value: 'abc+def/ghi=123456' }])
    })

    it('keeps a command, its arguments, its variables and the computer it runs on', () => {
        expect(vaultMcpInputOf(form({ transport: 'stdio', command: 'npx', argsText: '-y\n@modelcontextprotocol/server-everything', envText: `API_KEY=${KEY}`, runsOn: 'computer-1' }))).toEqual({
            name: 'acme',
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-everything'],
            env: [{ name: 'API_KEY', value: KEY }],
            runsOn: 'computer-1',
        })
    })

    it('leaves to the coworker a server reading a variable of its own .env', () => {
        expect(vaultMcpInputOf(form({ url: 'https://mcp.acme.co/mcp', headersText: 'Authorization=Bearer ${ACME_TOKEN}' }))).toBeNull()
        expect(vaultMcpInputOf(form({ transport: 'stdio', command: 'npx', envText: 'API_KEY=${ACME_KEY}' }))).toBeNull()
        expect(vaultMcpInputOf(form({ url: 'https://mcp.acme.co/${ACME_PATH}' }))).toBeNull()
    })

    it('leaves to the coworker a name the Vault would rename', () => {
        expect(vaultMcpInputOf(form({ name: 'GitHub', url: 'https://mcp.acme.co/mcp' }))).toBeNull()
        expect(vaultMcpInputOf(form({ name: 'brave_search', url: 'https://mcp.acme.co/mcp' }))).toBeNull()
        expect(vaultMcpInputOf(form({ name: 'brave-search', url: 'https://mcp.acme.co/mcp' }))?.name).toBe('brave-search')
    })

    it('leaves to the coworker a key the Vault could only keep in the clear', () => {
        expect(vaultMcpInputOf(form({ transport: 'stdio', command: 'npx', argsText: `-y\nacme-mcp\n--token\n${KEY}` }))).toBeNull()
        expect(vaultMcpInputOf(form({ url: `https://mcp.acme.co/u/${KEY}/mcp` }))).toBeNull()
    })
})
