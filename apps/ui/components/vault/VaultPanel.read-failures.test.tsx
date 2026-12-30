// @vitest-environment happy-dom
import { act, createElement as h, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { READ_LIMIT_MS } from '@/lib/reads/time-limit'
import { answerHub, BLOCKED } from '@/test/hub-fetch'

// A Vault that could not be read said so in one line, with nothing to press but closing it (RER-1951).

vi.unmock('@/lib/boot/read-boot-part')
vi.mock('@/app/api/_actions/vault.actions', () => ({}))
vi.mock('@/components/dialogs/DialogHeaderBar', () => ({ DialogHeaderBar: () => null }))
vi.mock('@/components/ui/panel-steps', () => ({ PanelSteps: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/hooks/useCatalogServices', () => ({ useCatalogServices: () => ({ resolved: new Map() }) }))
vi.mock('./VaultAddApp', () => ({}))
vi.mock('./VaultDriveAccess', () => ({}))
vi.mock('./VaultEntryDetail', () => ({}))
vi.mock('./VaultNameAccount', () => ({}))
vi.mock('./VaultPaidAccountDetail', () => ({}))
vi.mock('./VaultAppsAside', () => ({ VaultAppsAside: () => null }))
vi.mock('./VaultAppsPage', () => ({
    VaultDiscover: ({ catalog }: { catalog: { name: string }[] | null }) => h('p', null, catalog ? catalog.map(app => app.name).join() : 'loading'),
    VaultCategoryApps: () => null,
    VaultSearchApps: () => null,
}))

const { useVault } = await import('./useVault')
const { VaultPanel } = await import('./VaultPanel')

function Vault() {
    const { listing, paid, catalog, error, reload, loadCatalog } = useVault(true)
    return h(VaultPanel, { listing, paid, error, onChanged: reload, lastCatalog: catalog, loadCatalog })
}

const ANSWERS: Record<string, unknown> = {
    vaultListing: { entries: [], coworkers: [], canAdd: true, isAdmin: true, canRename: true },
    vaultPaidAccounts: [],
    vaultCatalog: [{ slug: 'gmail', name: 'Gmail', icon: null, category: 'communication', summary: '', multiInstance: false, thirdParty: false, authMethods: [], featuredRank: null }],
}
const healthy = (part: string) => ({ ok: true, result: ANSWERS[part] })

let root: Root
let host: HTMLDivElement
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const retry = () => [...host.querySelectorAll('button')].find(button => button.textContent === 'Try again')

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
})

afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe.each([['vaultListing'], ['vaultCatalog'], ['every read']])('the Vault without %s', read => {
    it.each([
        ['failed', 100, () => { throw new Error('504') }],
        ['refused without a code', 100, () => ({ ok: false, error: 'The engine did not answer' })],
        ['was never answered', READ_LIMIT_MS + 100, () => BLOCKED],
    ])('says a read that %s, then shows its apps on Try again', async (_, ms, wrong) => {
        answerHub(part => (read === 'every read' || part === read ? wrong() : healthy(part)))
        await act(async () => root.render(h(Vault)))
        await wait(ms)
        expect(retry()).toBeDefined()
        expect(host.querySelector('.animate-pulse')).toBeNull()

        answerHub(healthy)
        await act(async () => retry()!.click())
        await wait(100)
        expect(host.textContent).toBe('Gmail')
    })
})
