// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
vi.mock('@rerun/ui', () => ({ BorderBeam: () => null }))
const toast = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))
const allowOnComputerAction = vi.hoisted(() => vi.fn())
vi.mock('@/app/api/_actions/remote-computers.actions', () => ({ allowOnComputerAction }))

const { ComputerAccessBlock } = await import('./ComputerAccessBlock')

MotionGlobalConfig.skipAnimations = true

const launch = { server: 'proton-diag', executable: '/opt/homebrew/bin/python3', args: ['diagnose.py', '--token', '${API_TOKEN}'], env: [{ name: 'BRIDGE_PASSWORD', fromVault: true }] }
const input = { computer: '#studio-pc', reason: 'Diagnose the bridge', mcp: 'proton-diag', v: 3 }

let container: HTMLDivElement
let root: Root
let onReply: ReturnType<typeof vi.fn<(text: string) => void>>

beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    onReply = vi.fn<(text: string) => void>()
    allowOnComputerAction.mockReset()
    toast.error.mockReset()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

function render(mcpLaunch: unknown) {
    act(() => root.render(createElement(ComputerAccessBlock, { input, output: { status: 'delivered', card: { computerId: 'c1', always: null, mcpLaunch } }, onReply })))
}

const button = (label: string) => [...container.querySelectorAll('button')].find(element => element.textContent?.trim() === label)

async function click(label: string) {
    await act(async () => button(label)?.click())
}

// RER-1388: the card that starts one MCP server on a linked computer.
describe('the card that asks to start an MCP server', () => {
    it('keeps the launch before the yes, and lets the person try again when that fails', async () => {
        allowOnComputerAction.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: true })
        render(launch)
        expect(container.textContent).toContain('/opt/homebrew/bin/python3')
        expect(container.querySelector('span.rounded')?.textContent).toBe('${API_TOKEN}')
        await click('Allow this launch')
        expect(toast.error).toHaveBeenCalledWith('Not saved on the computer. Try again.')
        expect(onReply).not.toHaveBeenCalled()
        await click('Allow this launch')
        expect(allowOnComputerAction).toHaveBeenLastCalledWith('c1', { kind: 'mcp', ...launch })
        expect(onReply).toHaveBeenCalledTimes(1)
        expect(onReply.mock.calls[0][0]).toMatch(/^Computer access: \*\*APPROVED\*\* — #studio-pc/)
    })

    it('only says no when its launch cannot be read, never the card of the commands', async () => {
        render({ server: 'proton-diag' })
        expect(container.textContent).toContain('proton-diag')
        expect(button('Allow this launch')).toBeUndefined()
        expect(button('Allow once')).toBeUndefined()
        await click('Deny')
        expect(allowOnComputerAction).not.toHaveBeenCalled()
        expect(onReply.mock.calls[0][0]).toMatch(/^Computer access: \*\*DECLINED\*\* — #studio-pc/)
    })
})
