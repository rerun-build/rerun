import { describe, expect, it, vi } from 'vitest'
import { agentConfigSchema, remoteComputerSettingsSchema, type RemoteComputerView } from '@rerun/contracts'

vi.mock('../vault/store.js', () => ({ findVaultItem: (id: string) => (id === 'proton-item' ? { env: { BRIDGE_PASSWORD: 'item-secret', BRIDGE_USER: 'claire' } } : null) }))

const { askForMcpLaunch, declaredMcpLaunch, mcpLaunchKept, mcpServerWaitsForYes, unkeepableMcpLaunch } = await import('./mcp-launch.js')

const server = { name: 'proton-diag', command: '/opt/homebrew/bin/python3', args: ['diagnose.py', '--token', '${API_TOKEN}'], env: { API_KEY: '${API_KEY}', BRIDGE_HOST: '127.0.0.1' }, headers: {}, runsOn: 'c1' }

function computer(settings: Partial<RemoteComputerView['settings']> = {}, extra: Partial<RemoteComputerView> = {}): RemoteComputerView {
    return {
        id: 'c1',
        handle: 'studio-pc',
        name: 'Studio PC',
        online: true,
        paused: false,
        connectedAt: null,
        lastSeenAt: null,
        appVersion: '0.15.0',
        protocol: 3,
        capabilities: ['shell', 'mcp'],
        facts: null,
        settings: remoteComputerSettingsSchema.parse(settings),
        runningJobs: 0,
        ...extra,
    }
}

describe('the declared launch of an MCP server on a computer', () => {
    it('names its secrets without their values, and keeps an argument that reads one as written', () => {
        const launch = declaredMcpLaunch(server)
        expect(launch).toEqual({
            server: 'proton-diag',
            executable: '/opt/homebrew/bin/python3',
            args: ['diagnose.py', '--token', '${API_TOKEN}'],
            env: [
                { name: 'API_KEY', fromVault: true },
                { name: 'BRIDGE_HOST', fromVault: false, value: '127.0.0.1' },
            ],
        })
    })

    it('names every variable of its Vault item without its value', () => {
        const launch = declaredMcpLaunch({ ...server, env: { BRIDGE_HOST: '127.0.0.1' }, vaultItemId: 'proton-item' })
        expect(launch?.env).toEqual([
            { name: 'BRIDGE_PASSWORD', fromVault: true },
            { name: 'BRIDGE_USER', fromVault: true },
            { name: 'BRIDGE_HOST', fromVault: false, value: '127.0.0.1' },
        ])
        expect(JSON.stringify(launch)).not.toMatch(/item-secret|claire/)
    })

    it('has none for a server with no command', () => {
        expect(declaredMcpLaunch({ ...server, command: undefined, url: 'https://mcp.example.com' })).toBeNull()
    })
})

describe('an MCP server that waits for the yes of its computer', () => {
    it('waits where the computer asks first, and no longer once its exact launch is kept', () => {
        expect(mcpServerWaitsForYes(computer({ mode: 'ask' }), server)).toBe(true)
        expect(mcpServerWaitsForYes(computer({ mode: 'remember', allowedPrograms: ['python3'] }), server)).toBe(true)
        const kept = { ...declaredMcpLaunch(server)!, id: 'k1', grantedAt: new Date().toISOString() }
        expect(mcpServerWaitsForYes(computer({ mode: 'ask', mcpLaunches: [kept] }), server)).toBe(false)
        expect(mcpServerWaitsForYes(computer({ mode: 'ask', mcpLaunches: [{ ...kept, args: ['other.py'] }] }), server)).toBe(true)
        expect(mcpServerWaitsForYes(computer({ mode: 'ask', mcpLaunches: [{ ...kept, env: [{ name: 'BRIDGE_HOST', fromVault: false, value: '10.0.0.2' }, { name: 'API_KEY', fromVault: true }] }] }), server)).toBe(true)
    })

    it('does not wait where a yes would change nothing', () => {
        expect(mcpServerWaitsForYes(computer({ mode: 'full' }), server)).toBe(false)
        expect(mcpServerWaitsForYes(computer({ mode: 'remember', allowedPrograms: ['resolve-mcp'] }), { ...server, command: 'resolve-mcp', args: [] })).toBe(false)
        expect(mcpServerWaitsForYes(computer({ mode: 'ask', unattended: false }), server)).toBe(false)
        expect(mcpServerWaitsForYes(computer({ mode: 'ask' }, { online: false }), server)).toBe(false)
        expect(mcpServerWaitsForYes(computer({ mode: 'ask' }, { paused: true }), server)).toBe(false)
    })
})

// A program read from a variable, or a launch past what a card holds, has no card: no yes could keep it as it is.
describe('a launch no yes can keep', () => {
    it('is a program read from a variable, or one too long for a card', () => {
        expect(unkeepableMcpLaunch(declaredMcpLaunch(server)!)).toBeNull()
        const fromVariable = { ...server, command: '${PYTHON_BIN}' }
        expect(unkeepableMcpLaunch(declaredMcpLaunch(fromVariable)!)).toBe('variable')
        expect(mcpServerWaitsForYes(computer({ mode: 'ask' }), fromVariable)).toBe(false)
        const kept = { ...declaredMcpLaunch(fromVariable)!, id: 'k1', grantedAt: new Date().toISOString() }
        expect(mcpLaunchKept(computer({ mode: 'ask', mcpLaunches: [kept] }), declaredMcpLaunch(fromVariable)!)).toBe(false)
        const tooLong = { ...server, args: ['--config', 'x'.repeat(5000)] }
        expect(unkeepableMcpLaunch(declaredMcpLaunch(tooLong)!)).toBe('size')
        expect(mcpServerWaitsForYes(computer({ mode: 'ask' }), tooLong)).toBe(false)
    })
})

describe('what a coworker is told about a server that waits for that yes', () => {
    it('raises the card only when it reaches the linked computers', () => {
        expect(askForMcpLaunch(agentConfigSchema.parse({ name: 'x' }), 'studio-pc', 'proton-diag')).toMatch(/call request_computer_access with computer "#studio-pc", mcp "proton-diag"/)
        const without = askForMcpLaunch(agentConfigSchema.parse({ name: 'x', tools: { remoteComputers: false } }), 'studio-pc', 'proton-diag')
        expect(without).toMatch(/You cannot ask for it yourself/)
        expect(without).not.toContain('request_computer_access')
        expect(askForMcpLaunch(agentConfigSchema.parse({ name: 'x', readOnly: true }), 'studio-pc', 'proton-diag')).toMatch(/You cannot ask for it yourself/)
    })
})
