import { describe, expect, it } from 'vitest'
import { mcpPlaceholderParts } from './mcp-placeholder.js'
import { sameMcpLaunch, type McpLaunch } from './remote-mcp-launch.js'

const launch: McpLaunch = {
    server: 'proton-diag',
    executable: '/opt/homebrew/bin/python3',
    args: ['diagnose.py', '--port', '1143'],
    env: [
        { name: 'BRIDGE_PASSWORD', fromVault: true },
        { name: 'BRIDGE_HOST', fromVault: false, value: '127.0.0.1' },
    ],
}

describe('sameMcpLaunch', () => {
    it('is the same executable, the same arguments in order and the same variables, whatever the label', () => {
        expect(sameMcpLaunch(launch, { ...launch, server: 'proton', env: [...launch.env].reverse() })).toBe(true)
    })

    it('is another launch for any other executable, argument, order or plain value', () => {
        expect(sameMcpLaunch(launch, { ...launch, executable: '/usr/bin/python3' })).toBe(false)
        expect(sameMcpLaunch(launch, { ...launch, args: ['diagnose.py', '1143', '--port'] })).toBe(false)
        expect(sameMcpLaunch(launch, { ...launch, args: ['diagnose.py', '--port'] })).toBe(false)
        expect(sameMcpLaunch(launch, { ...launch, args: ['-c', 'print(1)'] })).toBe(false)
        expect(sameMcpLaunch(launch, { ...launch, env: [launch.env[0]!, { name: 'BRIDGE_HOST', fromVault: false, value: '10.0.0.2' }] })).toBe(false)
        expect(sameMcpLaunch(launch, { ...launch, env: [launch.env[0]!, { name: 'BRIDGE_HOST', fromVault: true }] })).toBe(false)
        expect(sameMcpLaunch(launch, { ...launch, env: [launch.env[0]!] })).toBe(false)
    })
})

describe('mcpPlaceholderParts', () => {
    it('cuts a value where it reads a variable', () => {
        expect(mcpPlaceholderParts('--token=${API_TOKEN}/v1')).toEqual([
            { text: '--token=', variable: false },
            { text: '${API_TOKEN}', variable: true },
            { text: '/v1', variable: false },
        ])
        expect(mcpPlaceholderParts('diagnose.py')).toEqual([{ text: 'diagnose.py', variable: false }])
    })
})
