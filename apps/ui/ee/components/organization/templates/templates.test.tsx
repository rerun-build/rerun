// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { CaptureActions } from '@/components/templates/capture/types'
import type { LibraryShelf } from '@/components/templates/TemplateLibraryDialog'
import { button, buttons, click, container, item, lastButton, menu, submit, type } from '@/ee/test/console-dom'
import { actions, enterActiveWorkspace, toast } from '@/ee/test/console-mocks'
import { type Console, inConsole, overview, pick, REFUSED, workspace } from '@/ee/test/console-screens'
import type { LibraryTemplate } from '@/lib/templates/library'

import { WriteGuardProvider } from '../frame/WriteGuard'
import type { ConsoleTemplate } from '../types'
import { TemplatesScreen } from './TemplatesScreen'

const mocks = vi.hoisted(() => ({
    library: vi.fn(),
    track: vi.fn(),
    templates: {
        addLibraryTemplateAction: vi.fn(),
        createOrganizationTemplateAction: vi.fn(),
        deleteOrganizationTemplateAction: vi.fn(),
        installTemplateInClientsAction: vi.fn(),
        listOrganizationCaptureSourcesAction: vi.fn(),
        listOrganizationTemplatesAction: vi.fn(),
        planOrganizationCaptureAction: vi.fn(),
        recaptureOrganizationTemplateAction: vi.fn(),
        setOrganizationTemplateReachAction: vi.fn(),
        updateOrganizationTemplateAction: vi.fn(),
    },
}))

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('@/ee/actions/organization-templates.actions', () => mocks.templates)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('@rerun/analytics/client', async importOriginal => ({ ...(await importOriginal<object>()), track: mocks.track }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)
vi.mock('@/lib/reads/read-from-hub', () => ({ readFromHub: mocks.library }))
// The app's own library and capture, reduced to what the console hands them.
vi.mock('@/components/templates/TemplateLibraryDialog', () => ({
    TemplateLibraryDialog: ({ open, shelf, onCreateFromScratch }: { open: boolean; shelf: LibraryShelf; onCreateFromScratch: () => void }) =>
        open ? (
            <div role="dialog" aria-label={shelf.title}>
                {shelf.failure}
                {shelf.templates?.map(template => <div key={template.id}>{shelf.footer(template)}</div>)}
                <button type="button" data-scratch onClick={onCreateFromScratch}>
                    {shelf.scratchLabel}
                </button>
            </div>
        ) : null,
}))
vi.mock('@/components/templates/capture/CaptureAgentsDialog', () => ({
    CaptureAgentsDialog: ({ actions: capture, onCaptured }: { actions: CaptureActions; onCaptured: () => void }) => (
        <button type="button" onClick={() => void capture.capture({ spaceId: 's1', selections: [], chiefOfStaffInstall: null }).then(result => result.ok && onCaptured())}>
            Capture them
        </button>
    ),
}))

const template = (overrides: Partial<ConsoleTemplate> = {}): ConsoleTemplate => ({
    id: 't1',
    name: 'Front desk',
    description: 'Answers calls',
    coworkers: [{ id: 'nova', name: 'Nova', look: null }],
    source: { id: 7, name: 'Acme' },
    reach: { kind: 'internal' },
    installedIn: [7],
    installs: [],
    originTemplateId: null,
    capturedAt: '2026-12-01T00:00:00.000Z',
    chiefOfStaffInstall: null,
    ...overrides,
})

const SALES: LibraryTemplate = {
    id: 'r1',
    slug: 'sales-team',
    title: 'Sales team',
    tagline: '',
    longDescription: '',
    category: 'sales',
    tags: [],
    gallery: [],
    setupMinutes: 5,
    featured: false,
    status: 'published',
    agentCount: 2,
    agents: [],
    connectors: [],
    archiveAgentNames: ['Ada', 'Bob'],
    publishedAt: null,
    cardImageDarkUrl: null,
    cardImageLightUrl: null,
}

const ACME = workspace()
const GLOBEX = workspace({ id: 8, name: 'Globex' })
const CLOSED = workspace({ id: 9, name: 'Closed shop', status: 'archived' })
const MENU = 'Actions for Front desk'

const answers = (templates: ConsoleTemplate[]) => mocks.templates.listOrganizationTemplatesAction.mockResolvedValue({ ok: true, templates })

const show = (templates: ConsoleTemplate[], options: Console = {}) => {
    answers(templates)
    return inConsole(
        <WriteGuardProvider>
            <TemplatesScreen initial={{ templates }} />
        </WriteGuardProvider>,
        { shown: overview([ACME, GLOBEX, CLOSED]), ...options },
    )
}

const page = () => document.body.textContent ?? ''
const tick = (client: string) => {
    const box = document.querySelector<HTMLElement>(`[role="checkbox"][aria-label="${client}"]`)
    if (!box) throw new Error(`no box for ${client}`)
    return click(box)
}
const hasBox = (client: string) => document.querySelector(`[role="checkbox"][aria-label="${client}"]`) !== null

beforeEach(() => {
    for (const action of Object.values(mocks.templates)) action.mockReset().mockResolvedValue({ ok: true })
    mocks.library.mockReset().mockResolvedValue([SALES])
    mocks.track.mockReset()
})

describe('with no template yet', () => {
    it('turns the coworkers of a client into the first one', async () => {
        mocks.templates.createOrganizationTemplateAction.mockResolvedValue({ ok: true, captured: 1, warnings: [] })
        await show([])
        expect(container.textContent).toContain('Turn Acme’s coworkers into a template')
        await click(button('Save as template'))
        await type('#template-name', 'Front desk')
        await submit()
        answers([template()])
        await click(button('Capture them'))
        expect(mocks.templates.createOrganizationTemplateAction).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Front desk', workspaceId: 7 }))
        expect(mocks.track).toHaveBeenCalledWith('org_template_new_opened', { source: 'task' })
        expect(mocks.track).toHaveBeenCalledWith('org_template_captured', { coworker_count: 1, is_recapture: false })
        expect(toast.success).toHaveBeenCalledWith('Front desk saved. Install it in your clients.')
        expect(button(MENU)).toBeTruthy()
    })

    it('opens a client with nobody hired yet', async () => {
        await show([], { shown: overview([workspace({ coworkerCount: 0, coworkers: [] })]) })
        await click(button('Open Acme'))
        expect(actions.openOrganizationWorkspaceAction).toHaveBeenCalledExactlyOnceWith(7)
        expect(enterActiveWorkspace).toHaveBeenCalledWith(7)
    })

    it('leads to the first client when there is none', async () => {
        await show([], { shown: overview([]) })
        expect([...container.querySelectorAll('a')].find(link => link.textContent === 'Create a client')?.getAttribute('href')).toBe('/organization/workspaces/new')
    })
})

describe('a template', () => {
    it('opens its menu on the details, and says how many clients have one', async () => {
        await show([template(), template({ id: 't2', name: 'Reviews', installedIn: [7, 8] })])
        expect(container.textContent).toContain('2 templates · installed in 2 clients')
        await menu(MENU)
        expect(document.querySelector('[role="menuitem"]')?.textContent).toBe('See details')
        expect(item('Capture again')).toBeTruthy()
    })

    it('has nothing to capture again when it comes from the library', async () => {
        await show([template({ source: null, originTemplateId: 'r1' })])
        await menu(MENU)
        expect(() => item('Capture again')).toThrow()
    })

    it('goes to the clients ticked, and says who has it or cannot take it', async () => {
        await show([template()])
        await pick('Install in clients…', MENU)
        expect(hasBox('Acme')).toBe(false)
        expect(hasBox('Closed shop')).toBe(false)
        expect(page()).toContain('Has it')
        expect(page()).toContain('Archived')
        expect(lastButton('Install').disabled).toBe(true)

        await tick('Globex')
        answers([template({ installs: [{ workspaceId: 8, status: 'waiting', problem: null }] })])
        await click(lastButton('Install in 1 client'))
        expect(mocks.templates.installTemplateInClientsAction).toHaveBeenCalledExactlyOnceWith('t1', [8], {})
        expect(toast.info).toHaveBeenCalledWith('Front desk installing in 1 client…')
        expect(container.textContent).toContain('Installing in 1…')
    })

    it('keeps the choice open when the install is refused', async () => {
        await show([template()])
        mocks.templates.installTemplateInClientsAction.mockResolvedValue(REFUSED)
        await pick('Install in clients…', MENU)
        await tick('Globex')
        await click(lastButton('Install in 1 client'))
        expect(toast.error).toHaveBeenCalled()
        expect(lastButton('Install in 1 client').disabled).toBe(false)
    })

    it('says where it did not go through, and asks again before another try', async () => {
        await show([template({ installs: [{ workspaceId: 8, status: 'failed', problem: 'machine' }] })])
        expect(container.textContent).toContain('1 not installed')
        await pick('See details', MENU)
        expect(page()).toContain('Its machine did not answer')
        await click(lastButton('Try again'))
        expect(mocks.templates.installTemplateInClientsAction).not.toHaveBeenCalled()
        await click(lastButton('Install in 1 client'))
        expect(mocks.templates.installTemplateInClientsAction).toHaveBeenCalledExactlyOnceWith('t1', [8], {})
    })

    it('is renamed from its details', async () => {
        await show([template()])
        await click(button('Front desk'))
        await type('#template-detail-name', 'Reception')
        await submit()
        expect(mocks.templates.updateOrganizationTemplateAction).toHaveBeenCalledExactlyOnceWith('t1', { name: 'Reception', description: 'Answers calls' })
    })

    it('is deleted once confirmed', async () => {
        await show([template()])
        await pick('Delete', MENU)
        expect(mocks.templates.deleteOrganizationTemplateAction).not.toHaveBeenCalled()
        answers([])
        await click(lastButton('Delete template'))
        expect(mocks.templates.deleteOrganizationTemplateAction).toHaveBeenCalledExactlyOnceWith('t1')
        expect(toast.success).toHaveBeenCalledWith('Front desk deleted.')
    })
})

describe('Rerun’s library', () => {
    it('copies a template among the organization’s own, once', async () => {
        await show([template()])
        expect(mocks.library).not.toHaveBeenCalled()
        await click(button('Browse Rerun’s library'))
        expect(mocks.library).toHaveBeenCalledExactlyOnceWith('rerunLibrary')
        answers([template(), template({ id: 't2', name: 'Sales team', source: null, installedIn: [], originTemplateId: 'r1' })])
        await click(button('Add to your templates'))
        expect(mocks.templates.addLibraryTemplateAction).toHaveBeenCalledExactlyOnceWith('r1')
        expect(mocks.track).toHaveBeenCalledWith('rerun_template_added', { rerun_template_slug: 'sales-team', coworker_count: 2, is_trial: false })
        expect(page()).toContain('In your templates')
        expect(buttons().some(candidate => candidate.textContent === 'Add to your templates')).toBe(false)
    })

    it('says it did not load, then reads it again', async () => {
        mocks.library.mockRejectedValueOnce(new Error('timeout'))
        await show([template()])
        await click(button('Browse Rerun’s library'))
        expect(page()).toContain('The library did not load')
        await click(button('Try again'))
        expect(page()).not.toContain('The library did not load')
        expect(button('Add to your templates')).toBeTruthy()
    })

    it('leads to a template of one’s own', async () => {
        await show([template()])
        await click(button('Browse Rerun’s library'))
        await click(document.querySelector<HTMLElement>('[data-scratch]')!)
        expect(mocks.track).toHaveBeenCalledWith('org_template_new_opened', { source: 'library' })
        expect(document.querySelector('#template-name')).not.toBeNull()
    })
})

describe('a suspended organization', () => {
    it('reads its templates, and says why nothing changes', async () => {
        await show([template()], { suspended: true })
        await click(button('Browse Rerun’s library'))
        expect(page()).toContain('while Nordlys is suspended')
        expect(mocks.library).not.toHaveBeenCalled()
        await click(button('Got it'))

        await pick('Install in clients…', MENU)
        await vi.waitFor(() => expect(page()).toContain('while Nordlys is suspended'))
        expect(hasBox('Globex')).toBe(false)
        await click(button('Got it'))

        await pick('See details', MENU)
        expect(document.querySelector<HTMLInputElement>('#template-detail-name')?.readOnly).toBe(true)
    })
})
