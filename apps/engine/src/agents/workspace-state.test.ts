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

    it('says a section is gone once its last item is', () => {
        const history = [turn(wholeWorkspaceState(state('- one')))]
        const update = workspaceStateUpdate('<memory_index>\n- one\n</memory_index>\n\n<current_time>\nToday is Sunday.\n</current_time>', history)
        expect(update).toContain('<skills>\n(none now)\n</skills>')
    })

    it('reads the state a summary carries, and nothing from the user own words', () => {
        const summary: ModelMessage = { role: 'user', content: [{ type: 'text', text: 'summary' }, contextTextPart(wholeWorkspaceState(state('- one')))] }
        expect(workspaceStateUpdate(state('- one'), [summary])).toBe('')
        const typed: ModelMessage = { role: 'user', content: wholeWorkspaceState(state('- one')) }
        expect(workspaceStateUpdate(state('- one'), [typed])).toBe(wholeWorkspaceState(state('- one')))
    })
})
