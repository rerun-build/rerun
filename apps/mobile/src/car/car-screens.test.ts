import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import { carCall, carConversations, carHome, carProblem, carStillWorking, carVoiceStates, carWaitingOnPhone, NEW_CONVERSATION, type CarCoworker, type CarScreen } from './car-screens'

const t = (key: string, values?: Record<string, string | number>) => (values ? `${key} ${Object.values(values).join(' ')}` : key)

const chief: CarCoworker = { id: FOREMAN_AGENT_ID, name: 'Chief of Staff' }
const team: CarCoworker[] = [chief, ...['Scout', 'Closer', 'Writer', 'Ledger', 'Pixel', 'Atlas', 'Echo'].map(name => ({ id: name.toLowerCase(), name }))]
const scout = team[1]!

const rowsOf = (screen: CarScreen) => (screen.kind === 'list' ? screen.sections.map(section => section.items.map(each => each.id)) : null)

describe('the car screens', () => {
    it('opens on the coworkers, the Chief of Staff first, then the last called', () => {
        const home = carHome(team, ['writer', 'echo', FOREMAN_AGENT_ID], t)
        expect(home).toMatchObject({ kind: 'list', title: 'car.coworkers' })
        expect(rowsOf(home)).toEqual([[FOREMAN_AGENT_ID, 'writer', 'echo', 'scout', 'closer', 'ledger', 'pixel', 'atlas']])
        expect(home.kind === 'list' && home.sections[0]!.items.every(each => each.opens)).toBe(true)
    })

    it('puts the last called first in a workspace without a Chief of Staff', () => {
        expect(rowsOf(carHome(team.slice(1, 4), ['writer'], t))).toEqual([['writer', 'scout', 'closer']])
    })

    it('lists 12 rows at most', () => {
        const many = Array.from({ length: 20 }, (_, index) => ({ id: `c${index}`, name: `C${index}` }))
        expect(rowsOf(carHome(many, [], t))![0]).toHaveLength(12)
        const past = many.map(({ id }) => ({ id, coworkerId: 'scout', title: id, ago: '2h' }))
        expect(rowsOf(carConversations(scout, past, t))!.flat()).toHaveLength(12)
    })

    it('offers a new conversation above those of the coworker alone', () => {
        const conversations = [
            { id: 'leads', coworkerId: 'scout', title: 'Leads in Lyon', ago: '2h' },
            { id: 'books', coworkerId: 'ledger', title: 'Books', ago: '3h' },
        ]
        expect(carConversations(scout, conversations, t)).toEqual({
            kind: 'list',
            title: 'Scout',
            sections: [
                { header: null, items: [{ id: NEW_CONVERSATION, name: 'panel.new', symbol: 'plus' }] },
                { header: 'car.recent', items: [{ id: 'leads', name: 'Leads in Lyon', detail: '2h' }] },
            ],
        })
        expect(rowsOf(carConversations(team[2]!, conversations, t))).toEqual([[NEW_CONVERSATION]])
    })

    it('says the microphone is cut while the coworker listens, and offers it back', () => {
        const muted = carCall(chief, 'listening', true, t)
        expect(muted.kind === 'voice' && muted.state).toEqual({ id: 'muted', title: 'call.muted', repeats: false })
        expect(muted.kind === 'voice' && muted.trailing.map(button => button.id)).toEqual(['unmute', 'end'])
        const thinking = carCall(chief, 'thinking', true, t)
        expect(thinking.kind === 'voice' && thinking.state.id).toBe('thinking')
    })

    it('gives CarPlay the 5 states of a call, ringing first', () => {
        expect(carVoiceStates(t).map(state => state.id)).toEqual(['ringing', 'listening', 'muted', 'thinking', 'speaking'])
    })

    it('says in one sentence what stops a call, and where to give an approval', () => {
        expect(carProblem('signedOut', t)).toEqual({ kind: 'alert', title: 'car.signedOut', action: 'car.ok' })
        expect(carProblem('recognition', t)).toEqual({ kind: 'alert', title: 'call.recognitionFailed', action: 'car.ok' })
        expect(carWaitingOnPhone(scout, t)).toEqual({ kind: 'alert', title: 'car.waitingOnPhone Scout', action: 'car.ok' })
        expect(carStillWorking(scout, t)).toEqual({ kind: 'alert', title: 'car.stillWorking Scout', action: 'car.ok' })
    })
})
