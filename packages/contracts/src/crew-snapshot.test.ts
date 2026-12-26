import { describe, expect, it } from 'vitest'

import { crewSnapshotOf, type CrewSubject } from './crew-snapshot.js'

const t = (key: string) => key

function subject(id: string, patch: Partial<CrewSubject>): CrewSubject {
    return { id, name: id, status: 'idle', paused: false, description: null, latest: null, ...patch }
}

// RER-1112: a heads-up kept a coworker on the lock screen as waiting on the person until they opened it.
describe('crewSnapshotOf', () => {
    it('leaves out a coworker that waits only for a heads-up to be read', () => {
        const crew = crewSnapshotOf([subject('coach', { status: 'waiting_human', needsYou: 0 })], t)
        expect(crew).toEqual({ waiting: 0, working: 0, members: [] })
    })

    it('shows as stopped a coworker whose heads-up hides an error from its status', () => {
        const crew = crewSnapshotOf([subject('coach', { status: 'waiting_human', needsYou: 0, stopped: 1, latest: { title: 'Mask reminder sent', updatedAt: '2026-12-14T10:00:00Z' } })], t)
        expect(crew.members.map(member => [member.id, member.state, member.line])).toEqual([['coach', 'error', 'line.error']])
        expect(crew.waiting).toBe(0)
    })

    it('keeps a coworker waiting on an answer', () => {
        const crew = crewSnapshotOf([subject('closer', { status: 'waiting_human', needsYou: 1 })], t)
        expect(crew.members.map(member => [member.id, member.state])).toEqual([['closer', 'waiting']])
        expect(crew.waiting).toBe(1)
    })

    // RER-1763: a coworker waiting in its install conversation, with newer messages from other coworkers since.
    it('names the conversation a coworker waits in, not the one that moved last', () => {
        const crew = crewSnapshotOf(
            [
                subject('seo', {
                    status: 'waiting_human',
                    needsYou: 1,
                    latest: { title: 'from email_marketer: Nikhil has decided: you and t', updatedAt: '2026-12-25T15:45:00Z' },
                    waiting: { title: 'Install SEO Strategist', updatedAt: '2026-12-24T11:27:07Z' },
                }),
            ],
            t
        )
        expect(crew.members.map(member => [member.line, member.since])).toEqual([['Install SEO Strategist', '2026-12-24T11:27:07Z']])
    })

    it('keeps the latest conversation of a waiting coworker when an older hub does not name the one it waits in', () => {
        const crew = crewSnapshotOf([subject('seo', { status: 'waiting_human', needsYou: 1, latest: { title: 'Weekly plan', updatedAt: '2026-12-25T15:45:00Z' } })], t)
        expect(crew.members.map(member => [member.line, member.since])).toEqual([['Weekly plan', '2026-12-25T15:45:00Z']])
    })

    it('reads the latest conversation of a coworker at work, whatever it waits on elsewhere', () => {
        const crew = crewSnapshotOf([subject('seo', { status: 'working', needsYou: 1, latest: { title: 'Audit', updatedAt: '2026-12-25T15:45:00Z' }, waiting: { title: 'Install SEO Strategist', updatedAt: '2026-12-24T11:27:07Z' } })], t)
        expect(crew.members.map(member => [member.state, member.since])).toEqual([['working', '2026-12-25T15:45:00Z']])
    })

    it('keeps a waiting coworker as it was when an older hub does not count the answers it waits on', () => {
        const crew = crewSnapshotOf([subject('closer', { status: 'waiting_human' })], t)
        expect(crew.members.map(member => member.state)).toEqual(['waiting'])
    })
})
