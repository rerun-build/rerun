import { cardToneOf, chatCardOf, connectCardOf, conversationLinksOf, eventCardOf, publishCardOf, publishCardsByMessage, publishedShowsLive, startedComputerJobOf } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

// The classifiers of @rerun/contracts, read alike by the web's transcript and the mobile app's.

const table = { kind: 'table', scope: 'agent', table: 'leads', columns: ['name'], rows: [{ name: 'Acme' }], total: 40, columnsTruncated: false }
// What the engine hands back once the transcript is reloaded: the MCP content array, as a JSON string, in an envelope.
const reloaded = (payload: object) => ({ type: 'json', value: JSON.stringify([{ type: 'text', text: JSON.stringify(payload) }]) })
const done = (type: string, patch: object) => ({ type, state: 'output-available', ...patch })

describe('chatCardOf', () => {
    it('reads a table card from the live stream and from a reloaded transcript alike', () => {
        expect(chatCardOf({ type: 'tool-card_table', state: 'output-available', output: table })).toMatchObject({ kind: 'table', card: { table: 'leads', total: 40 } })
        expect(chatCardOf({ type: 'dynamic-tool', toolName: 'rerun__card_table', state: 'output-available', output: reloaded(table) })).toMatchObject({ kind: 'table' })
    })

    it('reads a file card, the single-file shape of older engines included', () => {
        expect(chatCardOf({ type: 'tool-card_file', state: 'output-available', output: { path: 'out/report.pdf', name: 'report.pdf', size: 2048 } })).toMatchObject({ kind: 'file', card: { files: [{ name: 'report.pdf', scope: 'agent' }] } })
    })

    it('reads the picture Codex generated on a ChatGPT plan as a file card', () => {
        const generated = { kind: 'file', files: [{ path: 'generated-images/ig_1.png', name: 'ig_1.png', size: 70, scope: 'agent' }] }
        expect(chatCardOf({ type: 'dynamic-tool', toolName: 'image_generation', state: 'output-available', output: generated })).toMatchObject({ kind: 'file', card: { files: [{ name: 'ig_1.png' }] } })
        expect(chatCardOf({ type: 'dynamic-tool', toolName: 'image_generation', state: 'output-available', output: { error: 'not on this plan' } })).toBeNull()
    })

    it('leaves a call still running, a broken output and any other tool to the steps', () => {
        expect(chatCardOf({ type: 'tool-card_table', state: 'input-available' })).toBeNull()
        expect(chatCardOf({ type: 'tool-card_table', state: 'output-available', output: { kind: 'table' } })).toBeNull()
        expect(chatCardOf({ type: 'tool-web_search', state: 'output-available', output: table })).toBeNull()
    })
})

describe('cardToneOf', () => {
    it('keeps the tone the agent chose, and hashes a stable one otherwise', () => {
        expect(cardToneOf('Won', { Won: 'green' })).toBe('green')
        expect(cardToneOf('Lost')).toBe(cardToneOf('Lost'))
        expect(['brand', 'cyan', 'green', 'orange', 'yellow', 'neutral']).toContain(cardToneOf('Lost'))
    })
})

describe('eventCardOf', () => {
    it('shows a notification the person received, not one that never went out', () => {
        expect(eventCardOf(done('tool-notify_user', { input: { message: 'Report ready' }, output: 'ok' }))).toEqual({ kind: 'notification', message: 'Report ready' })
        expect(eventCardOf(done('tool-notify_user', { input: { message: 'Report ready' }, output: 'Notification not delivered: muted' }))).toBeNull()
        expect(eventCardOf(done('tool-notify_user', { input: null, output: 'ok' }))).toBeNull()
    })

    it('reads a finished setup with what it switched on', () => {
        expect(eventCardOf(done('tool-install_complete', { output: { status: 'complete', summary: 'Daily digest at 8', activated: { schedules: ['daily'], triggers: [] } } }))).toEqual({ kind: 'setup', summary: 'Daily digest at 8', schedules: ['daily'], triggers: [] })
    })

    it('reads a setup whose output an engine wrote differently without failing it', () => {
        expect(eventCardOf(done('tool-install_complete', { output: reloaded({ status: 'complete', summary: 42, activated: { schedules: 'daily' } }) }))).toEqual({ kind: 'setup', summary: '', schedules: [], triggers: [] })
    })

    it('tells a Brain page proposed from one that changed', () => {
        expect(eventCardOf(done('tool-brain_propose', { input: { baseHash: 'abc' }, output: { status: 'proposed', title: 'Pricing' } }))).toEqual({ kind: 'brain-proposal', title: 'Pricing', mode: 'edit' })
        expect(eventCardOf(done('tool-brain_propose', { output: { status: 'updated', title: 'Pricing' } }))).toEqual({ kind: 'brain-proposal', title: 'Pricing', mode: 'create' })
        expect(eventCardOf(done('tool-brain_write', { output: { status: 'saved', slug: 'pricing', title: 'Pricing', mode: 'create' } }))).toMatchObject({ kind: 'brain-change', change: { status: 'saved', title: 'Pricing' } })
    })

    it('leaves a call still running, or answered in words, as a step', () => {
        expect(eventCardOf({ type: 'tool-notify_user', state: 'input-available', input: { message: 'x' } })).toBeNull()
        expect(eventCardOf(done('tool-brain_write', { output: 'Conflict: the page changed' }))).toBeNull()
    })
})

describe('connectCardOf', () => {
    it('shows an app the coworker installed, and one still waiting on a sign-in', () => {
        expect(connectCardOf(done('tool-rerun_hub_service_install', { output: { status: 'installed', key: 'k', slug: 'gmail', name: 'Gmail', toolNames: ['gmail'], message: '' } }))).toEqual({ kind: 'service-installed', name: 'Gmail', toolNames: ['gmail'] })
        expect(connectCardOf(done('tool-rerun_hub_service_install', { output: reloaded({ status: 'needs_auth', key: 'k', slug: 'notion', name: 'Notion', message: '' }) }))).toEqual({ kind: 'service-needs-auth', slug: 'notion', name: 'Notion' })
    })

    it('shows a server registered outside the catalog, saved or refused', () => {
        expect(connectCardOf(done('tool-mcp_register', { input: { name: 'linear', url: 'https://mcp.linear.app' }, output: 'Registered linear.' }))).toEqual({ kind: 'mcp-server', card: { name: 'linear', url: 'https://mcp.linear.app', outcome: 'saved' } })
        expect(connectCardOf(done('tool-mcp_register', { input: { name: 'x' }, output: 'Could not reach x via http: timeout. Nothing was saved.' }))).toMatchObject({ card: { outcome: 'failed', failure: 'timeout. Nothing was saved.' } })
    })

    it('leaves a search of the catalog, a call still running and an install it cannot name to the steps', () => {
        expect(connectCardOf(done('tool-rerun_hub_service_search', { output: [] }))).toBeNull()
        expect(connectCardOf({ type: 'tool-rerun_hub_service_install', state: 'input-available' })).toBeNull()
        expect(connectCardOf(done('tool-rerun_hub_service_install', { output: { status: 'installed', slug: 'gmail' } }))).toBeNull()
    })
})

describe('publishCardOf', () => {
    const published = { status: 'published', url: 'https://pricing-launch.rerun.site/', fileUrl: null, slug: 'pricing-launch', path: 'pages/pricing.html', kind: 'file', contentType: 'text/html', size: 18420, title: 'Pricing page', access: 'workspace', requestedAccess: 'public', dataTables: [], message: 'Published.' }

    it('reads the link and the public access the coworker asked for, live and reloaded', () => {
        const card = { slug: 'pricing-launch', url: 'https://pricing-launch.rerun.site/', path: 'pages/pricing.html', title: 'Pricing page', access: 'workspace', requestedAccess: 'public' }
        expect(publishCardOf(done('tool-rerun_hub_publish_file', { output: published }))).toEqual(card)
        expect(publishCardOf(done('dynamic-tool', { toolName: 'rerun__rerun_hub_publish_file', output: reloaded(published) }))).toEqual(card)
    })

    it('reads a call made before links had an access as a public link titled by its path', () => {
        const { title: _title, access: _access, requestedAccess: _asked, ...older } = published
        expect(publishCardOf(done('tool-rerun_hub_publish_file', { output: older }))).toMatchObject({ title: 'pages/pricing.html', access: 'public', requestedAccess: null })
    })

    it('draws a link known by its slug alone: the card reads the rest again', () => {
        expect(publishCardOf(done('tool-rerun_hub_publish_file', { output: { status: 'published', slug: 'pricing-launch' } }))).toEqual({ slug: 'pricing-launch', url: '', path: '', title: 'pricing-launch', access: 'public', requestedAccess: null })
    })

    it('reads an access this build does not know as public', () => {
        expect(publishCardOf(done('tool-rerun_hub_publish_file', { output: { ...published, access: 'team-only' } }))?.access).toBe('public')
    })

    it('leaves a call still running, a failure and any other tool to the steps', () => {
        expect(publishCardOf({ type: 'tool-rerun_hub_publish_file', state: 'input-available' })).toBeNull()
        expect(publishCardOf(done('tool-rerun_hub_publish_file', { output: { status: 'error', message: 'File not found' } }))).toBeNull()
        expect(publishCardOf(done('tool-rerun_hub_unpublish_file', { output: published }))).toBeNull()
    })

    it('draws a page a coworker brings back, marked as shown', () => {
        const shown = { status: 'shown', slug: 'command-center', url: 'https://command-center.rerun.site/', path: 'sites/command', title: 'Command center', access: 'workspace', requestedAccess: null, message: 'Shown.' }
        expect(publishCardOf(done('tool-rerun_hub_show_published', { output: shown }))).toEqual({ slug: 'command-center', url: 'https://command-center.rerun.site/', path: 'sites/command', title: 'Command center', access: 'workspace', requestedAccess: null, shown: true })
        expect(publishCardOf(done('tool-rerun_hub_show_published', { output: published }))).toBeNull()
        expect(publishCardOf(done('tool-rerun_hub_publish_file', { output: shown }))).toBeNull()
    })
})

describe('conversationLinksOf', () => {
    const stripe = { id: 'row-1', title: 'Weekly Stripe revenue report', updatedAt: '2026-12-22T09:00:00Z', firstMessage: 'Every Monday, pull last week’s Stripe payouts', automationName: null, archived: false }
    const shown = { status: 'shown', conversations: [stripe, { id: 'row-2', title: 'Stripe report', updatedAt: '2026-12-28T13:56:00Z', automationName: 'Weekly Stripe report', archived: true, coworker: { agentId: 'ledger', name: 'Ledger' } }] }

    it('reads the conversations a coworker or the Chief of Staff showed, live and reloaded', () => {
        const links = conversationLinksOf(done('tool-rerun_hub_show_conversations', { output: shown }))
        expect(links).toEqual(shown.conversations)
        expect(conversationLinksOf(done('dynamic-tool', { toolName: 'rerun__rerun_hub_show_conversations', output: reloaded(shown) }))).toEqual(links)
        expect(conversationLinksOf(done('tool-show_conversations', { output: shown }))).toEqual(links)
    })

    it('drops a conversation it cannot describe and keeps the others', () => {
        const links = conversationLinksOf(done('tool-rerun_hub_show_conversations', { output: { status: 'shown', conversations: [{ id: 'row-3' }, { ...stripe, archived: 'yes', coworker: 'Ledger' }] } }))
        expect(links).toEqual([{ ...stripe, archived: undefined, coworker: undefined }])
    })

    it('leaves a call still running, a failure, an empty answer and any other tool to the steps', () => {
        expect(conversationLinksOf({ type: 'tool-rerun_hub_show_conversations', state: 'input-available' })).toBeNull()
        expect(conversationLinksOf(done('tool-rerun_hub_show_conversations', { output: 'No conversation e9 there. rerun_hub_list_threads gives them.' }))).toBeNull()
        expect(conversationLinksOf(done('tool-rerun_hub_show_conversations', { output: { status: 'shown', conversations: [] } }))).toBeNull()
        expect(conversationLinksOf(done('tool-rerun_hub_list_threads', { output: shown }))).toBeNull()
    })
})

describe('publishedShowsLive', () => {
    const card = (path: string, shown?: boolean) => ({ slug: 's', url: '', path, title: 't', access: 'workspace' as const, requestedAccess: null, shown })

    it('draws a page or a site live, any other file as its card', () => {
        expect(publishedShowsLive(card('x.pdf'), { kind: 'site', contentType: 'text/html' })).toBe(true)
        expect(publishedShowsLive(card('x.pdf'), { kind: 'file', contentType: 'text/html; charset=utf-8' })).toBe(true)
        expect(publishedShowsLive(card('x.html'), { kind: 'file', contentType: 'application/pdf' })).toBe(false)
    })

    it('guesses from the call until the link is read back', () => {
        expect(publishedShowsLive(card('pages/pricing.html'), undefined)).toBe(true)
        expect(publishedShowsLive(card('sites/launch'), undefined)).toBe(true)
        expect(publishedShowsLive(card('reports/q3.pdf'), undefined)).toBe(false)
        expect(publishedShowsLive(card('reports/q3.pdf', true), undefined)).toBe(true)
    })
})

describe('publishCardsByMessage', () => {
    const publish = (slug: string) => ({ type: 'tool-rerun_hub_publish_file', state: 'output-available', output: { status: 'published', slug, url: `https://${slug}.rerun.site/`, path: `${slug}.html`, title: slug, access: 'workspace', requestedAccess: 'public' } })
    const text = (value: string) => ({ type: 'text', text: value })
    const slugs = (placed: Map<string, { slug: string }[]>) => Object.fromEntries([...placed].map(([id, cards]) => [id, cards.map(card => card.slug)]))

    it('draws the card under the text written after it, in the same message or a later one of the turn', () => {
        const live = [{ id: 'a1', role: 'assistant', parts: [publish('pricing'), text('Tap Make public on the card below.')] }]
        expect(slugs(publishCardsByMessage(live))).toEqual({ a1: ['pricing'] })
        const reloadedTurn = [
            { id: 'u1', role: 'user', parts: [text('Publish it')] },
            { id: 'a1', role: 'assistant', parts: [{ type: 'tool-fs_write', state: 'output-available', output: 'Wrote' }] },
            { id: 'a2', role: 'assistant', parts: [publish('pricing')] },
            { id: 'a3', role: 'assistant', parts: [text(''), text('Tap Make public on the card below.')] },
        ]
        expect(slugs(publishCardsByMessage(reloadedTurn))).toEqual({ a3: ['pricing'] })
    })

    it('draws a link published again once, from its latest call', () => {
        const again = { ...publish('pricing'), output: { ...publish('pricing').output, title: 'Pricing, fixed' } }
        const live = [{ id: 'a1', role: 'assistant', parts: [publish('pricing'), text('Here it is.'), again, text('Fixed, tap Make public below.')] }]
        const placed = publishCardsByMessage(live)
        expect(slugs(placed)).toEqual({ a1: ['pricing'] })
        expect(placed.get('a1')?.[0].title).toBe('Pricing, fixed')

        const reloadedTurn = [
            { id: 'u1', role: 'user', parts: [text('Publish it')] },
            { id: 'a1', role: 'assistant', parts: [publish('pricing')] },
            { id: 'a2', role: 'assistant', parts: [text('Here it is.')] },
            { id: 'a3', role: 'assistant', parts: [again] },
            { id: 'a4', role: 'assistant', parts: [text('Fixed, tap Make public below.')] },
        ]
        expect(slugs(publishCardsByMessage(reloadedTurn))).toEqual({ a4: ['pricing'] })
    })

    it('keeps the card in its turn when nothing is written after it', () => {
        const messages = [
            { id: 'a1', role: 'assistant', parts: [text('Publishing'), publish('pricing')] },
            { id: 'u2', role: 'user', parts: [text('Thanks')] },
            { id: 'a2', role: 'assistant', parts: [text('You are welcome.')] },
        ]
        expect(slugs(publishCardsByMessage(messages))).toEqual({ a1: ['pricing'] })
    })
})

describe('startedComputerJobOf', () => {
    it('reads the job a command started on a linked computer, with the command and its label', () => {
        const call = done('tool-remote_exec', { input: { computer: '#studio-pc', command: 'render.sh --all', label: 'Render' }, output: { status: 'job_started', job: 'job-1', computer: '#studio-pc' } })
        expect(startedComputerJobOf(call)).toEqual({ computer: 'studio-pc', jobId: 'job-1', command: 'render.sh --all', label: 'Render' })
    })

    it('leaves a command that finished in the turn, and a call still running, to the steps', () => {
        expect(startedComputerJobOf(done('tool-remote_exec', { input: { command: 'ls' }, output: { status: 'done', exitCode: 0 } }))).toBeNull()
        expect(startedComputerJobOf({ type: 'tool-remote_exec', state: 'input-available', input: { command: 'ls' } })).toBeNull()
    })
})
