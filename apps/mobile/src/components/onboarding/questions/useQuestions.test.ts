import { act, renderHook } from '@testing-library/react-native'

import { ApiError } from '@/api/client'

import { useQuestions } from './useQuestions'

jest.mock('@/lib/system-back', () => ({ useSystemBack: () => {} }))

async function setUp(over: Partial<Parameters<typeof useQuestions>[0]> = {}) {
    const options = {
        knownFirstName: 'Ada',
        askNotifications: true,
        resume: null,
        decideIndustry: jest.fn(async () => 'ecommerce' as const),
        saveIntake: jest.fn(async () => {}),
        allowNotifications: jest.fn(async () => {}),
        invite: jest.fn(async () => {}),
        saveApps: jest.fn(async () => {}),
        onProgress: jest.fn(),
        onStep: jest.fn(),
        onDone: jest.fn(),
        ...over,
    }
    return { options, hook: await renderHook(() => useQuestions(options)) }
}

describe('the questions of the phone', () => {
    it('asks the first name only when nobody gave it, and notifications only while the phone may ask', async () => {
        expect((await setUp()).hook.result.current.steps).toEqual(['sector', 'notifications', 'team', 'apps'])
        expect((await setUp({ knownFirstName: null, askNotifications: false })).hook.result.current.steps).toEqual(['name', 'sector', 'team', 'apps'])
    })

    it('saves a line of work picked from the list under its industry, then moves on', async () => {
        const { options, hook } = await setUp()
        await act(async () => hook.result.current.setSector({ sector: 'ecommerce', query: '', own: null }))
        await act(async () => hook.result.current.next())
        expect(options.saveIntake).toHaveBeenCalledWith(expect.objectContaining({ sector: 'ecommerce', industry: 'ecommerce', companyUrl: null, firstName: 'Ada' }))
        expect(options.decideIndustry).not.toHaveBeenCalled()
        expect(hook.result.current.step).toBe('notifications')
    })

    it('reads a site typed in the search as the company, its industry guessed', async () => {
        const { options, hook } = await setUp()
        await act(async () => hook.result.current.setSector({ sector: null, query: 'maison-lune.fr', own: 'maison-lune.fr' }))
        await act(async () => hook.result.current.next())
        expect(options.saveIntake).toHaveBeenCalledWith(expect.objectContaining({ companyUrl: 'maison-lune.fr', decidedIndustry: 'ecommerce', industryLabel: null, sector: null }))
    })

    it('stays on the question when the save fails', async () => {
        const { hook } = await setUp({ saveIntake: jest.fn(async () => Promise.reject(new Error('offline'))) })
        await act(async () => hook.result.current.setSector({ sector: 'saas', query: '', own: null }))
        await act(async () => hook.result.current.next())
        expect(hook.result.current.step).toBe('sector')
        expect(hook.result.current.saveFailed).toBe(true)
    })

    it('invites each address once, and says why one was refused', async () => {
        const invite = jest.fn(async (email: string) => {
            if (email === 'ada@atelier.fr') throw new ApiError(409, 'already', { code: 'alreadyMember' }, 'alreadyMember')
        })
        const { hook } = await setUp({ resume: { step: 'team', sector: null, invites: [], apps: [] }, invite })
        await act(async () => hook.result.current.setTypedEmail('Emma@maison-lune.fr '))
        await act(async () => hook.result.current.invite())
        expect(hook.result.current.invites).toEqual(['emma@maison-lune.fr'])
        await act(async () => hook.result.current.setTypedEmail('ada@atelier.fr'))
        await act(async () => hook.result.current.invite())
        expect(hook.result.current.refusal).toEqual({ email: 'ada@atelier.fr', reason: 'alreadyIn' })
    })

    it('saves the apps picked and ends; with none it ends without a save', async () => {
        const { options, hook } = await setUp({ resume: { step: 'apps', sector: 'ecommerce', invites: [], apps: [] } })
        await act(async () => hook.result.current.toggleApp('shopify'))
        await act(async () => hook.result.current.toggleApp('gmail'))
        await act(async () => hook.result.current.toggleApp('shopify'))
        await act(async () => hook.result.current.next())
        expect(options.saveApps).toHaveBeenCalledWith(['gmail'])
        expect(options.onDone).toHaveBeenCalled()

        const empty = await setUp({ resume: { step: 'apps', sector: 'ecommerce', invites: [], apps: [] } })
        await act(async () => empty.hook.result.current.next())
        expect(empty.options.saveApps).not.toHaveBeenCalled()
        expect(empty.options.onDone).toHaveBeenCalled()
    })
})
