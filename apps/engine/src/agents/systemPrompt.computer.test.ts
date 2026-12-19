import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
// The paid data rules go to a coworker the hub offers it to; these tests read a workspace that has it.
vi.mock('../paid-data/price.js', async importOriginal => ({ ...(await importOriginal<typeof import('../paid-data/price.js')>()), paidDataOffered: async () => true }))

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-system-prompt-computer-'))
process.env.RERUN_API_KEY = ''

const box = vi.hoisted(() => ({ desktop: true, capture: true }))

vi.mock('../desktop/session.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../desktop/session.js')>()),
    desktopAvailable: () => box.desktop,
    computerAvailable: () => box.desktop && box.capture,
}))

const { beforeEach, describe, expect, it } = await import('vitest')
const { agentConfigSchema } = await import('@rerun/contracts')
const { asSchema } = await import('ai')
const { buildSystemPrompt: buildSystemPromptBlocks, systemPromptText } = await import('./systemPrompt.js')
const { suggestServiceTool } = await import('../tools/builtin/hitl.js')

// The tests read the prompt as the model does, both blocks joined.
const buildSystemPrompt = async (...args: Parameters<typeof buildSystemPromptBlocks>) => systemPromptText(await buildSystemPromptBlocks(...args))

function agentWith(tools: Record<string, boolean>) {
    return {
        id: 'prompt-computer-agent',
        config: agentConfigSchema.parse({ name: 'Prompt test', provider: 'rerun', tools: { memory: false, db: false, schedule: false, ...tools } }),
        soul: 'You are a test agent.',
        env: {},
        resolved: { connection: null, provider: 'rerun', model: 'rerun-max' },
    } as any
}

beforeEach(() => {
    box.desktop = true
    box.capture = true
})

describe('computer section', () => {
    it('leaves the section out on an OpenCode model that cannot read a screenshot', async () => {
        const onModel = (model: string) => ({ ...agentWith({ computer: true }), resolved: { connection: null, provider: 'opencode', model } })
        expect(await buildSystemPrompt(onModel('go/deepseek-v4-pro'), { source: 'chat' }, 'opencode')).not.toContain('<computer>')
        expect(await buildSystemPrompt(onModel('go/kimi-k3.1-pro'), { source: 'chat' }, 'opencode')).toContain('<computer>')
    })

    it('tells an agent with a computer how to use it, and to hand a sign-in to the user', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' })
        expect(prompt).toContain('<computer>')
        expect(prompt).toContain('computer_open_app')
        expect(prompt).toContain('request_takeover')
    })

    it('leaves the takeover out when the agent has no browser to hand over', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true, browser: false }), { source: 'chat' })
        const section = prompt.slice(prompt.indexOf('<computer>'), prompt.indexOf('</computer>'))
        expect(section).toContain('computer_open_app')
        expect(section).not.toContain('request_takeover')
    })

    it('asks for a code a site wants through the masked form and types it as a secret, keeping the takeover for what only a person can do', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true, requestSecret: true }), { source: 'chat' })
        const section = prompt.slice(prompt.indexOf('<computer>'), prompt.indexOf('</computer>'))
        expect(section).toContain('request_secret')
        expect(section).toContain('secret set to its variable name')
        expect(section).toContain('never repeat it')
        expect(section).toContain('A one-time code works once')
        expect(section).toContain('request_takeover')
    })

    it('keeps handing a code to the user when the agent cannot ask for a secret', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true, requestSecret: false }), { source: 'chat' })
        const section = prompt.slice(prompt.indexOf('<computer>'), prompt.indexOf('</computer>'))
        expect(section).not.toContain('request_secret')
        expect(section).toContain('a sign-in, a captcha or a code, hand the browser to the user with request_takeover')
    })

    it('says nothing of typing a secret into a page to an agent with no computer', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: false, requestSecret: true }), { source: 'chat' })
        expect(prompt).toContain('request_secret')
        expect(prompt).not.toContain("computer tool's secret")
    })

    it('offers to finish on the site a job that ends there, an application rather than an email, and waits for the go-ahead to submit', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' })
        const section = prompt.slice(prompt.indexOf('<computer>'), prompt.indexOf('</computer>'))
        expect(section).toContain('applying to a job offer')
        expect(section).toContain('handing them the sign-in with request_takeover')
        expect(section).toContain('go-ahead before the final submit')
    })

    it('counts a site as signed in only on the screenshot it acts in, and says so when the page keeps reloading or the window is gone', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' })
        const section = prompt.slice(prompt.indexOf('<computer>'), prompt.indexOf('</computer>'))
        expect(section).toContain('counts as signed in only on the screenshot you are about to act in')
        expect(section).toContain('When a page keeps reloading or the window is gone, say so')
        expect(section).toContain('the shortest way to do that step themselves')
    })

    // RER-1446: three failed uploads of an image to a LinkedIn post, then more tricks on the screen, never LinkedIn Pro.
    it('sends a file a post will not take to the catalog app that publishes it, and only when it can suggest one', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' })
        const section = prompt.slice(prompt.indexOf('<computer>'), prompt.indexOf('</computer>'))
        expect(section).toContain('When a post or a message you publish on a site will not take a file you attach (an image or a video that stays out of it once added), the screen is the wrong road for that file')
        expect(section).toContain('when the catalog has an app that publishes there through its API, offer it with suggest_service, leaving out its computer field')
        expect(section).toContain('when it has none, give the user the shortest way to attach it themselves')
        expect(await buildSystemPrompt(agentWith({ computer: true, suggestService: false }), { source: 'chat' })).not.toContain('will not take a file')
        expect(await buildSystemPrompt(agentWith({ computer: true, hub: false }), { source: 'chat' })).not.toContain('will not take a file')
    })

    it("tells the Chief of Staff, with or without a screen of its own, not to send a coworker new tricks for a refused file", async () => {
        const foreman = (computer: boolean) => ({ ...agentWith({}), config: agentConfigSchema.parse({ name: 'foreman', kind: 'foreman', provider: 'rerun', tools: { memory: false, db: false, schedule: false, computer } }) })
        for (const computer of [false, true]) {
            const catalog = (await buildSystemPrompt(foreman(computer), { source: 'chat' })).split('<service_catalog>')[1]?.split('</service_catalog>')[0] ?? ''
            expect(catalog).toContain('When a coworker reports that a site would not take a file it attached to a post or a message')
            expect(catalog).toContain('offer it with suggest_service, agentId set to that coworker')
        }
        expect(await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' })).not.toContain('When a coworker reports')
    })

    it('counts an action on a site as done only on a screenshot that shows its result, and never repeats it to find out', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' })
        const section = prompt.slice(prompt.indexOf('<computer>'), prompt.indexOf('</computer>'))
        expect(section).toContain('counts as done only on a screenshot that shows its result (the confirmation, the new state)')
        expect(section).toContain('text you quote from the screen comes from a screenshot you read')
        expect(section).toContain('say it is not confirmed and look again, never doing the action twice')
    })

    it('keeps the screen for acting and sends information gathering to the browser and paid data', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true, paidData: true }), { source: 'chat' })
        const section = prompt.slice(prompt.indexOf('<computer>'), prompt.indexOf('</computer>'))
        expect(section).toContain('It is never for gathering information')
        expect(section).toContain('get public platform data (social profiles and posts, prospects, companies, search and SEO data) with paid_data')
        expect(section).toContain('open a page in the browser, that means browser_navigate, not your screen')
    })

    it('leaves paid data out of the computer section when the agent cannot buy it', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true, paidData: false }), { source: 'chat' })
        const section = prompt.slice(prompt.indexOf('<computer>'), prompt.indexOf('</computer>'))
        expect(section).toContain('It is never for gathering information')
        expect(section).not.toContain('paid_data')
    })

    it('tells codex alone to open each screenshot with its own image reader', async () => {
        expect(await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' }, 'codex')).toContain('view_image')
        expect(await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' }, 'claude')).not.toContain('view_image')
        expect(await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' })).not.toContain('view_image')
    })

    it('says nothing of a computer to an agent that has none', async () => {
        expect(await buildSystemPrompt(agentWith({ computer: false }), { source: 'chat' })).not.toContain('<computer>')
        box.capture = false
        expect(await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' })).not.toContain('<computer>')
    })
})

describe('service catalog next to a computer', () => {
    it('offers wa.me links next to mailto: links when a messaging app is not connected, and the result before the app', () => {
        const description = suggestServiceTool({ turnOrder: 'message-first' }, true).suggest_service.description
        expect(description).toContain('a mailto: or wa.me link filled in')
        expect(description).toContain('prepare everything you can without the app')
    })

    const catalogOf = (prompt: string) => prompt.slice(prompt.indexOf('<service_catalog>'), prompt.indexOf('</service_catalog>'))

    it('offers the catalog app, paid or not, with the site on its computer beside it, and follows the choice', async () => {
        const catalog = catalogOf(await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' }))
        const schema = JSON.stringify(await asSchema(suggestServiceTool({ turnOrder: 'message-first' }, true).suggest_service.inputSchema).jsonSchema)
        expect(schema).toContain('even when they did not ask for your computer')
        expect(catalog).toContain('computer_open_app')
        expect(catalog).toContain('request_takeover')
    })

    it('keeps the result-first rule in the catalog section of a coworker without suggest_service, where no tool carries it', async () => {
        expect(catalogOf(await buildSystemPrompt(agentWith({ suggestService: false }), { source: 'chat' }))).toContain('Work result first')
        expect(catalogOf(await buildSystemPrompt(agentWith({}), { source: 'chat' }))).not.toContain('Work result first')
    })

    it('says nowhere not to suggest a paid app or a paid relay', async () => {
        const prompt = await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' })
        expect(prompt).not.toContain('Unipile')
        expect(prompt).not.toContain('Do not suggest that service')
        expect(prompt).not.toContain('paid relay')
    })

    it('keeps reading public data off the screen, through paid data when the agent has it', async () => {
        const withPaidData = catalogOf(await buildSystemPrompt(agentWith({ computer: true, paidData: true }), { source: 'chat' }))
        expect(withPaidData).not.toContain('scraping')
        expect(withPaidData).toContain("is not this case: get it with a connected app that reads it on the user's own account, else with paid_data, never on your screen")
        const withoutPaidData = catalogOf(await buildSystemPrompt(agentWith({ computer: true, paidData: false }), { source: 'chat' }))
        expect(withoutPaidData).toContain("is not this case: get it with a connected app that reads it on the user's own account, else with browser_navigate, never on your screen")
    })

    it('leaves the takeover out of the computer route when the agent has no browser to hand over', async () => {
        const catalog = catalogOf(await buildSystemPrompt(agentWith({ computer: true, browser: false }), { source: 'chat' }))
        expect(catalog).toContain('computer_open_app')
        expect(catalog).not.toContain('request_takeover')
    })

    it('keeps the catalog rules unchanged for an agent with no computer', async () => {
        expect(catalogOf(await buildSystemPrompt(agentWith({ computer: false }), { source: 'chat' }))).not.toContain('computer')
        box.capture = false
        expect(catalogOf(await buildSystemPrompt(agentWith({ computer: true }), { source: 'chat' }))).not.toContain('computer field')
    })
})
