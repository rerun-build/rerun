import { DAY_MS, type BrainFileMeta, type BrainItemMetaPatch, type EngineDbTable, type RowFile, type RowFilter, type TableView, type TableViewInput } from '@rerun/contracts'

import { listBrainFileMetaAction, setBrainFilesMetaAction } from '@/app/api/_actions/brain.actions'
import {
    attachRowFileAction,
    deleteTableViewAction,
    listRowFilesAction,
    listTableViewsAction,
    readTableGroupsAction,
    readTableSourcesAction,
    removeRowFileAction,
    requestRowFileAction,
    saveTableViewAction,
    setRowFileStatusAction,
    setTableViewWidthAction,
    updateTableRowAction,
} from '@/app/api/_actions/data-views.actions'
import { getPublishedAction, getPublishedDataAction, listPageDomainsAction, listWorkspacePublishedAction, unpublishLinkAction, updatePublishedAccessAction, updatePublishedDataAction } from '@/app/api/_actions/publish.actions'
import { deleteWorkspaceTableRowsAction, dropWorkspaceTableAction, listWorkspaceTablesAction, purgeWorkspaceTableAction, readWorkspaceTableRowsAction } from '@/app/api/_actions/workspace-db.actions'
import { deleteWorkspaceFileAction, listWorkspaceFilesAction, readWorkspaceFileAction, renameWorkspaceFileAction, writeWorkspaceFileAction, type FileEntry } from '@/app/api/_actions/workspace-file.actions'
import type { BootParts } from '@/app/api/bootstrap/parts'
import { answering, type DemoBackend } from '@/lib/demo/backend'
import { randomUuid } from '@/lib/random-uuid'
import type { PublishedFile } from '@/lib/services/types'

import { ago, coworkerNamed, HOUR } from './northwind'
import { DONE } from './northwind-settings'

type SharedFile = { path: string; by: string; hours: number; content: string }

const FILES: SharedFile[] = [
    {
        path: 'Clients/nordic-labs-brief.md',
        by: 'B2B Sales Rep',
        hours: 3,
        content: `# Call with Nordic Labs

**Tomorrow, 10:00.** Their main worry is onboarding time.

## Where the deal stands

- Proposal sent for the growth retainer, $4,800 a month
- Two open invoices, statement sent by Accounts Receivable

## Three questions to ask

1. What would a first month that works look like to you?
2. Who approves content on your side, and how fast?
3. What slowed down the last agency you worked with?
`,
    },
    {
        path: 'Clients/brume-follow-up.md',
        by: 'B2B Sales Rep',
        hours: 1,
        content: `# Follow-up for Brume

Hi Claire,

You asked how we handled a launch like yours. Here is the case study, two pages.

Would Thursday at 11:00 or 15:00 suit you for a short call?

Alex
`,
    },
    {
        path: 'Launch/launch-plan.md',
        by: 'Content Marketer',
        hours: 19,
        content: `# January retainer launch

Launch day: **January 12**.

| When | What | Who |
| --- | --- | --- |
| January 5 | Landing page brief | SEO Consultant |
| January 8 | Check-in with everyone | Chief of Staff |
| January 12, 9:00 | Announcement and three posts | Content Marketer |
| January 12, 9:00 | Email to the 40 warmest leads | B2B Sales Rep |
`,
    },
    {
        path: 'Launch/announcement-draft.md',
        by: 'Content Marketer',
        hours: 18,
        content: `# One team, one monthly price

From January 12, Northwind works on a simple retainer: strategy, content and reporting, for one price a month.

No hourly billing. No surprise at the end of the quarter.
`,
    },
    {
        path: 'Reports/pipeline-review.md',
        by: 'B2B Sales Rep',
        hours: 7,
        content: `# Pipeline review

**$84k open across 11 deals.** Three haven't moved in two weeks:

- Brume: follow-up ready to approve
- Halden: open to an upsell
- Fjord: waiting for their budget
`,
    },
    {
        path: 'Reports/weekly-rankings.csv',
        by: 'SEO Consultant',
        hours: 30,
        content: `page,keyword,last week,this week
/pricing,agency retainer pricing,6,11
/services/content,content marketing agency,9,14
/blog/retainers,how to price a retainer,4,8
/,b2b marketing agency,12,9
/case-studies,agency case studies,15,10
`,
    },
    {
        path: 'team-offsite.md',
        by: 'Executive Assistant',
        hours: 6,
        content: `# Team offsite, March 12 to 14

Three venues near Lisbon for 12 people, all under $6k:

1. **Sintra**, a house in the hills, $5,400
2. **Cascais**, a small hotel by the sea, $5,900
3. **Ericeira**, a surf lodge with a meeting room, $4,700
`,
    },
]

const parentOf = (path: string) => path.split('/').slice(0, -1).join('/')
const FOLDERS = [...new Set(FILES.map(file => parentOf(file.path)).filter(Boolean))]
export const byCoworker = (name: string) => `agent:${coworkerNamed(name).handle}`

// What a visitor changes on these screens is kept as long as the page lives, so nothing they do comes
// undone when a screen is read again. A reload starts over.
let filing: BrainFileMeta[] = [
    ...FOLDERS.map((path): BrainFileMeta => ({ path, kind: 'dir', tags: [], createdBy: null, spaceId: null, createdAt: ago(30 * DAY_MS) })),
    ...FILES.map(({ path, by, hours }): BrainFileMeta => ({ path, kind: 'file', tags: [], createdBy: byCoworker(by), spaceId: null, createdAt: ago(hours * HOUR) })),
]

export const filesMeta = () => filing

function fileItems({ paths, ...patch }: { paths: string[] } & BrainItemMetaPatch) {
    filing = filing.map(file => (paths.includes(file.path) ? { ...file, ...patch } : file))
    return { ...DONE, value: filing }
}

function listFolder(path = ''): { entries: FileEntry[]; path: string } {
    const nameOf = (full: string) => full.slice(path ? path.length + 1 : 0)
    return {
        path,
        entries: [
            ...FOLDERS.filter(folder => parentOf(folder) === path).map((folder): FileEntry => ({ name: nameOf(folder), type: 'dir', size: 0, modified: '' })),
            ...FILES.filter(file => parentOf(file.path) === path).map((file): FileEntry => ({ name: nameOf(file.path), type: 'file', size: new TextEncoder().encode(file.content).length, modified: '' })),
        ],
    }
}

type Cell = string | number | null
type Row = Record<string, Cell>

const LEADS: Row[] = [
    { company: 'Brume', contact: 'Claire Morel', stage: 'Proposal', value: 12000, next_step: 'Approve the follow-up' },
    { company: 'Halden', contact: 'Erik Dahl', stage: 'Client', value: 9600, next_step: 'Offer the upsell' },
    { company: 'Nordic Labs', contact: 'Ingrid Solberg', stage: 'Proposal', value: 14400, next_step: 'Call tomorrow at 10:00' },
    { company: 'Fjord', contact: 'Jonas Lind', stage: 'Qualified', value: 8000, next_step: 'Wait for their budget' },
    { company: 'Paylane', contact: 'Maya Osei', stage: 'New', value: 6000, next_step: 'Send the first email' },
    { company: 'Ledgerly', contact: 'Tom Becker', stage: 'New', value: 7500, next_step: 'Send the first email' },
    { company: 'Coinwell', contact: 'Ana Duarte', stage: 'New', value: 5000, next_step: 'Send the first email' },
    { company: 'Vaultly', contact: 'Leo Marin', stage: 'New', value: 6500, next_step: 'Send the first email' },
]

const INVOICES: Row[] = [
    { number: 'NW-118', client: 'Halden', amount: 4800, due_in_days: -6, status: 'Paid' },
    { number: 'NW-119', client: 'Brume', amount: 4600, due_in_days: -4, status: 'Paid' },
    { number: 'NW-121', client: 'Nordic Labs', amount: 4800, due_in_days: -9, status: 'Reminder sent' },
    { number: 'NW-122', client: 'Nordic Labs', amount: 1200, due_in_days: -9, status: 'Reminder sent' },
    { number: 'NW-123', client: 'Fjord', amount: 2400, due_in_days: -5, status: 'Reminder sent' },
    { number: 'NW-124', client: 'Paylane', amount: 900, due_in_days: -3, status: 'Reminder sent' },
    { number: 'NW-125', client: 'Ledgerly', amount: 1500, due_in_days: -2, status: 'Reminder sent' },
    { number: 'NW-126', client: 'Coinwell', amount: 1100, due_in_days: -1, status: 'Reminder sent' },
]

const ROWS: Record<string, Row[]> = { leads: LEADS, invoices: INVOICES }

const TABLES: EngineDbTable[] = Object.entries(ROWS).map(([name, rows]) => ({
    name,
    columns: Object.entries(rows[0]).map(([column, value], index) => ({ name: column, type: typeof value === 'number' ? 'INTEGER' : 'TEXT', pk: index === 0, notnull: index === 0 })),
    rows: rows.length,
}))

function rowsOf(table: string, { q, where = [] }: { q?: string; where?: RowFilter[] }): Row[] {
    const words = q?.trim().toLowerCase()
    return (ROWS[table] ?? [])
        .map((row, index): Row => ({ __rowid: index + 1, ...row }))
        .filter(row => where.every(({ column, equals }) => row[column] === equals))
        .filter(row => !words || Object.values(row).some(value => String(value).toLowerCase().includes(words)))
}

const compare = (a: Cell, b: Cell) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b)))

function sorted(rows: Row[], column: string | undefined, dir: 'asc' | 'desc' | undefined): Row[] {
    if (!column) return rows
    const sign = dir === 'desc' ? -1 : 1
    return [...rows].sort((a, b) => sign * compare(a[column], b[column]))
}

function groupsOf(rows: Row[], column: string, sum: string | undefined) {
    return [...new Set(rows.map(row => row[column]))].map(value => {
        const members = rows.filter(row => row[column] === value)
        return { value, total: members.length, ...(sum && { sum: members.reduce((total, row) => total + Number(row[sum] ?? 0), 0) }) }
    })
}

const listTables = () => ({ success: true as const, tables: TABLES })
const CHANGED = { success: true as const }

let views: TableView[] = []

function saveView(table: string, input: TableViewInput, id: string = randomUuid()) {
    const known = views.find(view => view.id === id)
    const view: TableView = { ...input, id, table, position: known?.position ?? views.length }
    views = known ? views.map(other => (other.id === id ? view : other)) : [...views, view]
    return { ...CHANGED, view }
}

function setViewWidth(id: string, column: string, width: number | null) {
    const known = views.find(view => view.id === id)
    if (!known) return { success: false as const, error: 'Unknown view', code: 'saveViewFailed' as const }
    const { [column]: _previous, ...others } = known.widths ?? {}
    const view: TableView = { ...known, widths: width === null ? others : { ...others, [column]: width } }
    views = views.map(other => (other.id === id ? view : other))
    return { ...CHANGED, view }
}

function deleteView(id: string) {
    views = views.filter(view => view.id !== id)
    return CHANGED
}

function rowFile(table: string, rowid: number | string, change: Partial<RowFile>): { success: true; file: RowFile } {
    const now = ago(0)
    return { success: true, file: { id: 'row-file', table, rowKey: String(rowid), label: 'File', status: 'requested', file: null, requestedBy: null, uploadedBy: null, uploadedAt: null, createdAt: now, updatedAt: now, ...change } }
}

const publishedPage = (slug: string, title: string, coworker: string, access: PublishedFile['access'], hours: number): PublishedFile => ({
    slug,
    agentId: coworkerNamed(coworker).id,
    path: `${slug}.html`,
    scope: 'agent',
    url: `https://${slug}.northwind.example`,
    fileUrl: null,
    kind: 'file',
    contentType: 'text/html',
    size: 18_400,
    title,
    access,
    requestedAccess: null,
    invited: [],
    hasPassword: false,
    thumbnailUrl: null,
    publishedAt: ago(hours * HOUR),
    updatedAt: ago(hours * HOUR),
})

const PUBLISHED: PublishedFile[] = [
    publishedPage('december-newsletter', 'December newsletter', 'Content Marketer', 'public', 5),
    publishedPage('brume-case-study', 'Case study for Brume', 'B2B Sales Rep', 'public', 28),
    publishedPage('designer-job-post', 'Senior product designer', 'Recruiter', 'public', 50),
    publishedPage('weekly-rankings', 'Weekly rankings', 'SEO Consultant', 'workspace', 30),
]

const publishedOf = (slug: string) => PUBLISHED.find(file => file.slug === slug) ?? null
const NO_DATA = { ...DONE, data: { listed: [], others: [] } }

export const SHARED_BOOT = {
    sharedTables: listTables,
    sharedFiles: () => listFolder(),
} satisfies Partial<{ [K in keyof BootParts]: () => BootParts[K] }>

export const SHARED_ACTIONS: DemoBackend['actions'] = [
    answering(listBrainFileMetaAction, filesMeta),
    answering(setBrainFilesMetaAction, fileItems),
    answering(listWorkspaceFilesAction, listFolder),
    answering(readWorkspaceFileAction, path => ({ content: FILES.find(file => file.path === path)?.content ?? '', truncated: false })),
    answering(writeWorkspaceFileAction, () => CHANGED),
    answering(renameWorkspaceFileAction, () => undefined),
    answering(deleteWorkspaceFileAction, () => undefined),
    answering(listWorkspaceTablesAction, listTables),
    answering(readWorkspaceTableRowsAction, (table, params) => {
        const rows = sorted(rowsOf(table, params), params.sort, params.dir)
        return { columns: TABLES.find(known => known.name === table)?.columns.map(column => column.name) ?? [], rows: rows.slice(params.offset, params.offset + params.limit), total: rows.length }
    }),
    answering(deleteWorkspaceTableRowsAction, (_table, rowids) => ({ ...CHANGED, deleted: rowids.length })),
    answering(dropWorkspaceTableAction, () => CHANGED),
    answering(purgeWorkspaceTableAction, table => ({ ...CHANGED, deleted: ROWS[table]?.length ?? 0 })),
    answering(listTableViewsAction, (_scope, table) => ({ ...CHANGED, views: views.filter(view => view.table === table) })),
    answering(saveTableViewAction, (_scope, table, input, id) => saveView(table, input, id)),
    answering(setTableViewWidthAction, (_scope, _table, id, column, width) => setViewWidth(id, column, width)),
    answering(deleteTableViewAction, (_scope, _table, id) => deleteView(id)),
    answering(readTableGroupsAction, (_scope, table, params) => ({ ...CHANGED, groups: groupsOf(rowsOf(table, params), params.groupBy, params.sum) })),
    answering(updateTableRowAction, (_scope, table, rowid, values) => ({ ...CHANGED, row: { ...rowsOf(table, {}).find(row => String(row.__rowid) === String(rowid)), ...values } })),
    answering(readTableSourcesAction, () => null),
    answering(listRowFilesAction, () => ({ ...CHANGED, files: [] })),
    answering(requestRowFileAction, (_scope, table, rowid, label) => rowFile(table, rowid, { label })),
    answering(attachRowFileAction, (_scope, table, rowid, upload) => rowFile(table, rowid, { label: upload.name, status: 'received', file: upload })),
    answering(setRowFileStatusAction, (_scope, table, id, status) => rowFile(table, 1, { id, status })),
    answering(removeRowFileAction, () => CHANGED),
    answering(listWorkspacePublishedAction, () => PUBLISHED),
    answering(getPublishedAction, publishedOf),
    answering(getPublishedDataAction, () => NO_DATA),
    answering(updatePublishedDataAction, () => NO_DATA),
    answering(updatePublishedAccessAction, slug => ({ ...DONE, file: publishedOf(slug) ?? PUBLISHED[0] })),
    answering(unpublishLinkAction, () => DONE),
    answering(listPageDomainsAction, () => ({ ...DONE, available: false, blocked: null, domains: [] })),
]
