import { describe, expect, it } from 'vitest'
import { buildCallEndMessage, buildJobEndMessage, buildThreadNoteMessage, serializeAnswers, serializeComputerAccessDecision, serializeSpendDecision } from '@rerun/contracts'
import { findComputerGrants, folderKey, normalizeCommand } from './access.js'

const call = (id: string, input: Record<string, unknown>, toolName = 'request_computer_access') => ({ role: 'assistant', contentJson: JSON.stringify([{ type: 'tool-call', toolCallId: id, toolName, input }]) })
const screenResult = (status: string) => ({ role: 'tool', contentJson: JSON.stringify([{ type: 'tool-result', toolCallId: 's1', toolName: 'remote_screen', output: { type: 'json', value: { status } } }]) })
const user = (text: string) => ({ role: 'user', contentJson: JSON.stringify([{ type: 'text', text }]) })
const approve = (computer: string, always?: string) => user(serializeComputerAccessDecision({ computer, decision: 'approved', always }))
const decline = (computer: string) => user(serializeComputerAccessDecision({ computer, decision: 'declined' }))

const ffmpeg = 'ffmpeg -i rush.mov  out.mp4'

describe('findComputerGrants', () => {
    it('grants the exact commands of the latest card the person approved, on that computer', () => {
        const [grant] = findComputerGrants([user('Encode the rushes'), call('t1', { computer: '#Studio-PC', reason: 'encode', commands: [ffmpeg] }), approve('studio-pc')])
        expect(grant.computer).toBe('studio-pc')
        expect([...grant.commands]).toEqual([normalizeCommand(ffmpeg)])
    })

    it('reads the commands of a model that sent them as a JSON string, through the bridge prefix', () => {
        const [grant] = findComputerGrants([call('t1', { computer: 'studio-pc', reason: 'x', commands: JSON.stringify(['ls -la']) }, 'mcp__rerun__request_computer_access'), approve('studio-pc')])
        expect([...grant.commands]).toEqual(['ls -la'])
    })

    it('keeps the folder the card showed, and reads a folder one way however it is written', () => {
        const [grant] = findComputerGrants([call('t1', { computer: 'studio-pc', commands: ['rm -rf build'], cwd: ' ~/Projects/site ' }), approve('studio-pc')])
        expect(grant.cwd).toBe('~/Projects/site')
        const [plain] = findComputerGrants([call('t1', { computer: 'studio-pc', commands: ['ls'] }), approve('studio-pc')])
        expect(plain.cwd).toBeNull()
        const facts = { os: 'mac', workDir: '/Users/claire/Rerun', homeDir: '/Users/claire' } as never
        expect(folderKey(null, facts)).toBe(folderKey('.', facts))
        expect(folderKey(undefined, facts)).toBe(folderKey('/Users/Claire/Rerun/', facts))
        expect(folderKey('~/Projects/site', facts)).toBe(folderKey('../Projects/site', facts))
        expect(folderKey('~/Documents', facts)).not.toBe(folderKey(null, facts))
    })

    it('grants nothing on a no, an unanswered card, or a yes for another computer', () => {
        expect(findComputerGrants([call('t1', { computer: 'studio-pc', commands: ['ls'] }), decline('studio-pc')])).toEqual([])
        expect(findComputerGrants([call('t1', { computer: 'studio-pc', commands: ['ls'] })])).toEqual([])
        expect(findComputerGrants([call('t1', { computer: 'studio-pc', commands: ['ls'] }), approve('laptop')])).toEqual([])
        expect(findComputerGrants([call('t1', { computer: 'studio-pc', commands: ['ls'] }), user('sure, go ahead')])).toEqual([])
    })

    it('ends with the next free message of the person, but lasts through the cards the same task raises', () => {
        const approved = [call('t1', { computer: 'studio-pc', commands: ['ls'] }), approve('studio-pc')]
        expect(findComputerGrants([...approved, user('now do something else')])).toEqual([])
        expect(findComputerGrants([...approved, user(buildThreadNoteMessage({ fromSessionId: 's1', text: 'Approved, go ahead.' }))])).toEqual([])
        const answered = serializeAnswers([{ question: 'Which folder?', answers: ['Rushes'] }])
        expect(findComputerGrants([...approved, call('q1', { questions: [] }, 'ask_user'), user(answered)])).toHaveLength(1)
        expect(findComputerGrants([...approved, user(serializeSpendDecision({ purpose: 'x', decision: 'approved' }))])).toHaveLength(1)
    })

    it('lasts through the end of a job or of a called coworker that wakes the same task', () => {
        const render = ['bash run.sh --workers 1 --frames 300', 'bash run.sh --workers 8']
        const approved = [call('t1', { computer: '#mac-mini', cwd: '/Volumes/DEPO/kpe', commands: render }), approve('mac-mini')]
        const jobEnd = user(buildJobEndMessage({ computer: 'mac-mini', jobId: 'j1', state: 'succeeded', label: 'T10', report: 'Command: bash run.sh --workers 1 --frames 300' }))
        const callEnd = user(buildCallEndMessage({ coworker: 'Merlin', callSessionId: 's1', state: 'failed', report: 'It stopped.' }))
        const [grant] = findComputerGrants([...approved, jobEnd, callEnd])
        expect([...grant.commands]).toEqual(render)
        expect(findComputerGrants([...approved, jobEnd, user('now render the trailer')])).toEqual([])
        const stopped = user(buildJobEndMessage({ computer: 'mac-mini', jobId: 'j1', state: 'stopped', label: 'T10', report: 'Command: bash run.sh --workers 1 --frames 300' }))
        expect(findComputerGrants([...approved, stopped])).toEqual([])
    })

    it('counts the latest card only: an older yes is closed by a newer card', () => {
        const older = [call('t1', { computer: 'studio-pc', commands: ['ls'] }), approve('studio-pc')]
        expect(findComputerGrants([...older, call('t2', { computer: 'studio-pc', commands: ['rm x'] })])).toEqual([])
        expect(findComputerGrants([...older, call('t2', { computer: 'studio-pc', commands: ['rm x'] }), decline('studio-pc')])).toEqual([])
    })

    it('grants the window of a screen card for its task, and only until its session is over', () => {
        const screenCard = [call('t1', { computer: 'studio-pc', reason: 'thumbnails', screen: { app: 'Google Chrome', window: 'ChatGPT' } }), approve('studio-pc')]
        expect(findComputerGrants(screenCard)).toEqual([{ computer: 'studio-pc', commands: new Set(), cwd: null, paths: [], screen: { card: 't1', window: { app: 'Google Chrome', title: 'ChatGPT' }, windowId: null, approvedAt: null } }])
        expect(findComputerGrants([...screenCard, user('another task')])).toEqual([])
        expect(findComputerGrants([...screenCard, screenResult('done')])).toHaveLength(1)
        expect(findComputerGrants([...screenCard, screenResult('ended')])).toEqual([])
        expect(findComputerGrants([...screenCard, screenResult('gave_back')])).toEqual([])
    })

    it('keeps the window the card showed, and when the person said yes', () => {
        const cardResult = { role: 'tool', contentJson: JSON.stringify([{ type: 'tool-result', toolCallId: 't1', toolName: 'request_computer_access', output: { type: 'json', value: { card: { computerId: 'c1', always: null, window: { id: '4242', app: 'Google Chrome', title: 'ChatGPT' } } } } }]) }
        const reply = { ...approve('studio-pc'), createdAt: '2026-12-02T10:00:00.000Z' }
        const [grant] = findComputerGrants([call('t1', { computer: 'studio-pc', screen: { app: 'Google Chrome' } }), cardResult, reply])
        expect(grant.screen).toMatchObject({ card: 't1', windowId: '4242', approvedAt: Date.parse('2026-12-02T10:00:00.000Z') })
    })

    it('keeps the screen through a newer card for commands in the same task', () => {
        const screenCard = [call('t1', { computer: 'studio-pc', screen: { app: 'Chrome' } }), approve('studio-pc')]
        const grants = findComputerGrants([...screenCard, call('t2', { computer: 'studio-pc', commands: ['ls'] }), approve('studio-pc')])
        expect(grants.map(grant => [grant.screen?.card ?? null, [...grant.commands]])).toEqual([
            [null, ['ls']],
            ['t1', []],
        ])
    })

    it('grants only the commands of a card that also named a window: a yes to commands never opens the screen', () => {
        const [grant] = findComputerGrants([call('t1', { computer: 'studio-pc', commands: ['ls'], paths: [], screen: { app: 'PowerShell', window: 'Windows PowerShell' } }), approve('studio-pc')])
        expect([...grant.commands]).toEqual(['ls'])
        expect(grant.screen).toBeNull()
        const byPath = findComputerGrants([call('t1', { computer: 'studio-pc', paths: ['~/Saves'], screen: { app: 'Finder' } }), approve('studio-pc')])
        expect(byPath.map(grant => grant.screen)).toEqual([null])
    })

    it('reads an older screen card, with no window named, as no screen at all', () => {
        expect(findComputerGrants([call('t1', { computer: 'studio-pc', screen: true }), approve('studio-pc')])).toEqual([])
    })

    it('skips what it cannot read', () => {
        expect(findComputerGrants([{ role: 'assistant', contentJson: '{' }, { role: 'assistant', contentJson: '"text"' }, user('hi')])).toEqual([])
    })
})
