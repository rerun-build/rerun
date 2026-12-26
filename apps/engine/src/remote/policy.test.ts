import { describe, expect, it } from 'vitest'
import type { RemoteAccessMode, RemoteComputerSettings, RemoteCoworkerApproval } from '@rerun/contracts'
import { fileDecision } from './file-access.js'
import { askAlwaysReason, commandVerdict, coworkerView } from './policy.js'

const NOW = new Date('2026-12-15T10:00:00Z')
const facts = { os: 'mac', workDir: '/Users/claire/Rerun', homeDir: '/Users/claire', shell: 'zsh' } as never

function computer(mode: RemoteAccessMode, coworkers: RemoteCoworkerApproval[] = [], askAlways: string[] = []): { settings: RemoteComputerSettings; facts: never } {
    return { settings: { mode, unattended: true, allowedPrograms: [], allowedFolders: [], screenAlways: false, screenGrants: [], coworkers, askAlways, mcpLaunches: [] }, facts }
}

const trusted = (mode: RemoteAccessMode, expiresAt: string | null = null) => [{ agentId: 'builder', mode, expiresAt }]

describe('coworkerView', () => {
    it('gives the coworker its own mode, every other one the computer mode', () => {
        const view = computer('ask', trusted('full'))
        expect(coworkerView(view, 'builder', NOW).settings.mode).toBe('full')
        expect(coworkerView(view, 'scout', NOW).settings.mode).toBe('ask')
        expect(commandVerdict(coworkerView(view, 'builder', NOW), 'make deploy').allowed).toBe(true)
        expect(commandVerdict(coworkerView(view, 'scout', NOW), 'make deploy').allowed).toBe(false)
    })

    it('can hold one coworker back on a computer in full access', () => {
        expect(commandVerdict(coworkerView(computer('full', trusted('ask')), 'builder', NOW), 'ls').allowed).toBe(false)
    })

    it('falls back on the computer mode once the end date has passed', () => {
        const view = computer('ask', trusted('full', '2026-12-15T09:59:00Z'))
        expect(coworkerView(view, 'builder', NOW).settings.mode).toBe('ask')
        expect(coworkerView(computer('ask', trusted('full', '2026-12-15T10:01:00Z')), 'builder', NOW).settings.mode).toBe('full')
    })

    it('reads "Always asks" only for a coworker with a mode of its own', () => {
        const view = computer('full', trusted('full'), ['git'])
        expect(coworkerView(view, 'builder', NOW).settings.askAlways).toEqual(['git'])
        expect(coworkerView(view, 'scout', NOW).settings.askAlways).toEqual([])
        expect(coworkerView(computer('full', trusted('full', '2026-12-15T09:00:00Z'), ['git']), 'builder', NOW).settings.askAlways).toEqual([])
    })
})

describe('Always asks', () => {
    const view = coworkerView(computer('ask', trusted('full'), ['git', 'Rsync', '~/.config/gh', '/Volumes/Clients']), 'builder', NOW)

    it('holds back a command that starts one of its programs, in full access', () => {
        expect(commandVerdict(view, 'git push origin main')).toMatchObject({ allowed: false, asksAlways: ['git'] })
        expect(commandVerdict(view, 'ls && rsync -a a b').allowed).toBe(false)
        expect(commandVerdict(view, 'ffmpeg -i a b').allowed).toBe(true)
    })

    it('holds back a program named with some of its words', () => {
        const pushes = coworkerView(computer('full', trusted('full'), ['git push']), 'builder', NOW)
        expect(commandVerdict(pushes, 'git -C site push origin main')).toMatchObject({ allowed: false, asksAlways: ['git push'] })
        expect(commandVerdict(pushes, 'git status').allowed).toBe(true)
    })

    it('holds back a command that hides what it runs, in full access', () => {
        for (const command of ['bash -lc "git push"', 'env git push', 'ls | xargs git add']) expect(commandVerdict(view, command)).toMatchObject({ allowed: false, hidesAsksAlways: true })
        expect(commandVerdict(coworkerView(computer('full', trusted('full')), 'builder', NOW), 'bash -lc "git push"').allowed).toBe(true)
    })

    it('names what its owner listed when it holds a command back, and nothing otherwise', () => {
        const mini = { handle: 'mac-mini', ...coworkerView(computer('remember', trusted('full'), ['rm', '~/.ssh', '~/Library/Keychains']), 'builder', NOW) }
        const hidden = askAlwaysReason(mini, commandVerdict(mini, 'bash -c "echo ok"'))
        expect(hidden).toContain('#mac-mini asks before running this command, whatever your mode')
        expect(hidden).toContain('its owner listed rm under Always asks')
        expect(hidden).not.toContain('~/.ssh')
        expect(askAlwaysReason(mini, commandVerdict(mini, 'rm -r build'))).toBe('#mac-mini always asks before running rm: its owner listed it under Always asks.')
        expect(askAlwaysReason(mini, commandVerdict(mini, 'node --version'))).toBeNull()
        const asking = { handle: 'mac-mini', ...coworkerView(computer('full', trusted('ask'), ['rm']), 'builder', NOW) }
        const notFull = askAlwaysReason(asking, commandVerdict(asking, 'bash -c "echo ok"'))
        expect(notFull).toContain('its owner listed rm under Always asks')
        expect(notFull).not.toContain('whatever your mode')
        expect(notFull).not.toContain('off Always asks')
        const foldersOnly ={ handle: 'mac-mini', ...coworkerView(computer('remember', trusted('full'), ['~/.ssh']), 'builder', NOW) }
        expect(commandVerdict(foldersOnly, 'bash run.sh --workers 8').allowed).toBe(true)
    })

    it('leaves it to the coworkers that have a mode of their own, never to a server the computer runs for all', () => {
        expect(coworkerView(computer('full', trusted('full'), ['node']), null, NOW).settings).toMatchObject({ mode: 'full', askAlways: [] })
        expect(commandVerdict(coworkerView(computer('full', trusted('full'), ['node']), null, NOW), 'node server.js').allowed).toBe(true)
    })

    it('asks before any file in one of its folders, unless a yes covers it', () => {
        expect(fileDecision(view, '/Volumes/Clients/acme/brief.pdf', [])).toEqual({ kind: 'ask', path: '/Volumes/Clients/acme/brief.pdf', sensitive: false })
        expect(fileDecision(view, '~/.config/gh/hosts.yml', [])).toMatchObject({ kind: 'ask' })
        expect(fileDecision(view, '/Volumes/Clients/acme/brief.pdf', ['/Volumes/Clients/acme'])).toMatchObject({ kind: 'allowed' })
        expect(fileDecision(view, '/Volumes/Rushes/day2.mov', [])).toMatchObject({ kind: 'allowed', roots: null })
    })
})
