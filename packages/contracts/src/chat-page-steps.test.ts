import { describe, expect, it } from 'vitest'
import { pageStepDetail, pageStepLines, pageStepStatus, pageStepSymbolOf, stoppedTaskOf } from './chat-page-steps.js'
import { shownTaskOf } from './chat-tool-cards.js'
import { untrusted } from './tool-output.js'

const input = {
    steps: [
        { action: 'fill', name: 'Name', value: 'Sam' },
        { action: 'fill', name: 'Password', secret: 'SITE_PASSWORD' },
        { action: 'uncheck', name: 'Tell the team' },
        { action: 'click', name: 'Create' },
    ],
}

describe('pageStepLines', () => {
    it('shows what is asked while the call runs, a password without its variable', () => {
        const lines = pageStepLines('browser_fill', input, undefined)
        expect(lines).toEqual([
            { kind: 'fill', target: 'Name', value: 'Sam', status: 'pending' },
            { kind: 'secret', target: 'Password', status: 'pending' },
            { kind: 'check', target: 'Tell the team', checked: false, status: 'pending' },
            { kind: 'click', target: 'Create', status: 'pending' },
        ])
        expect(lines.map(pageStepStatus)).toEqual(['running', 'running', 'running', 'running'])
    })

    it('shows what each field holds up to where it stopped, live or read back', () => {
        const answer = untrusted('web', JSON.stringify({ status: 'stopped', reason: 'No field named "Password".', steps: [{ kind: 'fill', target: 'Name', value: 'Sam O.', status: 'done' }, { kind: 'secret', target: 'Password', status: 'failed', problem: 'missing' }] }))
        for (const output of [answer, { type: 'text', value: answer }]) {
            const lines = pageStepLines('browser_fill', input, output)
            expect(lines.map(line => [line.target, pageStepStatus(line)])).toEqual([['Name', 'done'], ['Password', 'error']])
            expect(lines[0]).toHaveProperty('value', 'Sam O.')
        }
    })

    it('leaves one plain step for a refusal, an answer it cannot read and any other tool', () => {
        expect(pageStepLines('browser_fill', input, untrusted('web', '{"status":"refused","steps":[],"reason":"busy"}'))).toEqual([])
        expect(pageStepLines('browser_fill', input, 'the engine restarted')).toEqual([])
        expect(pageStepLines('browser_fill', { steps: [{ action: 'fill' }, null] }, undefined)).toEqual([])
        expect(pageStepLines('browser_fill', undefined, undefined)).toEqual([])
        expect(pageStepLines('shell_exec', input, undefined)).toEqual([])
    })
})

it('says what a field holds, or why it could not be set', () => {
    const t = (key: string, values?: Record<string, string>) => (values ? `${key}:${values.kind}` : key)
    expect(pageStepDetail({ kind: 'fill', target: 'Name', value: 'Sam', status: 'done' }, t)).toBe('Sam')
    expect(pageStepDetail({ kind: 'secret', target: 'Password', status: 'done' }, t)).toBe('pageSteps.hidden')
    expect(pageStepDetail({ kind: 'check', target: 'Tell', checked: true, status: 'done' }, t)).toBe('pageSteps.checked')
    expect(pageStepDetail({ kind: 'click', target: 'Create', status: 'done' }, t)).toBeUndefined()
    expect(pageStepDetail({ kind: 'click', target: 'Create', status: 'failed', problem: 'missing' }, t)).toBe('pageSteps.missing:click')
    expect(pageStepDetail({ kind: 'fill', target: 'Name', status: 'failed' }, t)).toBe('pageSteps.blocked:fill')
    expect(pageStepSymbolOf({ kind: 'click', target: 'Create', status: 'done' })).toBe('pointer')
})

describe('stoppedTaskOf', () => {
    const ran = { slug: 'new-event', values: [] }
    const answer = (result: object) => untrusted('web', JSON.stringify(result))
    const renamed = { status: 'stopped', steps: [{ kind: 'fill', target: 'Title', status: 'failed', problem: 'missing' }], nothingSent: true }

    it('names the task and what stopped it, at a field or from outside the page', () => {
        expect(stoppedTaskOf('task_run', ran, answer(renamed))).toEqual({ slug: 'new-event', result: renamed })
        expect(stoppedTaskOf('task_run', ran, answer({ status: 'refused', steps: [], cause: 'busy' }))?.result.cause).toBe('busy')
    })

    it('says nothing of a run that went through, that nothing names, that still runs, nor of another tool', () => {
        expect(stoppedTaskOf('task_run', ran, answer({ status: 'done', steps: [] }))).toBeNull()
        expect(stoppedTaskOf('task_run', ran, answer({ status: 'refused', steps: [], reason: 'No task of that name.' }))).toBeNull()
        expect(stoppedTaskOf('task_run', ran, undefined)).toBeNull()
        expect(stoppedTaskOf('browser_fill', ran, answer(renamed))).toBeNull()
    })
})

it('reads the task a demonstration left in the conversation', () => {
    const part = { type: 'dynamic-tool', toolName: 'task_shown', toolCallId: 'shown-1', state: 'output-available', input: { slug: 'new-event' }, output: 'ok' }
    expect(shownTaskOf(part)).toEqual({ slug: 'new-event' })
    expect(shownTaskOf({ ...part, input: {} })).toBeNull()
    expect(shownTaskOf({ ...part, toolName: 'task_run' })).toBeNull()
})
