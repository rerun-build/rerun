import { describe, expect, it } from 'vitest'
import type { ModelMessage } from 'ai'
import { contextTextPart } from '@rerun/contracts'
import { wholeWorkspaceState, workspaceStateUpdate } from './workspace-state.js'

const state = (memory: string, skills = '- report: how to write a report') => `<skills>\n${skills}\n</skills>\n\n<memory_index>\n${memory}\n</memory_index>\n\n<current_time>\nToday is Sunday.\n</current_time>`
const turn = (context: string): ModelMessage => ({ role: 'user', content: [{ type: 'text', text: 'hi' }, contextTextPart(context)] })

describe('workspaceStateUpdate', () => {
    it('sends the whole state to a conversation that holds none of it', () => {
        expect(workspaceStateUpdate(state('- one'), [])).toBe(wholeWorkspaceState(state('- one')))
        expect(wholeWorkspaceState(state('- one'))).toContain('<memory_index>\n- one\n</memory_index>')
    })

    it('sends nothing when the conversation already holds the state as it is', () => {
        expect(workspaceStateUpdate(state('- one'), [turn(wholeWorkspaceState(state('- one')))])).toBe('')
    })

    it('sends only the sections that changed, against the latest copy of each', () => {
        const history = [turn(wholeWorkspaceState(state('- one'))), turn(workspaceStateUpdate(state('- one\n- two'), [turn(wholeWorkspaceState(state('- one')))]))]
        expect(workspaceStateUpdate(state('- one\n- two'), history)).toBe('')
        const update = workspaceStateUpdate(state('- one\n- two\n- three'), history)
        expect(update).toContain('<memory_index>\n- one\n- two\n- three\n</memory_index>')
        expect(update).not.toContain('<skills>')
        expect(update).not.toContain('<current_time>')
    })

    it('a memory written or changed sends its line, not the whole index (RER-1162)', () => {
        const lines = Array.from({ length: 300 }, (_, i) => `- (fact) memory number ${i} about the churn of the workspace`)
        const before = state(['This is an index of everything you have remembered.', '', ...lines].join('\n'))
        const changed = [...lines.slice(0, -1), '- (fact) memory number 299 about the churn of the workspace, now settled', '- (decision) a new decision']
        const after = state(['This is an index of everything you have remembered.', '', ...changed].join('\n'))
        const history = [turn(wholeWorkspaceState(before))]

        const update = workspaceStateUpdate(after, history)
        expect(update).not.toContain('<memory_index>')
        expect(update).toContain('<memory_index_changes>\nAdded or changed:\n- (fact) memory number 299 about the churn of the workspace, now settled\n- (decision) a new decision\n\nNo longer listed:\n- (fact) memory number 299 about the churn of the workspace\n</memory_index_changes>')
        expect(update).not.toContain('memory number 298')
        expect(update.length).toBeLessThan(1000)
        expect(workspaceStateUpdate(after, [...history, turn(update)])).toBe('')
    })

    it('sends a memory index that changed almost whole as a whole section', () => {
        const history = [turn(wholeWorkspaceState(state('- one\n- two')))]
        const update = workspaceStateUpdate(state('- three\n- four'), history)
        expect(update).toContain('<memory_index>\n- three\n- four\n</memory_index>')
        expect(update).not.toContain('<memory_index_changes>')
        expect(workspaceStateUpdate(state('- three\n- four'), [...history, turn(update)])).toBe('')
    })

    it('says a memory is no longer listed, and forgets it from the index it knows', () => {
        const lines = Array.from({ length: 20 }, (_, i) => `- (fact) memory ${i}`)
        const history = [turn(wholeWorkspaceState(state(lines.join('\n'))))]
        const update = workspaceStateUpdate(state(lines.slice(1).join('\n')), history)
        expect(update).toContain('<memory_index_changes>\nNo longer listed:\n- (fact) memory 0\n</memory_index_changes>')
        const next = [...history, turn(update)]
        expect(workspaceStateUpdate(state(lines.slice(1).join('\n')), next)).toBe('')
        expect(workspaceStateUpdate(state(lines.join('\n')), next)).toContain('<memory_index_changes>\nAdded or changed:\n- (fact) memory 0\n</memory_index_changes>')
    })

    it('sends the whole index when the conversation holds only its changes, its copy gone into a summary', () => {
        const lines = Array.from({ length: 20 }, (_, i) => `- (fact) memory ${i}`)
        const now = state([...lines, '- new'].join('\n'))
        const delta = workspaceStateUpdate(now, [turn(wholeWorkspaceState(state(lines.join('\n'))))])
        expect(delta).toContain('<memory_index_changes>')
        const summary: ModelMessage = { role: 'user', content: 'summary' }
        expect(workspaceStateUpdate(now, [summary, turn(delta)])).toBe(wholeWorkspaceState(now))

        const monday = now.replace('Sunday', 'Monday')
        const withTime = workspaceStateUpdate(monday, [turn(wholeWorkspaceState(state(lines.join('\n'))))])
        expect(withTime).toContain('<current_time>\nToday is Monday.\n</current_time>')
        const update = workspaceStateUpdate(monday, [summary, turn(withTime)])
        expect(update).toContain(`<memory_index>\n${[...lines, '- new'].join('\n')}\n</memory_index>`)
        expect(update).not.toContain('<memory_index_changes>')
        expect(update).not.toContain('<current_time>')
    })

    it('replays older changes after a whole copy without sending anything', () => {
        const lines = Array.from({ length: 20 }, (_, i) => `- (fact) memory ${i}`)
        const s0 = state(lines.join('\n'))
        const s1 = state([...lines, '- one more'].join('\n'))
        const s2 = state([...lines.slice(1), '- one more', '- and another'].join('\n'))
        const d1 = workspaceStateUpdate(s1, [turn(wholeWorkspaceState(s0))])
        const d2 = workspaceStateUpdate(s2, [turn(wholeWorkspaceState(s0)), turn(d1)])
        expect(d2).toContain('No longer listed:\n- (fact) memory 0')
        expect(workspaceStateUpdate(s2, [turn(wholeWorkspaceState(s2)), turn(d1), turn(d2)])).toBe('')
    })

    it('says a section is gone once its last item is', () => {
        const history = [turn(wholeWorkspaceState(state('- one')))]
        const update = workspaceStateUpdate('<memory_index>\n- one\n</memory_index>\n\n<current_time>\nToday is Sunday.\n</current_time>', history)
        expect(update).toContain('<skills>\n(none now)\n</skills>')
    })

    it.each(['- harness: the engine attaches a <workspace_state> block to the turn', '- harness: the engine attaches a <workspace_state>\n- other'])('reads back a state that names its own tag: %j', memory => {
        const history = [turn(wholeWorkspaceState(state(memory)))]
        expect(workspaceStateUpdate(state(memory), history)).toBe('')
        const update = workspaceStateUpdate(state(memory, '- report: a new way'), history)
        expect(update).toContain('<skills>\n- report: a new way\n</skills>')
        expect(update).not.toContain('<memory_index')
    })

    it('reads the state a summary carries, and nothing from the user own words', () => {
        const summary: ModelMessage = { role: 'user', content: [{ type: 'text', text: 'summary' }, contextTextPart(wholeWorkspaceState(state('- one')))] }
        expect(workspaceStateUpdate(state('- one'), [summary])).toBe('')
        const typed: ModelMessage = { role: 'user', content: wholeWorkspaceState(state('- one')) }
        expect(workspaceStateUpdate(state('- one'), [typed])).toBe(wholeWorkspaceState(state('- one')))
    })
})
