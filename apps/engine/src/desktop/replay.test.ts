import type { TaughtVersion } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import type { PageScreen } from './page-screen.js'
import { replayTask, stepsWith } from './replay.js'

const version: TaughtVersion = {
    steps: [
        { id: 's1', kind: 'open', target: 'calendar.example.com', url: 'https://calendar.example.com/new' },
        { id: 's2', kind: 'fill', target: 'Name', value: 'Alex' },
        { id: 's3', kind: 'fill', target: 'Name', value: 'Sam' },
        { id: 's4', kind: 'choose', target: 'Calendar', value: 'Team' },
        { id: 's5', kind: 'click', target: 'Create' },
    ],
    changing: ['s2', 's3'],
}

describe('the values of a task', () => {
    it('go to the field they are named after, a second one of the same name by its rank', () => {
        expect(stepsWith(version, { name: 'Noor', 'Name (2)': 'Lee' })).toEqual({ steps: [version.steps[0], { ...version.steps[1], value: 'Noor' }, { ...version.steps[2], value: 'Lee' }, ...version.steps.slice(3)] })
    })

    it('are all asked for, and none is taken for a field that does not change', () => {
        expect(stepsWith(version, { Name: 'Noor' })).toEqual({ problem: 'Give a value for "Name (2)".' })
        expect(stepsWith(version, { Name: 'Noor', 'Name (2)': 'Lee', Calendar: 'Personal' })).toEqual({ problem: 'This task has no value named "Calendar". It takes "Name", "Name (2)".' })
        expect(stepsWith({ ...version, changing: [] }, { Name: 'Noor' })).toEqual({ problem: 'This task has no value named "Name". It takes none.' })
    })
})

describe('a task run again', () => {
    const screen: PageScreen = {
        use: async () => {
            throw new Error('the screen was taken')
        },
        stopBefore: () => async () => null,
        release: () => {},
    }

    it('takes no screen without its values, nor for a site the coworker may not open', async () => {
        expect(await replayTask(screen, { version, values: {}, allowedSites: [] })).toMatchObject({ status: 'refused', steps: [], reason: expect.stringContaining('Give a value') })
        expect(await replayTask(screen, { version, values: { Name: 'a', 'Name (2)': 'b' }, allowedSites: ['elsewhere.test'] })).toMatchObject({ status: 'refused', cause: 'otherSite' })
    })
})
