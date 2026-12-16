import { beforeEach, describe, expect, it } from 'vitest'
import { cliThreadToResume, forgetCliThread, forgetCliThreadsOf, rememberCliThread } from './cli-threads.js'

const thread = { threadId: 'thread-1', connectionId: 'cnx-a', throughMessageId: 'msg-2' }

describe('cliThreadToResume', () => {
    beforeEach(() => {
        forgetCliThreadsOf('cnx-a')
        forgetCliThreadsOf('cnx-b')
        rememberCliThread('agent', 'session', thread)
    })

    it('resumes the thread while the session ends on the last message it produced', () => {
        expect(cliThreadToResume('agent', 'session', 'cnx-a', 'msg-2')).toBe('thread-1')
    })

    it('starts over once the session holds a message the thread never saw', () => {
        expect(cliThreadToResume('agent', 'session', 'cnx-a', 'msg-3')).toBeUndefined()
    })

    // Each connection has its own Codex home: a thread of one is unknown to the other.
    it('starts over on another connection', () => {
        expect(cliThreadToResume('agent', 'session', 'cnx-b', 'msg-2')).toBeUndefined()
    })

    it('knows nothing of another session', () => {
        expect(cliThreadToResume('agent', 'other', 'cnx-a', 'msg-2')).toBeUndefined()
    })

    it('forgets a session, and every thread of a swept connection', () => {
        rememberCliThread('agent', 'kept', { ...thread, connectionId: 'cnx-b' })
        forgetCliThread('agent', 'session')
        expect(cliThreadToResume('agent', 'session', 'cnx-a', 'msg-2')).toBeUndefined()

        rememberCliThread('agent', 'session', thread)
        forgetCliThreadsOf('cnx-a')
        expect(cliThreadToResume('agent', 'session', 'cnx-a', 'msg-2')).toBeUndefined()
        expect(cliThreadToResume('agent', 'kept', 'cnx-b', 'msg-2')).toBe('thread-1')
    })
})
