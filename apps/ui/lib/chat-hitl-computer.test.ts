import { describe, expect, it } from 'vitest'
import { computerCardFacts, pendingComputerAccess, withHitlVersion } from '@rerun/contracts'
import { HITL_CANCELLED, hitlInputIsUsable, hitlKindOf, parseHitlReply, pendingComputerLink, serializeComputerLinked } from './chat-hitl'

describe('request_computer_access', () => {
    // A build that knows only the first computer card would show a request for a window as one for files.
    it('raises a card for a window of the screen past what older clients draw', () => {
        const screen = { computer: '#lea-mbp', reason: 'Thumbnails', screen: { app: 'Google Chrome', window: 'ChatGPT' } }
        expect(withHitlVersion('request_computer_access', screen)).toEqual({ ...screen, v: 2 })
        const commands = { computer: '#lea-mbp', reason: 'Encode', commands: ['ffmpeg -version'] }
        expect(withHitlVersion('request_computer_access', commands)).toBe(commands)
        const filled = { ...commands, paths: [], screen: { app: 'not-used', window: 'not-used' } }
        expect(withHitlVersion('request_computer_access', filled)).toBe(filled)
    })

    // RER-767: a model that fills every optional field names a window next to its commands.
    it('reads a card for commands or paths as one, whatever window it also names', () => {
        const filled = pendingComputerAccess({ computer: '#xmy', reason: 'saves', commands: ['Get-ChildItem'], paths: [], screen: { app: 'PowerShell', window: 'Windows PowerShell' } })
        expect(filled).toMatchObject({ commands: ['Get-ChildItem'], screen: false, window: null })
        expect(pendingComputerAccess({ computer: '#xmy', reason: 'saves', paths: ['D:\\Saves'], screen: { app: 'Explorer' } })).toMatchObject({ screen: false, window: null })
        expect(pendingComputerAccess({ computer: '#lea-mbp', reason: 'x', commands: [], paths: [], screen: { app: 'Google Chrome', window: 'ChatGPT' } })).toMatchObject({ screen: true, window: { app: 'Google Chrome', title: 'ChatGPT' } })
    })

    // RER-1388: a build that knows only v2 would answer yes without keeping the launch, and the server
    // would stay refused. A yes to it grants no command, file or window either.
    it('raises a card that starts an MCP server past v2, and reads it as that launch alone', () => {
        const launch = { computer: '#abder-mbp', reason: 'Diagnose', mcp: 'proton-diag', commands: ['ls'], paths: ['/tmp'], cwd: '/tmp' }
        expect(withHitlVersion('request_computer_access', launch)).toEqual({ ...launch, v: 3 })
        expect(pendingComputerAccess(launch)).toMatchObject({ mcp: 'proton-diag', commands: [], paths: [], cwd: null, screen: false, window: null })
        expect(pendingComputerAccess({ computer: '#abder-mbp', reason: 'x', commands: ['ls'] }).mcp).toBeNull()
        const env = [{ name: 'BRIDGE_PASSWORD', fromVault: true }]
        const facts = computerCardFacts({ type: 'json', value: { card: { computerId: 'c1', always: null, mcpLaunch: { server: 'proton-diag', executable: '/usr/bin/python3', args: ['diagnose.py'], env } } } })
        expect(facts.mcpLaunch).toEqual({ server: 'proton-diag', executable: '/usr/bin/python3', args: ['diagnose.py'], env })
        expect(computerCardFacts({ card: { computerId: 'c1', mcpLaunch: { server: 'x', env: [{ name: 'A', fromVault: false }] } } }).mcpLaunch).toBeNull()
    })
})

describe('request_computer_link', () => {
    it('needs the reason to draw the card', () => {
        expect(hitlKindOf('request_computer_link')).toBe('computerLink')
        expect(hitlKindOf('mcp__rerun__request_computer_link')).toBe('computerLink')
        expect(hitlInputIsUsable('computerLink', { reason: 'Read the project folder.' })).toBe(true)
        expect(hitlInputIsUsable('computerLink', {})).toBe(false)
        expect(pendingComputerLink({ reason: ' Read the project folder. ' })).toEqual({ reason: 'Read the project folder.' })
    })

    it('reads back the computer it linked, or the skip', () => {
        const reply = serializeComputerLinked({ handle: '#Leas-MacBook-Pro' })
        expect(reply).toContain('Computer link: **LINKED** — #leas-macbook-pro')
        expect(parseHitlReply(reply)).toEqual({ kind: 'computerLink', handle: 'leas-macbook-pro' })
        expect(parseHitlReply(HITL_CANCELLED.computerLink)).toEqual({ kind: 'cancelled', of: 'computerLink' })
        expect(parseHitlReply('Computer link: linked, I think')).toBeNull()
    })
})
