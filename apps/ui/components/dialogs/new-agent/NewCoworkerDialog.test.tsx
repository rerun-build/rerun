// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { NewCoworker, NewCoworkerAddress, NewCoworkerBox } from './NewCoworkerDialog'

// A new coworker on one page, its look, its name and its Box, and nothing created before Create: what
// reaches `onCreate` is what the person saw.

const BOXES: NewCoworkerBox[] = [
    { id: 'sales', name: 'Sales' },
    { id: 'support', name: 'Support' },
]

let root: Root | null = null

// happy-dom never ends an animation: drawn without motion, what leaves is gone at once.
vi.mock('motion/react', async importOriginal => (await import('@/test/motion-mock')).motionMock({ original: await importOriginal<object>() }))

afterEach(async () => {
    await act(async () => root?.unmount())
    root = null
    document.body.innerHTML = ''
})

async function settle() {
    for (let i = 0; i < 5; i++) await act(async () => new Promise(resolve => setTimeout(resolve, 0)))
}

async function mount(props: { boxes?: NewCoworkerBox[]; boxId?: string | null; withLook?: boolean; modelSlot?: string; address?: NewCoworkerAddress; addressPending?: boolean } = {}) {
    const { NewCoworkerDialog } = await import('./NewCoworkerDialog')
    const { TooltipProvider } = await import('@/components/ui/tooltip')
    const created: NewCoworker[] = []
    const container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
        root!.render(
            createElement(
                TooltipProvider,
                null,
                createElement(NewCoworkerDialog, {
                open: true,
                onOpenChange: () => {},
                boxes: props.boxes ?? BOXES,
                boxId: props.boxId,
                withLook: props.withLook,
                modelSlot: props.modelSlot ? createElement('span', { 'data-testid': 'model' }, props.modelSlot) : undefined,
                address: props.address,
                addressPending: props.addressPending,
                onCreate: coworker => void created.push(coworker),
                onBrowseTemplates: () => {},
            })
            )
        )
    })
    await settle()
    return created
}

const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim().startsWith(label) || item.getAttribute('aria-label') === label)

async function click(label: string) {
    const target = button(label)
    expect(target, label).toBeDefined()
    await act(async () => target!.click())
    await settle()
}

async function typeName(name: string) {
    const input = document.querySelector<HTMLInputElement>('input[placeholder="Ada"]')!
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        setter.call(input, name)
        input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
}

const addressInput = () => document.querySelector<HTMLInputElement>('input[aria-label="Address"]')

async function typeAddress(text: string) {
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        setter.call(addressInput()!, text)
        addressInput()!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
}

// The check waits for the typing to pause.
async function checked() {
    await act(async () => new Promise(resolve => setTimeout(resolve, 400)))
    await settle()
}

async function pickBox(name: string) {
    const pill = [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(item => item.textContent?.includes(name))
    expect(pill, name).toBeDefined()
    await act(async () => pill!.click())
    await settle()
}

describe('NewCoworkerDialog', { timeout: 20_000 }, () => {
    it('asks everything on one page and creates only on Create', async () => {
        const created = await mount()
        expect(button('Create')!.disabled).toBe(true)
        await typeName('  Ada  ')
        expect(button('Create Ada')!.disabled).toBe(true)
        await pickBox('Support')
        expect(created).toEqual([])
        await click('Create Ada')
        expect(created).toHaveLength(1)
        expect(created[0]).toMatchObject({ name: 'Ada', spaceId: 'support' })
        expect(created[0].look).toMatchObject({ eyes: expect.any(String), mouth: expect.any(String), color: expect.any(String) })
    })

    it('wears the colour picked in the short row', async () => {
        const created = await mount({ boxId: 'sales' })
        await click('Orange')
        await typeName('Ada')
        await click('Create Ada')
        expect(created[0].look.color).toBe('#ff6a13')
    })

    it('draws another look with the die', async () => {
        const created = await mount({ boxId: 'sales' })
        await click('Another look at random')
        await typeName('Ada')
        await click('Create Ada')
        expect(created[0].look.material).toEqual(expect.any(String))
    })

    it('starts on the Box it was opened from', async () => {
        const created = await mount({ boxId: 'sales' })
        await typeName('Ada')
        await click('Create Ada')
        expect(created[0].spaceId).toBe('sales')
    })

    it('hides the pills of a single Box and picks it', async () => {
        const created = await mount({ boxes: [BOXES[0]] })
        expect(document.querySelector('[role="radiogroup"][aria-label="Box"]')).toBeNull()
        await typeName('Ada')
        await click('Create Ada')
        expect(created[0].spaceId).toBe('sales')
    })

    it('does not ask the look of a white label coworker', async () => {
        await mount({ boxes: [BOXES[0]], withLook: false })
        expect(button('Another look at random')).toBeUndefined()
        expect(button('Face and sticker')).toBeUndefined()
    })

    it('does not ask a Box when there is none to offer', async () => {
        const created = await mount({ boxes: [] })
        await typeName('Ada')
        await click('Create Ada')
        expect(created[0].spaceId).toBeNull()
    })

    it('shows the model on its own row', async () => {
        await mount({ modelSlot: 'Rerun' })
        expect(document.querySelector('[data-testid="model"]')).not.toBeNull()
        expect(document.body.textContent).toContain('Model')
    })

    describe('the address', () => {
        const taken = new Set(['ada'])
        const address = (): NewCoworkerAddress => ({ domain: 'rerun.email', check: vi.fn(async (localPart: string) => (taken.has(localPart) ? { available: false, suggestions: ['ada-2', 'ada.sales'] } : { available: true, suggestions: [] })) })

        it('is not asked when the install sends no mail', async () => {
            await mount({ boxId: 'sales' })
            await typeName('Ada')
            expect(addressInput()).toBeNull()
        })

        it('follows the name, is checked, and is sent with the coworker once free', async () => {
            const asked = address()
            const created = await mount({ boxId: 'sales', address: asked })
            expect(addressInput()).toBeNull()
            await typeName('Bob Smith')
            expect(addressInput()!.value).toBe('bob-smith')
            expect(document.body.textContent).toContain('@rerun.email')
            expect(button('Create Bob Smith')!.disabled).toBe(true)
            await checked()
            expect(asked.check).toHaveBeenLastCalledWith('bob-smith', 'Sales')
            expect(button('Create Bob Smith')!.disabled).toBe(false)
            await click('Create Bob Smith')
            expect(created[0]).toMatchObject({ name: 'Bob Smith', emailLocalPart: 'bob-smith' })
        })

        it('waits on a taken address and takes a suggestion', async () => {
            const created = await mount({ boxId: 'sales', address: address() })
            await typeName('Ada')
            await checked()
            expect(addressInput()!.getAttribute('aria-invalid')).toBe('true')
            expect(button('Create Ada')!.disabled).toBe(true)
            await click('Use ada-2@rerun.email')
            await checked()
            await click('Create Ada')
            expect(created[0].emailLocalPart).toBe('ada-2')
        })

        it('waits for the domain before Create', async () => {
            await mount({ boxId: 'sales', addressPending: true })
            await typeName('Ada')
            expect(button('Create Ada')!.disabled).toBe(true)
        })

        it('shows nothing turning once the field is emptied, and waits for an address', async () => {
            await mount({ boxId: 'sales', address: address() })
            await typeName('Bob')
            await checked()
            await typeAddress('')
            await checked()
            expect(document.querySelector('.animate-spin')).toBeNull()
            expect(addressInput()!.getAttribute('aria-invalid')).toBe('false')
            expect(button('Create Bob')!.disabled).toBe(true)
        })

        it('says a check that did not answer failed rather than taken, and asks again', async () => {
            let answers = 0
            const flaky: NewCoworkerAddress = { domain: 'rerun.email', check: vi.fn(async () => (answers++ === 0 ? null : { available: true, suggestions: [] })) }
            await mount({ boxId: 'sales', address: flaky })
            await typeName('Bob')
            await checked()
            expect(addressInput()!.getAttribute('aria-invalid')).toBe('false')
            expect(button('Create Bob')!.disabled).toBe(true)
            // Two acts: React renders the retry only once the act it was scheduled in ends, and the check
            // waits for the typing delay after that render.
            await act(async () => new Promise(resolve => setTimeout(resolve, 3200)))
            await checked()
            expect(flaky.check).toHaveBeenCalledTimes(2)
            expect(button('Create Bob')!.disabled).toBe(false)
        })

        it('keeps what was typed when the name changes', async () => {
            const created = await mount({ boxId: 'sales', address: address() })
            await typeName('Ada')
            await typeAddress('Ada Lovelace!')
            expect(addressInput()!.value).toBe('ada-lovelace-')
            await typeName('Ada L')
            await checked()
            await click('Create Ada L')
            expect(created[0].emailLocalPart).toBe('ada-lovelace')
        })
    })
})
