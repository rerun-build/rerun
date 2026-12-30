// @vitest-environment happy-dom
import type { VaultEntryView } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
const actions = vi.hoisted(() => ({ editVaultMcpAction: vi.fn() }))
vi.mock('@/app/api/_actions/vault.actions', () => actions)
vi.mock('@/components/computers/ComputerSelect', () => ({ ComputerSelect: () => null }))
vi.mock('@/components/connections/AiProvidersPanel', () => ({ Group: ({ children }: { children: unknown }) => children }))

const { VaultMcpServerGroup } = await import('./VaultMcpServerGroup')

const ENTRY = {
    id: 'docs',
    kind: 'mcp',
    name: 'Company docs',
    mcpServers: [{ name: 'company-docs', url: 'https://docs.acme.test/mcp', args: [], env: {}, headers: { Authorization: '${VAULT_COMPANY_DOCS_AUTHORIZATION}' } }],
} as unknown as VaultEntryView

MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root

const input = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!
const button = (text: string) => [...container.querySelectorAll('button')].find(candidate => candidate.textContent?.trim() === text)!

async function type(field: HTMLInputElement, value: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
        field.dispatchEvent(new Event('input', { bubbles: true }))
    })
}

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root.render(createElement(VaultMcpServerGroup, { entry: ENTRY, editReason: undefined, onChanged: async () => {} })))
    await act(async () => button('Edit').click())
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

describe('editing the server of an entry', () => {
    const value = () => input('vault-mcp-header-value-0')

    it('says a stored value is unchanged on the same host, and asks for it again at another', async () => {
        await type(input('vault-mcp-target'), 'https://docs.acme.test/v2/mcp')
        expect(value().placeholder).toBe('Unchanged')
        expect(button('Save').disabled).toBe(false)

        await type(input('vault-mcp-target'), 'https://docs2.acme.test/mcp')
        expect(value().placeholder).not.toBe('Unchanged')
        expect(button('Save').disabled).toBe(true)

        await type(value(), 'Bearer new')
        expect(button('Save').disabled).toBe(false)
    })

    it('says it is unchanged again once the address is back on its host', async () => {
        await type(input('vault-mcp-target'), 'https://docs2.acme.test/mcp')
        expect(button('Save').disabled).toBe(true)
        await type(input('vault-mcp-target'), 'https://docs.acme.test/mcp')
        expect(value().placeholder).toBe('Unchanged')
        expect(button('Save').disabled).toBe(false)
    })
})
