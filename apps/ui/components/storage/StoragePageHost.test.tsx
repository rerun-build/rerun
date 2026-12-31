// @vitest-environment happy-dom
import type { MachineStorageView } from '@rerun/contracts'
import messages from '@rerun/i18n/messages/en/storage.json'
import { NextIntlClientProvider } from 'next-intl'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const chief = vi.hoisted(() => ({ exists: true, asked: [] as string[], settingsOpen: true, seesFolders: true }))
const GB = 1024 ** 3

vi.mock('@/app/api/_actions/storage.actions', () => ({ readMachineStorageAction: async () => (chief.seesFolders ? VIEW : WITHOUT_FOLDERS), freeMachineStorageAction: vi.fn() }))
vi.mock('@/components/foreman/useHasChiefOfStaff', () => ({ useHasChiefOfStaff: () => chief.exists }))
vi.mock('@/components/machine/MachineUpdate', () => ({ OutdatedMachineAction: () => null }))
vi.mock('@/stores/foreman.store', () => ({ useForemanStore: (select: (state: object) => unknown) => select({ name: 'Ada', askForeman: (text: string) => chief.asked.push(text) }) }))
vi.mock('@/stores/settings.store', () => ({ useSettingsStore: (select: (state: object) => unknown) => select({ setOpen: (open: boolean) => (chief.settingsOpen = open) }) }))
vi.mock('@/stores/billing.store', () => ({ useBillingStore: (select: (state: object) => unknown) => select({ openBilling: () => {} }) }))

const VIEW: MachineStorageView = {
    state: 'ready',
    measuring: false,
    canFree: true,
    addStorage: null,
    storage: {
        diskBytes: 20 * GB,
        usedBytes: 12 * GB,
        measuredAt: '2026-12-30T12:00:00.000Z',
        places: [
            { id: 'home', kind: 'home', bytes: 7 * GB, grewBytes: 0, largest: [{ path: '~/.local/torch/', bytes: 2 * GB, modifiedAt: '2026-12-30T09:00:00.000Z', folder: true, action: null, ref: null }], clearable: false },
            { id: 'system', kind: 'system', bytes: 5 * GB, grewBytes: 0, largest: [], clearable: false, rerunBytes: GB },
        ],
    },
}

const WITHOUT_FOLDERS: MachineStorageView = { ...VIEW, storage: { ...VIEW.storage!, places: VIEW.storage!.places.map(place => ({ ...place, largest: [] })) } }

const { StoragePageHost } = await import('./StoragePageHost')

let container: HTMLDivElement
let root: Root

const buttonNamed = (text: string) => [...container.querySelectorAll('button')].find(button => button.textContent?.includes(text))

async function openHome() {
    await act(async () =>
        root.render(
            <NextIntlClientProvider locale="en" messages={{ storage: messages }}>
                <StoragePageHost />
            </NextIntlClientProvider>
        )
    )
    await act(async () => buttonNamed('Programs and other files')!.click())
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    Object.assign(chief, { exists: true, asked: [], settingsOpen: true, seesFolders: true })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

describe('what the coworkers left on the machine (RER-2018)', () => {
    it('opens on its folders and hands the question to the Chief of Staff by its name', async () => {
        await openHome()
        expect(container.textContent).toContain('Operating system 4.0 GB · Rerun 1.0 GB')
        expect(container.textContent).toContain('torch')
        await act(async () => buttonNamed('Ask Ada')!.click())
        expect(chief).toMatchObject({ settingsOpen: false, asked: [messages.home.prompt] })
    })

    it('offers nobody to ask in a workspace without a Chief of Staff', async () => {
        chief.exists = false
        await openHome()
        expect(container.textContent).toContain('torch')
        expect(buttonNamed('Ask')).toBeUndefined()
    })

    it('stays shut for a member the hub keeps the folders from', async () => {
        chief.seesFolders = false
        await openHome()
        expect(buttonNamed('Programs and other files')!.disabled).toBe(true)
        expect(buttonNamed('Ask')).toBeUndefined()
    })
})
