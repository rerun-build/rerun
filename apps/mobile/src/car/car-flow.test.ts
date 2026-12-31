import { carFlowAfter, carFlowOn, type CarEvent } from './car-flow'

const through = (...events: CarEvent[]) => events.reduce(carFlowAfter, carFlowOn(null))

describe('the car flow', () => {
    it('opens on the coworkers, with no one on the phone', () => {
        expect(carFlowOn(null)).toEqual({ coworkerId: null, calling: false })
    })

    it('goes from a coworker to a call, and back to the conversations of that coworker once hung up', () => {
        expect(through({ type: 'open', coworkerId: 'scout' })).toEqual({ coworkerId: 'scout', calling: false })
        expect(through({ type: 'open', coworkerId: 'scout' }, { type: 'call' })).toEqual({ coworkerId: 'scout', calling: true })
        expect(through({ type: 'open', coworkerId: 'scout' }, { type: 'call' }, { type: 'end' })).toEqual({ coworkerId: 'scout', calling: false })
    })

    it('follows the back button of the car', () => {
        const calling = through({ type: 'open', coworkerId: 'scout' }, { type: 'call' })
        const back = carFlowAfter(calling, { type: 'popped', depth: 2 })
        expect(back).toEqual({ coworkerId: 'scout', calling: false })
        expect(carFlowAfter(back, { type: 'popped', depth: 1 })).toEqual(carFlowOn(null))
    })

    it('carries on with the call the phone was on', () => {
        expect(carFlowOn('scout')).toEqual({ coworkerId: 'scout', calling: true })
    })
})
