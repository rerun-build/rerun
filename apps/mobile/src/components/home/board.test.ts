import { byRecency, FOREMAN_AGENT_ID, sectionsByBox, withPinned, type AgentConversationsOverview, type BoardAgent } from '@rerun/contracts'

import { detailOf, foremanOnBoard, homeBoxSections, minutesSince, moodStatus, moveIn, sectionOf, recentCoworkers, coworkerStateOf, suggestedGroup, toHomeCoworkers, waitsForYou } from '@/components/home/board'

const agent = (patch: Partial<BoardAgent>): BoardAgent => ({ id: 'a1', name: 'Scout', handle: 'scout', description: 'Finds leads', templateId: null, status: 'idle', workspaceId: 7, spaceId: 's1', disabledAt: null, disabledReason: null, ...patch })
const latest = (patch: Partial<NonNullable<AgentConversationsOverview[number]['latest']>> = {}) => ({ id: 'c1', agentId: 'a1', engineSessionId: 'e1', title: 'Q4 prospects', status: 'idle' as const, source: 'dashboard' as const, updatedAt: '2026-10-21T10:00:00Z', originAgentName: null, ...patch })

const one = (patch: Partial<BoardAgent>, overview: AgentConversationsOverview = []) => toHomeCoworkers([agent(patch)], overview)[0]

describe('home board', () => {
    it('joins each coworker to its latest conversation and its pending count', () => {
        const coworker = one({}, [{ agentId: 'a1', latest: latest(), pending: 2, generalSessionId: 'g1' }])
        expect(coworker).toMatchObject({ id: 'a1', latest: { title: 'Q4 prospects' }, pending: 2, paused: false, generalSessionId: 'g1' })
        expect(one({}, [{ agentId: 'a1', latest: latest(), pending: 0 }]).generalSessionId).toBeNull()
        expect(one({}).latest).toBeNull()
    })

    it('puts a coworker waiting for its human or in error under Needs you, a running one under Working', () => {
        expect(sectionOf(one({ status: 'waiting_human' }))).toBe('needs')
        expect(sectionOf(one({ status: 'error' }))).toBe('needs')
        expect(sectionOf(one({ status: 'working' }))).toBe('working')
        expect(sectionOf(one({ status: 'idle' }))).toBe('coworkers')
    })

    it('says where a coworker stands once, in its chip, and keeps the line for what it is about', () => {
        const waiting = one({ status: 'waiting_human' }, [{ agentId: 'a1', latest: latest(), pending: 1 }])
        expect(coworkerStateOf(waiting)).toBe('waiting')
        expect(detailOf(waiting)).toBe('Q4 prospects')
        expect(coworkerStateOf(one({}), 2)).toBe('done')
        expect(coworkerStateOf(one({}, [{ agentId: 'a1', latest: latest(), pending: 3 }]))).toBe('rest')
        expect(coworkerStateOf(one({ status: 'error', disabledAt: '2026-10-20T00:00:00Z' }))).toBe('paused')
    })

    it('keeps a paused coworker with the others, asleep, whatever its last status', () => {
        const paused = one({ status: 'error', disabledAt: '2026-10-20T00:00:00Z' })
        expect(sectionOf(paused)).toBe('coworkers')
        expect(moodStatus(paused)).toBe('offline')
        expect(detailOf(paused)).toBe('Paused')
    })

    it('says what the coworker waits on, works on, or left off at, never its state', () => {
        expect(detailOf(one({ status: 'waiting_human' }, [{ agentId: 'a1', latest: latest(), pending: 1 }]))).toBe('Q4 prospects')
        expect(detailOf(one({ status: 'working' }))).toBe('Finds leads')
        expect(detailOf(one({ status: 'idle' }, [{ agentId: 'a1', latest: latest(), pending: 0 }]))).toBe('Q4 prospects')
        expect(detailOf(one({ status: 'idle', description: null }))).toBe('')
    })

    it('shows the last thing said at rest, as the web list does, "You:" when the reader wrote it', () => {
        const said = (lastMessage: { text: string; mine: boolean } | null, status: BoardAgent['status'] = 'idle') => detailOf(one({ status }, [{ agentId: 'a1', latest: latest({ lastMessage }), pending: 0 }]))
        expect(said({ text: 'Send the recap', mine: true })).toBe('You: Send the recap')
        expect(said({ text: 'Done, the recap is out.', mine: false })).toBe('Done, the recap is out.')
        expect(said(null)).toBe('Q4 prospects')
        expect(said({ text: 'Send the recap', mine: true }, 'working')).toBe('Q4 prospects')
    })

    it('orders the most recently active first, those never talked to last', () => {
        const fresh = one({ id: 'a1' }, [{ agentId: 'a1', latest: latest({ updatedAt: '2026-10-21T12:00:00Z' }), pending: 0 }])
        const old = { ...one({ id: 'a2' }), latest: latest({ updatedAt: '2026-10-01T12:00:00Z' }) }
        const silent = one({ id: 'a3' })
        expect([silent, old, fresh].sort(byRecency).map(coworker => coworker.id)).toEqual(['a1', 'a2', 'a3'])
    })

    it('counts whole minutes since the last activity', () => {
        expect(minutesSince('2026-10-21T10:00:00Z', Date.parse('2026-10-21T10:05:30Z'))).toBe(5)
        expect(minutesSince(null)).toBeNull()
    })
})

describe('home sections', () => {
    const coworkers = toHomeCoworkers(
        [agent({ id: 'scout', status: 'waiting_human', spaceId: 'sales' }), agent({ id: 'pulse', status: 'idle', spaceId: 'sales' }), agent({ id: 'ledger', status: 'error', spaceId: 'support' })],
        [{ agentId: 'pulse', latest: latest({ updatedAt: '2026-10-21T12:00:00Z' }), pending: 0 }]
    )
    const box = (id: string, name: string | null) => ({ id, name, createdAt: null, managed: true })

    it('lists every coworker in one list, the most recently active first', () => {
        expect(recentCoworkers(coworkers).map(coworker => coworker.id)).toEqual(['pulse', 'scout', 'ledger'])
    })

    it('groups by Box in the order the Boxes were made, names an unnamed one like the web, and leaves out an empty one', () => {
        const sections = sectionsByBox(coworkers, [box('support', null), box('empty', 'Empty'), box('sales', 'Sales')], 'Untitled Box')
        expect(sections.map(section => [section.label, section.members.map(member => member.id)])).toEqual([
            ['Untitled Box', ['ledger']],
            ['Sales', ['pulse', 'scout']],
        ])
    })

    it('keeps an empty Box when asked, so a Box just made shows before its first coworker', () => {
        const sections = sectionsByBox(coworkers, [box('sales', 'Sales'), box('empty', 'Empty')], 'Untitled Box', { keepEmpty: true })
        expect(sections.map(section => [section.box.id, section.members.length])).toEqual([
            ['sales', 2],
            ['empty', 0],
        ])
    })

    it('counts the coworkers of a Box waiting for you, pinned ones too, a paused one never', () => {
        const team = toHomeCoworkers([agent({ id: 'w1', spaceId: 'sales', status: 'waiting_human' }), agent({ id: 'w2', spaceId: 'sales', status: 'waiting_human', disabledAt: '2026-10-20T00:00:00Z' }), agent({ id: 'e1', spaceId: 'sales', status: 'error' })], [])
        const [sales] = homeBoxSections(team, team.filter(coworker => coworker.id !== 'w1'), [box('sales', 'Sales')], 'Untitled Box')
        expect(sales.waiting).toBe(1)
    })

    it('lists the coworkers of a Box waiting for you first, the others in their order', () => {
        const team = toHomeCoworkers([agent({ id: 'a', spaceId: 'sales' }), agent({ id: 'b', spaceId: 'sales', status: 'waiting_human' }), agent({ id: 'c', spaceId: 'sales' }), agent({ id: 'd', spaceId: 'sales', status: 'waiting_human', disabledAt: '2026-10-20T00:00:00Z' })], [])
        const [sales] = homeBoxSections(team, team, [box('sales', 'Sales')], 'Untitled Box')
        expect(sales.members.map(member => member.id)).toEqual(['b', 'a', 'c', 'd'])
    })

    it('counts the pinned coworkers of a Box, and leaves out a Box whose coworkers are all pinned', () => {
        const unpinned = coworkers.filter(coworker => coworker.id !== 'pulse' && coworker.id !== 'ledger')
        const sections = homeBoxSections(coworkers, unpinned, [box('sales', 'Sales'), box('support', 'Support'), box('empty', 'Empty')], 'Untitled Box')
        expect(sections.map(section => [section.box.id, section.members.map(member => member.id), section.held])).toEqual([
            ['sales', ['scout'], 2],
            ['empty', [], 0],
        ])
    })
})

describe('withPinned', () => {
    const team = toHomeCoworkers([agent({ id: 'a', name: 'A' }), agent({ id: 'b', name: 'B' }), agent({ id: 'c', name: 'C' })], [])

    it('puts the pinned coworkers first, in the order they were arranged', () => {
        const { pinned, others } = withPinned(team, ['c', 'a'])
        expect(pinned.map(coworker => coworker.id)).toEqual(['c', 'a'])
        expect(others.map(coworker => coworker.id)).toEqual(['b'])
    })

    it('skips a pin of a coworker deleted since', () => {
        expect(withPinned(team, ['gone', 'b']).pinned.map(coworker => coworker.id)).toEqual(['b'])
    })

    it('places the pinned Foreman among the pins and never in the list', () => {
        const foreman = foremanOnBoard(false)
        const { pinned, others } = withPinned(team, ['b', FOREMAN_AGENT_ID], foreman)
        expect(pinned.map(coworker => coworker.id)).toEqual(['b', FOREMAN_AGENT_ID])
        expect(others.map(coworker => coworker.id)).toEqual(['a', 'c'])
        expect(withPinned(team, [], foreman).others.map(coworker => coworker.id)).toEqual(['a', 'b', 'c'])
    })
})

describe('moveIn', () => {
    it('moves an item down and up the list', () => {
        expect(moveIn(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
        expect(moveIn(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c'])
    })
})

describe('foremanOnBoard', () => {
    it('carries the name the workspace gave the Chief of Staff, and its default name until then', () => {
        expect(foremanOnBoard(false, 'Max').name).toBe('Max')
        expect(foremanOnBoard(true).name).toBe('Chief of Staff')
    })
})


describe('suggestedGroup', () => {
    it('lists by Box once the caller reaches two Boxes or more, an empty one included', () => {
        expect(suggestedGroup([{ id: 's1' }, { id: 's2' }])).toBe('box')
    })

    it('keeps one list for a single Box or none', () => {
        expect(suggestedGroup([{ id: 's1' }])).toBe('recent')
        expect(suggestedGroup([])).toBe('recent')
    })
})

describe('waitsForYou', () => {
    it('is a coworker waiting for its human, unless it is paused', () => {
        expect(waitsForYou({ status: 'waiting_human', paused: false })).toBe(true)
        expect(waitsForYou({ status: 'waiting_human', paused: true })).toBe(false)
        expect(waitsForYou({ status: 'idle', paused: false })).toBe(false)
    })
})
