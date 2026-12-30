// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HITL_CANCELLED, serializeComputerLinked } from '@/lib/chat-hitl'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
vi.mock('@rerun/ui', () => ({ BorderBeam: () => null }))

const desktop = vi.hoisted(() => ({
    shell: null as object | null,
    machine: null as unknown,
    link: vi.fn<(name: string) => Promise<{ handle: string } | null>>(),
}))
vi.mock('@/components/computers/link-this-computer', () => ({
    remoteComputerShell: () => desktop.shell,
    useThisComputer: () => desktop.machine,
    useLinkThisComputer: () => desktop.link,
}))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: { id: 'ws-1' } }) }))

const { ComputerLinkBlock, LINK_ONLINE_WAIT_MS } = await import('./ComputerLinkBlock')

const MACHINE = { machine: { os: 'mac', arch: 'arm64', hostname: 'leas-mbp', suggestedName: 'Léa’s MacBook Pro' }, links: [] as { workspaceId: string; status: string; handle: string }[] }

let container: HTMLDivElement
let root: Root
let onReply: ReturnType<typeof vi.fn<(text: string) => void>>

beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    onReply = vi.fn<(text: string) => void>()
    desktop.shell = null
    desktop.machine = null
    desktop.link.mockReset()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

function render() {
    act(() => root.render(createElement(ComputerLinkBlock, { input: { reason: 'I need your computer to read the project folder.' }, coworkerName: 'Julia', onReply })))
}

const button = (label: string) => [...container.querySelectorAll('button, a')].find(element => element.textContent?.trim() === label) as HTMLElement | undefined

async function click(label: string) {
    await act(async () => button(label)?.click())
}

function onDesktop(links: (typeof MACHINE)['links'] = []) {
    desktop.shell = {}
    desktop.machine = { ...MACHINE, links }
}

describe('the card that asks to link a computer', () => {
    it('sends the person to the desktop app on the web, and skips with Not now', async () => {
        render()
        expect(container.textContent).toContain('Julia needs your computer')
        expect(container.textContent).toContain('I need your computer to read the project folder.')
        expect(button('Get the desktop app')?.getAttribute('target')).toBe('_blank')
        await click('Not now')
        await click('Not now')
        expect(onReply).toHaveBeenCalledTimes(1)
        expect(onReply).toHaveBeenCalledWith(HITL_CANCELLED.computerLink)
    })

    it('links the computer the desktop app runs on under the name shown, then resumes the coworker once it is online', async () => {
        onDesktop()
        desktop.link.mockResolvedValue({ handle: 'leas-macbook-pro' })
        render()
        expect(container.querySelector('input')?.value).toBe('Léa’s MacBook Pro')
        expect(container.textContent).toContain('Everyone in this workspace can use it through their coworkers')
        await click('Link this computer')
        await click('Link this computer')
        expect(desktop.link).toHaveBeenCalledTimes(1)
        expect(desktop.link).toHaveBeenCalledWith('Léa’s MacBook Pro')
        // Still connecting to the engine: a coworker resumed now would find it offline.
        expect(onReply).not.toHaveBeenCalled()
        onDesktop([{ workspaceId: 'ws-1', status: 'connecting', handle: 'leas-macbook-pro' }])
        render()
        expect(onReply).not.toHaveBeenCalled()
        onDesktop([{ workspaceId: 'ws-1', status: 'online', handle: 'leas-macbook-pro' }])
        render()
        expect(onReply).toHaveBeenCalledTimes(1)
        expect(onReply).toHaveBeenCalledWith(serializeComputerLinked({ handle: 'leas-macbook-pro' }))
    })

    it('resumes the coworker anyway when the link never comes online', async () => {
        vi.useFakeTimers()
        try {
            onDesktop()
            desktop.link.mockResolvedValue({ handle: 'leas-macbook-pro' })
            render()
            await click('Link this computer')
            expect(onReply).not.toHaveBeenCalled()
            act(() => vi.advanceTimersByTime(LINK_ONLINE_WAIT_MS))
            expect(onReply).toHaveBeenCalledWith(serializeComputerLinked({ handle: 'leas-macbook-pro' }))
        } finally {
            vi.useRealTimers()
        }
    })

    it('stays on the form when the link fails, without answering', async () => {
        onDesktop()
        desktop.link.mockResolvedValue(null)
        render()
        await click('Link this computer')
        expect(onReply).not.toHaveBeenCalled()
        expect(button('Link this computer')?.hasAttribute('disabled')).toBe(false)
    })

    it('answers with the link this computer already has to the workspace, without a second one', async () => {
        onDesktop([{ workspaceId: 'ws-1', status: 'online', handle: 'studio-pc' }])
        render()
        await click('Link this computer')
        expect(desktop.link).not.toHaveBeenCalled()
        expect(onReply).toHaveBeenCalledWith(serializeComputerLinked({ handle: 'studio-pc' }))
    })

    it('links the computer again when its link to the workspace was revoked, or is to another one', async () => {
        onDesktop([
            { workspaceId: 'ws-1', status: 'revoked', handle: 'studio-pc' },
            { workspaceId: 'ws-2', status: 'online', handle: 'other-pc' },
        ])
        desktop.link.mockResolvedValue({ handle: 'leas-macbook-pro' })
        render()
        await click('Link this computer')
        expect(desktop.link).toHaveBeenCalledTimes(1)
        expect(onReply).not.toHaveBeenCalled()
    })
})
