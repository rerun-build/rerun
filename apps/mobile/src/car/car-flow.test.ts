import { carCallee, carFlowAfter, carFlowOn, type CarEvent } from './car-flow'

const through = (...events: CarEvent[]) => events.reduce(carFlowAfter, carFlowOn('foreman'))

describe('the car flow', () => {
    it('opens on a call with the Chief of Staff', () => {
        expect(carCallee(carFlowOn('foreman'))).toBe('foreman')
    })

    it('hangs up when the list opens, and calls the coworker picked', () => {
        const listed = through({ type: 'coworkers' })
        expect(listed).toMatchObject({ listOpen: true, pushed: null })
        expect(carCallee(listed)).toBeNull()

        const scout = through({ type: 'coworkers' }, { type: 'pick', id: 'scout' })
        expect(scout).toMatchObject({ listOpen: true, pushed: 'scout' })
        expect(carCallee(scout)).toBe('scout')
    })

    it('comes back to the Chief of Staff picked from the list, without stacking a second call of it', () => {
        expect(through({ type: 'coworkers' }, { type: 'pick', id: 'scout' }, { type: 'pick', id: 'foreman' })).toEqual(carFlowOn('foreman'))
    })

    it('leaves the list after a hang up, with no one on the phone', () => {
        const ended = through({ type: 'end' })
        expect(ended).toMatchObject({ listOpen: true, pushed: null })
        expect(carCallee(ended)).toBeNull()
    })

    it('hangs up a coworker when the car goes back to the list, and rings the Chief of Staff again on the first screen', () => {
        const back = through({ type: 'coworkers' }, { type: 'pick', id: 'scout' }, { type: 'popped', depth: 2 })
        expect(carCallee(back)).toBeNull()
        expect(back.listOpen).toBe(true)

        expect(carFlowAfter(back, { type: 'popped', depth: 1 })).toEqual(carFlowOn('foreman'))
    })
})
