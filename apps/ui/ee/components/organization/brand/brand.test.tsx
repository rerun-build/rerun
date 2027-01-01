// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import type { BrandPictures } from '@/ee/services/organization-settings.service'
import { BRAND, button, click, ok, render, submit, type } from '@/ee/test/console-dom'
import { inConsole } from '@/ee/test/console-screens'

import { WriteGuardProvider } from '../frame/WriteGuard'
import type { BrandFields } from '../types'
import { BrandView } from './BrandView'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

const FIELDS: BrandFields = { name: 'Nordlys', color: '#1668e3', supportEmail: '', docsUrl: '', termsUrl: '', privacyUrl: '', billingUrl: '' }
const NO_PICTURES: BrandPictures = { wordmarkLight: null, wordmarkDark: null, signInPanel: 'none', signInImageUrl: null }
const SAVED_LOGO: BrandPictures = { ...NO_PICTURES, wordmarkLight: 'https://cdn.test/light.webp' }

const view = (props: Partial<Parameters<typeof BrandView>[0]> = {}) => (
    <>
        <a href="#elsewhere">Elsewhere</a>
        <BrandView fields={FIELDS} brand={BRAND} iconUrl={null} coworkerImages={[]} chiefOfStaffImageUrl={null} pictures={NO_PICTURES} block={null} onSave={vi.fn(ok)} {...props} />
    </>
)

const bar = async () => {
    await act(() => new Promise(resolve => setTimeout(resolve, 50)))
    return document.body.textContent?.includes('Unsaved changes')
}
const valueOf = (selector: string) => document.querySelector<HTMLInputElement>(selector)!.value

function swatch(name: string) {
    const found = [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(candidate => candidate.getAttribute('aria-label') === name)
    if (!found) throw new Error(`no colour "${name}"`)
    return found
}

describe('the save bar', () => {
    it('shows only once something changed', async () => {
        await render(view())
        expect(await bar()).toBe(false)
        await type('#brand-name', 'Nordlys 2')
        expect(await bar()).toBe(true)
        await type('#brand-name', 'Nordlys')
        expect(await bar()).toBe(false)
    })

    it('takes a space after the name, or the same color written another way, for no change', async () => {
        await render(view())
        await type('#brand-name', 'Nordlys ')
        expect(await bar()).toBe(false)
        await type('#brand-color', '#1668E3')
        expect(await bar()).toBe(false)
    })

    it('discards back to what is saved', async () => {
        await render(view())
        await type('#brand-name', 'Other')
        await click(button('Discard'))
        expect(await bar()).toBe(false)
        expect(valueOf('#brand-name')).toBe('Nordlys')
    })

    it('picks the full logo again on Discard, after going back to the icon', async () => {
        const full = () => document.querySelector('[role="radiogroup"][aria-label="Logo in the app"] [aria-checked="true"]')?.textContent
        await render(view({ pictures: SAVED_LOGO }))
        expect(full()).toBe('Full logo')
        await click(button('Icon and name'))
        expect(full()).toBe('Icon and name')
        expect(await bar()).toBe(true)
        await click(button('Discard'))
        expect(full()).toBe('Full logo')
        expect(await bar()).toBe(false)
    })
})

describe('saving a brand', () => {
    it('does not save an invalid field', async () => {
        const onSave = vi.fn(ok)
        await render(view({ onSave }))
        await type('#brand-color', '#12')
        expect(button('Save').disabled).toBe(true)
        await submit(document.querySelector('#organization-brand')!)
        expect(onSave).not.toHaveBeenCalled()
        expect(document.body.textContent).toContain('Use a hex color')
    })

    it('says what is wrong with each field', async () => {
        await render(view())
        await type('#brand-name', 'a|b')
        await type('#brand-support', 'help@')
        await type('#brand-docsUrl', 'help.com')
        for (const text of ['without { } < > # |', 'Enter a valid email address', 'starting with https://']) expect(document.body.textContent).toContain(text)
    })

    it('sends trimmed fields and a full hex, with what moved', async () => {
        const onSave = vi.fn(ok)
        await render(view({ onSave }))
        await type('#brand-name', '  Nordlys  ')
        await type('#brand-color', '#16E')
        await submit(document.querySelector('#organization-brand')!)
        expect(onSave).toHaveBeenCalledExactlyOnceWith({ ...FIELDS, color: '#1166ee' }, null, null, null, ['color'])
    })

    it('takes the payment page of the agency, over https only', async () => {
        const onSave = vi.fn(ok)
        await render(view({ onSave }))
        expect(document.body.textContent).toContain('Payment page')
        await type('#brand-billingUrl', 'http://billing.stripe.com/p/login/nordlys')
        expect(button('Save').disabled).toBe(true)
        await type('#brand-billingUrl', 'https://billing.stripe.com/p/login/nordlys')
        await submit(document.querySelector('#organization-brand')!)
        expect(onSave).toHaveBeenCalledExactlyOnceWith({ ...FIELDS, billingUrl: 'https://billing.stripe.com/p/login/nordlys' }, null, null, null, ['payment_url'])
    })

    it('keeps the changes when the server refuses them, with the reason', async () => {
        await render(view({ onSave: vi.fn(async () => ({ ok: false as const, error: 'This name is taken.' })) }))
        await type('#brand-name', 'Other')
        await submit(document.querySelector('#organization-brand')!)
        expect(document.body.textContent).toContain('This name is taken.')
        expect(valueOf('#brand-name')).toBe('Other')
    })
})

describe('the logo', () => {
    it('takes the saved one away on the next save', async () => {
        const onSave = vi.fn(ok)
        await render(view({ iconUrl: 'https://cdn.test/icon.png', onSave }))
        await click(button('Remove'))
        await submit(document.querySelector('#organization-brand')!)
        expect(onSave).toHaveBeenCalledExactlyOnceWith(FIELDS, 'removed', null, null, ['icon'])
    })

    it('comes back on Discard', async () => {
        await render(view({ iconUrl: 'https://cdn.test/icon.png' }))
        await click(button('Remove'))
        expect(document.body.textContent).toContain('Square PNG, JPEG, SVG or WebP')
        await click(button('Discard'))
        expect(await bar()).toBe(false)
        expect(button('Remove')).toBeTruthy()
    })
})

describe('the color', () => {
    it('is picked among the ones offered, or none', async () => {
        await render(view())
        await click(swatch('#DB2777'))
        expect(valueOf('#brand-color')).toBe('#DB2777')
        expect(swatch('#DB2777').getAttribute('aria-checked')).toBe('true')
        await click(swatch('No color'))
        expect(valueOf('#brand-color')).toBe('')
        expect(document.body.textContent).toContain('stays black and white')
    })

    it('says when it is kept off the signals', async () => {
        await render(view())
        expect(document.body.textContent).not.toContain('only the chat bubbles use it')
        await type('#brand-color', '#e11d2e')
        expect(document.body.textContent).toContain('This color already means an error')
    })
})

describe('leaving with a change not saved', () => {
    it('holds a link, and lets it through on Leave', async () => {
        await render(view())
        const followed = vi.fn((event: Event) => event.preventDefault())
        const link = document.querySelector('a')!
        link.addEventListener('click', followed)

        await click(link)
        expect(followed).toHaveBeenCalledTimes(1)

        await type('#brand-name', 'Other')
        await click(link)
        expect(followed).toHaveBeenCalledTimes(1)
        expect(document.body.textContent).toContain('Leave without saving?')

        await click(button('Stay'))
        expect(followed).toHaveBeenCalledTimes(1)

        await click(link)
        await click(button('Leave'))
        expect(followed).toHaveBeenCalledTimes(2)
    })
})

describe('a Member', () => {
    const onChange = vi.fn()
    const shown = () => inConsole(<WriteGuardProvider>{view({ block: 'ownerOnly', iconUrl: 'https://cdn.test/icon.png', passwordSignIn: { on: true, onChange } })}</WriteGuardProvider>, { role: 'admin' })

    it('reads the brand in fields that take no typing', async () => {
        await shown()
        expect(valueOf('#brand-name')).toBe('Nordlys')
        for (const id of ['name', 'color', 'support', 'docsUrl', 'termsUrl', 'privacyUrl', 'billingUrl']) expect(document.querySelector<HTMLInputElement>(`#brand-${id}`)!.readOnly, id).toBe(true)
    })

    it.each([
        ['a color', () => swatch('#DB2777')],
        ['the logo', () => button('Remove')],
        ['the full logo', () => button('Full logo')],
        ['the sign-in page', () => button('Your color')],
        ['the password sign-in', () => document.querySelector<HTMLElement>('[role="switch"]')!],
    ])('changes nothing, and is told who can: %s', async (_, control) => {
        await shown()
        await click(control())
        expect(await bar()).toBe(false)
        expect(onChange).not.toHaveBeenCalled()
        expect(document.body.textContent).toContain('Only an admin can do this')
    })
})
