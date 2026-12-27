import { carCall, carCoworkerList, carProblem, carVoiceStates, carWaitingOnPhone, type CarCoworker } from './car-screens'

const t = (key: string, values?: Record<string, string | number>) => (values ? `${key} ${Object.values(values).join(' ')}` : key)

const chief: CarCoworker = { id: 'foreman', name: 'Chief of Staff' }
const team: CarCoworker[] = [chief, ...['Scout', 'Closer', 'Writer', 'Ledger', 'Pixel', 'Atlas', 'Echo'].map(name => ({ id: name.toLowerCase(), name }))]

describe('the car screens', () => {
    it('lists 6 coworkers at most, the recent ones first under their own header', () => {
        const list = carCoworkerList(team, ['writer', 'echo', 'scout', 'atlas'], t)
        expect(list).toEqual({
            kind: 'list',
            title: 'car.coworkers',
            sections: [
                { header: 'car.recent', items: [team[3], team[7], team[1]] },
                { header: 'car.others', items: [chief, team[2], team[4]] },
            ],
        })
    })

    it('lists the coworkers in their order, under no header, before any call from the car', () => {
        const list = carCoworkerList(team, [], t)
        expect(list.kind === 'list' && list.sections).toEqual([{ header: null, items: team.slice(0, 6) }])
    })

    it('opens the list from the call the app opens on only', () => {
        const root = carCall(chief, 'ringing', false, t, true)
        expect(root.kind === 'voice' && root.leading.map(button => button.id)).toEqual(['coworkers'])
        const scout = carCall(team[1]!, 'speaking', false, t)
        expect(scout.kind === 'voice' && scout.leading).toEqual([])
        expect(scout.kind === 'voice' && scout.trailing.map(button => button.id)).toEqual(['mute', 'end'])
    })

    it('says the microphone is cut while the coworker listens, and offers it back', () => {
        const muted = carCall(chief, 'listening', true, t, true)
        expect(muted.kind === 'voice' && muted.state).toEqual({ id: 'muted', title: 'call.muted', repeats: false })
        expect(muted.kind === 'voice' && muted.trailing.map(button => button.id)).toEqual(['unmute', 'end'])
        const thinking = carCall(chief, 'thinking', true, t, true)
        expect(thinking.kind === 'voice' && thinking.state.id).toBe('thinking')
    })

    it('gives CarPlay the 5 states of a call, ringing first', () => {
        expect(carVoiceStates(t).map(state => state.id)).toEqual(['ringing', 'listening', 'muted', 'thinking', 'speaking'])
    })

    it('says in one sentence what stops a call, and where to give an approval', () => {
        expect(carProblem('signedOut', t)).toEqual({ kind: 'alert', title: 'car.signedOut', action: 'car.ok' })
        expect(carProblem('recognition', t)).toEqual({ kind: 'alert', title: 'call.recognitionFailed', action: 'car.ok' })
        expect(carWaitingOnPhone(team[1]!, t)).toEqual({ kind: 'alert', title: 'car.waitingOnPhone Scout', action: 'car.ok' })
    })
})
