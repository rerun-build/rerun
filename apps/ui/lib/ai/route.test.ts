import { beforeEach, describe, expect, it, vi } from 'vitest'

import { decide } from '@/lib/ai/decisions'

import { routeMessage } from './route'

vi.mock('@/lib/ai/decisions', () => ({ decide: vi.fn() }))

const ROUTES = [
    { name: 'Summaries', criterion: 'The first message asks to summarize an email, a document, a web page or a thread.' },
    { name: 'Code', criterion: 'The first message asks to write, review or debug code or a script.' },
]

describe('routeMessage', () => {
    beforeEach(() => vi.clearAllMocks())

    it('asks one choice with the routes as r0, r1 and an `other` way out, and names the route picked', async () => {
        vi.mocked(decide).mockResolvedValue({ route: { choice: 'r1', confidence: 0.92 } })
        expect(await routeMessage({ message: 'Fix the failing test', routes: ROUTES })).toEqual({ status: 'routed', route: 'Code', confidence: 0.92 })
        const [, state, questions] = vi.mocked(decide).mock.calls[0]
        expect(state).toEqual({ message: 'Fix the failing test' })
        expect(Object.keys(questions.route.criteria)).toEqual(['r0', 'r1', 'other'])
        expect(questions.route.criteria.r0).toBe(ROUTES[0].criterion)
    })

    it('reads the probability of the choice when the model gives one', async () => {
        vi.mocked(decide).mockResolvedValue({ route: { choice: 'r0', confidence: 0.99, probabilities: { r0: 0.81, r1: 0.1, other: 0.09 } } })
        expect(await routeMessage({ message: 'Summarize this thread', routes: ROUTES })).toEqual({ status: 'routed', route: 'Summaries', confidence: 0.81 })
    })

    it('falls back when the model hesitates or says none fits', async () => {
        vi.mocked(decide).mockResolvedValue({ route: { choice: 'r0', confidence: 0.31 } })
        expect(await routeMessage({ message: 'hm', routes: ROUTES })).toEqual({ status: 'low-confidence', route: null, confidence: 0.31 })
        vi.mocked(decide).mockResolvedValue({ route: { choice: 'other', confidence: 0.9 } })
        expect(await routeMessage({ message: 'Hello!', routes: ROUTES })).toEqual({ status: 'low-confidence', route: null, confidence: 0.9 })
    })

    it('answers unavailable without a key, an answer, or one it knows', async () => {
        vi.mocked(decide).mockResolvedValue(null)
        expect((await routeMessage({ message: 'Fix it', routes: ROUTES })).status).toBe('unavailable')
        vi.mocked(decide).mockResolvedValue({ route: { choice: 'r9', confidence: 0.9 } })
        expect((await routeMessage({ message: 'Fix it', routes: ROUTES })).status).toBe('unavailable')
    })
})
