// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { OrganizationSetup } from '@/ee/lib/organizations/setup'
import { stubClipboard } from '@/ee/test/clipboard'
import { button, buttons, click, container, render } from '@/ee/test/console-dom'

import { AiSetupCard } from './AiSetup'
import { GettingStartedView, type GettingStartedViewProps } from './GettingStartedView'

const createKey = vi.hoisted(() => vi.fn())
vi.mock('@/ee/actions/organization.actions', () => ({ createOrganizationApiKeyAction: createKey }))
vi.mock('../ConsoleProvider', () => ({ useConsole: () => ({ brand: { name: 'Nordlys', appUrl: 'https://app.nordlys.test' }, reload: async () => {} }), useWriteBlock: () => null }))
vi.mock('next/navigation', () => ({ usePathname: () => '/organization/getting-started', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))

const { AiSetupBanner } = await import('./AiSetup')

const NEW: OrganizationSetup = { brand: false, domain: 'none', client: { state: 'none' }, expert: { listing: 'incomplete', started: false, coverUrl: '' } }

const show = (setup: Partial<OrganizationSetup> = {}, props: Partial<GettingStartedViewProps> = {}) =>
    render(<GettingStartedView organization={{ name: 'Nordlys', iconUrl: null }} setup={{ ...NEW, ...setup }} startsTrial trialEndsAt={null} onOpen={() => {}} {...props} />)

const step = (number: number) => container.querySelectorAll('ol > li')[number - 1]!
const link = (number: number) => step(number).querySelector('a')
const violet = () => [...container.querySelectorAll('.gt-button')].map(each => each.textContent)

describe('Getting started', () => {
    it('leads with the first step nobody did, the only violet button', async () => {
        await show()
        expect(container.textContent).toContain('0 of 4 done')
        expect(violet()).toEqual(['Add your brand'])
        expect(link(1)!.getAttribute('href')).toBe('/organization/brand')
    })

    it('goes on to the next one, a skipped domain counted as done', async () => {
        await show({ brand: true, domain: 'skipped' })
        expect(container.textContent).toContain('2 of 4 done')
        expect(step(2).textContent).toContain('Skipped')
        expect(violet()).toEqual(['Create test client'])
    })

    it('puts the client waiting for its card first', async () => {
        await show({ client: { state: 'waiting', name: 'Acme' } })
        expect(step(3).textContent).toContain('Waiting for your card')
        expect(violet()).toEqual(['Add card'])
        expect(link(3)!.getAttribute('href')).toBe('/organization/workspaces/new')
    })

    it('speaks of no card once the plan runs', async () => {
        await show({ client: { state: 'waiting', name: 'Acme' } }, { startsTrial: false })
        expect(step(3).textContent).toContain('isn\'t created yet')
        expect(step(3).textContent).not.toContain('card')
    })

    it('has no domain step where organizations have no address of their own', async () => {
        await show({ domain: null })
        expect(container.querySelectorAll('ol > li')).toHaveLength(3)
        expect(container.textContent).toContain('0 of 3 done')
    })

    it('says everything is done, and drops what stood under the steps', async () => {
        await show({ brand: true, domain: 'live', client: { state: 'live', name: 'Acme', workspaceId: 7 }, expert: { listing: 'live', started: true, coverUrl: '' } }, { children: 'Under the steps' })
        expect(container.textContent).toContain('You\'re all set')
        expect(container.textContent).not.toContain('Under the steps')
        expect(violet()).toEqual([])
        expect(link(3)!.getAttribute('href')).toBe('/organization/workspaces/7')
    })
})

describe('the prompt for an AI app', () => {
    beforeEach(() => createKey.mockReset().mockResolvedValue({ ok: true, key: 'rko_fresh' }))

    it('makes its key on the first copy only', async () => {
        const copied = stubClipboard()
        await render(<AiSetupBanner show stepsDone={0} />)
        await click(button('Copy the prompt'))
        await click(button('Copy the prompt'))
        expect(createKey).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ access: 'write' }), 'agent_setup')
        expect(copied).toHaveLength(2)
        expect(copied[1]).toContain('rko_fresh')
    })

    it('says why the key was refused, in the place of its line', async () => {
        stubClipboard()
        createKey.mockResolvedValue({ ok: false, code: 'tooManyOrganizationKeys', params: { max: 20 }, error: 'Too many keys' })
        await render(<AiSetupBanner show stepsDone={0} />)
        await click(button('Copy the prompt'))
        expect(container.querySelector('[role="alert"]')!.textContent).toContain('20')
    })

    it('leaves the screen once closed', async () => {
        await render(<AiSetupBanner show stepsDone={0} />)
        await click(button('Close'))
        await vi.waitFor(() => expect(buttons()).toEqual([]))
    })

    it('copies nothing for a teammate who may not make a key', async () => {
        const onCopy = vi.fn(async () => {})
        await render(<AiSetupCard onCopy={onCopy} copying={false} error={null} block="ownerOnly" />)
        await click(button('Copy the prompt'))
        expect(onCopy).not.toHaveBeenCalled()
    })
})
