import { describe, expect, it } from 'vitest'

import { parseBucketKey, planFile, purgeAllowed, type ForemanFile } from './foreman-files-to-engine'
import { reachableEngineUrl } from './storage-to-engine'

const voiceNote = parseBucketKey({ key: '25104/user-ada/fm-general/chat-uploads/mf3k2-a1b2c3-voice.m4a', size: 4096 }) as ForemanFile

describe('parseBucketKey', () => {
    it('reads the workspace and where the file lands in the Chief of Staff folder', () => {
        expect(voiceNote).toEqual({ key: '25104/user-ada/fm-general/chat-uploads/mf3k2-a1b2c3-voice.m4a', size: 4096, workspaceId: 25104, dir: 'chat-uploads', name: 'mf3k2-a1b2c3-voice.m4a' })
    })

    it('keeps a file sent at the root of the conversation at the root of the folder', () => {
        expect(parseBucketKey({ key: '7/user-ada/s1/brief.pdf', size: 1 })).toMatchObject({ workspaceId: 7, dir: '', name: 'brief.pdf' })
    })

    it.each(['brief.pdf', '7/user-ada/brief.pdf', 'workspace/user-ada/s1/brief.pdf', '7/user-ada/s1/'])('leaves aside %j, which is no conversation file', key => {
        expect(parseBucketKey({ key, size: 1 })).toBeNull()
    })
})

describe('planFile', () => {
    it('copies a file the machine does not have', () => {
        expect(planFile(voiceNote, true, new Map()).kind).toBe('copy')
    })

    it('does not write again a file already on the machine', () => {
        expect(planFile(voiceNote, true, new Map([['chat-uploads/mf3k2-a1b2c3-voice.m4a', 4096]])).kind).toBe('done')
    })

    it('stops on a file of the same path with another size', () => {
        expect(planFile(voiceNote, true, new Map([['chat-uploads/mf3k2-a1b2c3-voice.m4a', 12]]))).toEqual({ kind: 'conflict', file: voiceNote, onMachine: 12 })
    })

    it('drops the file of a workspace with no machine', () => {
        expect(planFile(voiceNote, false, new Map()).kind).toBe('drop')
    })
})

describe('reachableEngineUrl', () => {
    it('reaches the engine docker compose started on the port it publishes', () => {
        expect(reachableEngineUrl('http://engine:3000', {})).toBe('http://localhost:3001')
        expect(reachableEngineUrl('http://engine:3000', { RERUN_ENGINE_PORT: '4100' })).toBe('http://localhost:4100')
        expect(reachableEngineUrl('http://engine:3000/', { RERUN_ENGINE_URL: 'http://engine:3000' })).toBe('http://localhost:3001')
    })

    it('leaves a paired server at its own address', () => {
        expect(reachableEngineUrl('https://engine.acme.com', {})).toBe('https://engine.acme.com')
        expect(reachableEngineUrl('10.0.0.4:3000', { RERUN_ENGINE_PORT: '4100' })).toBe('http://10.0.0.4:3000')
    })
})

describe('purgeAllowed', () => {
    it('waits until every file of a workspace with a machine is on it', () => {
        expect(purgeAllowed([planFile(voiceNote, true, new Map([['chat-uploads/mf3k2-a1b2c3-voice.m4a', 4096]])), planFile(voiceNote, false, new Map())])).toBe(true)
        expect(purgeAllowed([planFile(voiceNote, true, new Map())])).toBe(false)
        expect(purgeAllowed([planFile(voiceNote, true, new Map([['chat-uploads/mf3k2-a1b2c3-voice.m4a', 1]]))])).toBe(false)
    })
})
