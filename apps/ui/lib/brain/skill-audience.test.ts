import { describe, expect, it } from 'vitest'
import { keepHidden, mapAudienceCoworkers, membersOf, reasonOf, toggleBox, toggleCoworker, toggleEveryone } from './skill-audience'

const beck = { id: 'beck', spaceId: 'site' }
const fred = { id: 'fred', spaceId: 'site' }
const assistant = { id: 'assistant', spaceId: 'office' }
const team = [beck, fred, assistant]

describe('skill audience', () => {
    it('reaches the whole workspace, a Box, or the coworkers named', () => {
        expect(reasonOf(null, assistant)).toBe('everyone')
        expect(reasonOf({ boxes: ['site'], coworkers: ['assistant'] }, fred)).toBe('box')
        expect(reasonOf({ boxes: ['site'], coworkers: ['assistant'] }, assistant)).toBe('named')
        expect(reasonOf({ boxes: [], coworkers: [] }, beck)).toBeNull()
        expect(membersOf({ boxes: ['site'], coworkers: [] }, team)).toEqual([beck, fred])
    })

    it('folds the coworkers of a Box ticked into it, and gives them back when it is unticked', () => {
        const ticked = toggleBox({ boxes: [], coworkers: ['beck', 'assistant'] }, 'site', team)
        expect(ticked).toEqual({ boxes: ['site'], coworkers: ['assistant'] })
        expect(toggleBox(ticked, 'site', team)).toEqual({ boxes: [], coworkers: ['assistant'] })
        expect(toggleBox(null, 'office', team)).toEqual({ boxes: ['office'], coworkers: [] })
    })

    it('keeps the coworker a share starts from named when its Box is ticked then unticked', () => {
        const ticked = toggleBox({ boxes: [], coworkers: ['beck'] }, 'site', team, 'beck')
        expect(ticked).toEqual({ boxes: ['site'], coworkers: ['beck'] })
        expect(toggleBox(ticked, 'site', team, 'beck')).toEqual({ boxes: [], coworkers: ['beck'] })
    })

    it('ticks and unticks a coworker, and the whole workspace keeps the coworker a share starts from', () => {
        expect(toggleCoworker(null, 'fred')).toEqual({ boxes: [], coworkers: ['fred'] })
        expect(toggleCoworker({ boxes: [], coworkers: ['fred'] }, 'fred')).toEqual({ boxes: [], coworkers: [] })
        expect(toggleEveryone({ boxes: [], coworkers: ['beck'] })).toBeNull()
        expect(toggleEveryone(null, 'beck')).toEqual({ boxes: [], coworkers: ['beck'] })
    })

    it('keeps what the person cannot see, and drops a coworker the other side does not know', () => {
        const visible = { boxes: new Set(['site', 'office']), coworkers: new Set(['beck', 'fred', 'assistant']) }
        expect(keepHidden({ boxes: ['board'], coworkers: ['cfo', 'beck'] }, { boxes: ['office'], coworkers: [] }, visible)).toEqual({ boxes: ['office', 'board'], coworkers: ['cfo'] })
        expect(keepHidden({ boxes: ['board'], coworkers: [] }, null, visible)).toBeNull()
        expect(mapAudienceCoworkers({ boxes: ['site'], coworkers: ['e1', 'gone'] }, new Map([['e1', 'beck']]))).toEqual({ boxes: ['site'], coworkers: ['beck'] })
    })
})
