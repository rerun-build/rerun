// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from '@/lib/data/source'
import type { TableView } from '@rerun/contracts'
import type { EngineDbTable } from '@/lib/engine/types'

// A table card in chat opens its coworker's database on that table. A read of the table list that
// failed used to come back as an empty list: the browser then showed "No tables yet" next to a
// "Table not found" toast, for a table that was there all along.

const mocks = vi.hoisted(() => ({ toastError: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: mocks.toastError, success: vi.fn() } }))

const { DataBrowser } = await import('./DataBrowser')

const table = (name: string): EngineDbTable => ({ name, columns: [{ name: 'id', type: 'INTEGER', pk: true, notnull: false }] })

function source(listTables: DataSource['listTables']): DataSource {
    return {
        scope: 'agent',
        storageKey: 'agent:test',
        listTables,
        readRows: async () => ({ columns: ['id'], rows: [], total: 0 }),
        deleteRows: async () => ({ success: true }),
        dropTable: async () => ({ success: true }),
        purgeTable: async () => ({ success: true }),
        exportUrl: () => '',
        listViews: async () => ({ success: true, views: [] }),
        saveView: async () => ({ success: false, error: 'unused' }),
        deleteView: async () => ({ success: true }),
        readGroups: async () => ({ success: true, groups: [] }),
        updateRow: async () => ({ success: false, error: 'unused' }),
        unreachableMessage: 'Could not reach the engine for this coworker.',
        emptyTitle: 'No tables yet',
        emptyDescription: 'Your coworker has its own private database.',
    }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    mocks.toastError.mockReset()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

async function settle() {
    await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20))
    })
}

async function mount(src: DataSource, initial: { table: string; view?: string } | null) {
    await act(async () => {
        root.render(createElement(DataBrowser, { source: src, initial, onInitialConsumed: () => {} }))
    })
    await settle()
}

function button(label: string): HTMLButtonElement | undefined {
    return [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === label)
}

describe('opening a coworker database from a table link', () => {
    it('says the database is unavailable when the list cannot be read, without a toast', async () => {
        await mount(
            source(async () => {
                throw new Error('Could not reach the engine for this coworker.')
            }),
            { table: 'prospects', view: 'Prospects 200' }
        )
        expect(container.textContent).toContain('Database unavailable')
        expect(container.textContent).toContain('Could not reach the engine for this coworker.')
        expect(container.textContent).not.toContain('No tables yet')
        expect(mocks.toastError).not.toHaveBeenCalled()
    })

    it('lands on the linked table once Try again reads the list', async () => {
        const listTables = vi
            .fn<DataSource['listTables']>()
            .mockRejectedValueOnce(new Error('Could not reach the engine for this coworker.'))
            .mockResolvedValue([table('prospects')])
        await mount(source(listTables), { table: 'prospects' })

        await act(async () => {
            button('Try again')?.click()
        })
        await settle()

        expect(listTables).toHaveBeenCalledTimes(2)
        expect(container.textContent).toContain('Prospects')
        expect(container.textContent).not.toContain('Database unavailable')
        expect(mocks.toastError).not.toHaveBeenCalled()
    })

    it('shows the empty state alone when the database has no table', async () => {
        await mount(
            source(async () => []),
            { table: 'prospects' }
        )
        expect(container.textContent).toContain('No tables yet')
        expect(mocks.toastError).not.toHaveBeenCalled()
    })

    it('opens another table and says why when the linked one is gone', async () => {
        await mount(
            source(async () => [table('leads')]),
            { table: 'prospects' }
        )
        expect(container.textContent).toContain('Leads')
        expect(mocks.toastError).toHaveBeenCalledTimes(1)
        expect(mocks.toastError).toHaveBeenCalledWith('Table not found', { description: 'prospects' })
    })
})

describe('opening a coworker database from its tab', () => {
    it('shows the empty state of a database with no table, without a toast', async () => {
        await mount(
            source(async () => []),
            null
        )
        expect(container.textContent).toContain('No tables yet')
        expect(mocks.toastError).not.toHaveBeenCalled()
    })
})

describe('the files of a row', () => {
    it('opens the sheet of a row from the table, with the files of that row', async () => {
        const list = vi.fn<NonNullable<DataSource['rowFiles']>['list']>().mockResolvedValue({
            success: true,
            files: [
                {
                    id: 'f1',
                    table: 'reels',
                    rowKey: '1',
                    label: 'Raw screen recording',
                    status: 'verified',
                    file: { path: 'row-files/reels/1/abc-take.mov', name: 'take.mov', size: 2048, mime: 'video/quicktime' },
                    requestedBy: null,
                    uploadedBy: { id: 'u1', name: 'Sarah' },
                    uploadedAt: '2026-12-01T10:00:00.000Z',
                    createdAt: '2026-12-01T10:00:00.000Z',
                    updatedAt: '2026-12-01T10:00:00.000Z',
                },
            ],
        })
        const src: DataSource = {
            ...source(async () => [{ name: 'reels', columns: [{ name: 'title', type: 'TEXT', pk: false, notnull: false }] }]),
            readRows: async () => ({ columns: ['title'], rows: [{ __rowid: 1, title: 'Morning routine' }], total: 1 }),
            rowFiles: {
                list,
                request: vi.fn(),
                attach: vi.fn(),
                setStatus: vi.fn(),
                remove: vi.fn(),
                uploadTarget: { kind: 'agent', agentId: 'a1' },
                rawUrl: path => `/raw/${path}`,
            },
        }
        await mount(src, { table: 'reels' })
        const open = container.querySelector<HTMLButtonElement>('button[aria-label="Open this row"]')
        expect(open).not.toBeNull()
        await act(async () => open!.click())
        await settle()
        expect(list).toHaveBeenCalledWith('reels', '1')
        expect(document.body.textContent).toContain('Raw screen recording')
        expect(document.body.textContent).toContain('1 of 1 verified · members only')
    })
})

describe('a database its viewer only reads', () => {
    const VIEW: TableView = { id: 'v1', table: 'leads', name: 'Pipeline', layout: 'table', position: 0 }
    const withRows = (over: Partial<DataSource> = {}): DataSource => ({
        ...source(async () => [{ name: 'leads', columns: [{ name: 'title', type: 'TEXT', pk: false, notnull: false }] }]),
        readRows: async () => ({ columns: ['title'], rows: [{ __rowid: 1, title: 'Morning routine' }], total: 1 }),
        listViews: async () => ({ success: true, views: [VIEW] }),
        ...over,
    })
    const editable = async () => {
        const cell = container.querySelector('tbody [title="Morning routine"]')
        expect(cell).not.toBeNull()
        await act(async () => cell!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
        return {
            cell: container.querySelector('tbody input') !== null,
            addView: !container.querySelector<HTMLButtonElement>('button[aria-label="Add view"]')?.disabled,
            viewOptions: container.querySelector('button[aria-label*="Pipeline"]') !== null,
        }
    }

    it('offers the edit of a cell and of a view to who may change it', async () => {
        await mount(withRows(), { table: 'leads', view: 'Pipeline' })
        expect(await editable()).toEqual({ cell: true, addView: true, viewOptions: true })
    })

    it('offers none of them once it is read only, and still shows the view', async () => {
        await mount(withRows({ readOnlyReason: 'Your role reads only' }), { table: 'leads', view: 'Pipeline' })
        expect(container.textContent).toContain('Pipeline')
        expect(await editable()).toEqual({ cell: false, addView: false, viewOptions: false })
    })
})
