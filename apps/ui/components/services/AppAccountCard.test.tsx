// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MessageSquareIcon, UserPlus } from '@/lib/icons'

import { AppAccountCard } from './AppAccountCard'

type CardProps = ComponentProps<typeof AppAccountCard<'message' | 'invitation'>>

MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

async function render(props: Partial<CardProps> = {}) {
    const card: CardProps = {
        name: 'Nora Lindqvist',
        checked: true,
        wake: {
            title: 'Wakes up on',
            label: 'Nora Lindqvist wakes up on',
            events: [
                { key: 'message', icon: MessageSquareIcon, title: 'New message', description: 'Right away', on: true },
                { key: 'invitation', icon: UserPlus, title: 'Invitation received', on: false },
            ],
        },
        onToggle: () => {},
        onEvent: () => {},
        ...props,
    }
    await act(async () => root.render(createElement(AppAccountCard<'message' | 'invitation'>, card)))
}

const events = () => container.querySelector('[role="group"]')
const switches = (from: ParentNode = container) => [...from.querySelectorAll<HTMLButtonElement>('[role="switch"]')]

describe('AppAccountCard', () => {
    it('keeps the events of an account in the group named after it', async () => {
        await render()

        expect(events()?.getAttribute('aria-label')).toBe('Nora Lindqvist wakes up on')
        expect(switches(events()!).map(control => control.getAttribute('aria-checked'))).toEqual(['true', 'false'])
        expect(events()?.textContent).toContain('Right away')
    })

    it('shows no event while the account is off', async () => {
        await render({ checked: false })

        expect(events()).toBeNull()
        expect(switches()).toHaveLength(1)
    })

    it('shows no empty group for an account nothing can wake the coworker from', async () => {
        await render({ wake: { title: 'Wakes up on', label: 'Wakes up on', events: [] } })

        expect(events()).toBeNull()
    })

    it('tells the account and each of its events apart', async () => {
        const onToggle = vi.fn()
        const onEvent = vi.fn()
        await render({ onToggle, onEvent })
        const [account, , invitation] = switches()

        await act(async () => invitation.click())
        expect(onEvent).toHaveBeenCalledExactlyOnceWith('invitation', true)
        expect(onToggle).not.toHaveBeenCalled()

        await act(async () => account.click())
        expect(onToggle).toHaveBeenCalledExactlyOnceWith(false)
    })

    it('locks the account without locking its events, and the other way round', async () => {
        await render({ lockedReason: 'Last account' })
        expect(switches().map(control => control.disabled)).toEqual([true, false, false])

        await render({ wake: { title: 'Wakes up on', label: 'Wakes up on', lockedReason: 'Not allowed', events: [{ key: 'message', icon: MessageSquareIcon, title: 'New message', on: true }] } })
        expect(switches().map(control => control.disabled)).toEqual([false, true])
    })

    it('says what is wrong with the account, with a way to fix it', async () => {
        await render({ description: 'Signed out', children: createElement('button', { type: 'button' }, 'Reconnect') })

        expect(container.textContent).toContain('Signed out')
        expect([...container.querySelectorAll('button')].map(button => button.textContent)).toContain('Reconnect')
    })
})
