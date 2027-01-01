import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { isSharedDocsPage, losesInRewrite, rewriteDocs } from './docs'

const NORDLYS = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', supportEmail: 'help@nordlys.example' }
const WITHOUT_CHIEF = { chiefOfStaff: false }
const WITH_CHIEF = { chiefOfStaff: true }
const said = (text: string, brand: Brand = NORDLYS, reader = WITHOUT_CHIEF) => rewriteDocs(text, brand, reader)

vi.mock('./urls', () => ({ brandAppUrl: () => 'https://nordlys.rerun.work' }))

describe('a passage of the documentation under a brand', () => {
    it('names the brand, whatever the case, the ending and the edition', () => {
        expect(said('Rerun is an app. **Rerun** does it, with Rerun\'s own hub (RERUN).')).toBe("Nordlys is an app. **Nordlys** does it, with Nordlys's own hub (Nordlys).")
        expect(said('It runs on Rerun Cloud computers.')).toBe('It runs on Nordlys computers.')
        expect(said('On Rerun Cloud, the Vault opens later.')).toBe('The Vault opens later.')
        expect(said('On Rerun Cloud, **Leads** opens.')).toBe('**Leads** opens.')
        expect(said('A Rerun coworker', { ...NORDLYS, name: 'Aurora' })).toBe('An Aurora coworker')
    })

    it('keeps the verb a verb', () => {
        expect(said('You can rerun the task: it reruns at once. Reruns are free of memory.')).toBe('You can re-run the task: it re-runs at once. Re-runs are free of memory.')
    })

    it('keeps the words of a link and drops its address', () => {
        expect(said('See [Vault](/vault#add) and [the docs](https://docs.rerun.build/brain), or [Skills](#skills).')).toBe('See Vault and the docs, or Skills.')
        expect(said('Read [their page](https://www.composio.dev).')).toBe('Read [their page](https://www.composio.dev).')
        expect(said('[![A shot of Rerun](/images/a.webp)](/images/a.webp)\nText.')).toBe('Text.')
        expect(said('Download it from rerun.build/download today. It is light.')).toBe('It is light.')
    })

    it('leads into the app of the brand', () => {
        expect(said('In [the Rerun app](https://app.rerun.build), click the pill.')).toBe('In [the Nordlys app](https://nordlys.rerun.work), click the pill.')
        const code = ['```bash', 'claude mcp add --transport http rerun https://app.rerun.build/api/mcp/account', 'export RERUN_MCP_KEY="rk"', '```'].join('\n')
        expect(said(code)).toBe(['```bash', 'claude mcp add --transport http nordlys https://nordlys.rerun.work/api/mcp/account', 'export MCP_KEY="rk"', '```'].join('\n'))
    })

    it('never sells, nor sends to Rerun', () => {
        for (const line of ['Pro costs \\$29 a month.', 'Pro costs $29 a month.', 'The free trial lasts 5 days.', '| **Plan** | See [billing](/billing#plans) |', '> On a self-hosted install, set the key.', '**Ask.** Click **Request an app**.', 'Get the iPhone app.', 'A slot to add is bought there through the App Store or Google Play.']) expect(said(line), line).toBe('')
    })

    it('says nothing of the Chief of Staff to a workspace its organization gave none', () => {
        expect(said('Ask the Chief of Staff to do it. Coworkers run on the machine.')).toBe('Coworkers run on the machine.')
        expect(said('- **Chief of Staff.** It runs the workspace.\n- **Coworkers.** They do the work.')).toBe('- **Coworkers.** They do the work.')
    })

    it('speaks of the Chief of Staff to a workspace that has one', () => {
        expect(said('Ask the Chief of Staff to do it. Coworkers run on the machine.', NORDLYS, WITH_CHIEF)).toBe('Ask the Chief of Staff to do it. Coworkers run on the machine.')
        expect(isSharedDocsPage('https://docs.rerun.build/chief-of-staff', WITH_CHIEF)).toBe(true)
        expect(isSharedDocsPage('https://docs.rerun.build/chief-of-staff', WITHOUT_CHIEF)).toBe(false)
    })

    it('names the phone app only to who reads in it', () => {
        expect(said('Open the iPhone app.')).toBe('')
        expect(rewriteDocs('Open the iPhone app.', NORDLYS, { ...WITH_CHIEF, mobileApp: true })).toBe('Open the iPhone app.')
        expect(rewriteDocs('Open the desktop app.', NORDLYS, { ...WITH_CHIEF, mobileApp: true })).toBe('')
    })

    it('leaves coworkers in Teams out, which no organization is offered, and keeps the other apps', () => {
        expect(said('It joins neither [Slack](/agents/slack), [Microsoft Teams](/agents/teams) nor [Telegram](/agents/telegram).')).toBe('It joins neither Slack nor Telegram.')
        expect(said('A LinkedIn message, a Slack, Teams or Telegram mention.')).toBe('A LinkedIn message, a Slack or Telegram mention.')
        expect(said('It joins Slack. [Microsoft Teams](/agents/teams) puts it in your Teams.')).toBe('It joins Slack.')
        expect(isSharedDocsPage('https://docs.rerun.build/agents/teams', WITH_CHIEF)).toBe(false)
        expect(isSharedDocsPage('https://docs.rerun.build/agents/slack', WITH_CHIEF)).toBe(true)
    })

    it('tells a renaming from a loss', () => {
        expect(losesInRewrite('Rerun reads your Drive. It is quick.', NORDLYS, WITH_CHIEF)).toBe(false)
        expect(losesInRewrite('It reads your Drive. Pro costs $29 a month.', NORDLYS, WITH_CHIEF)).toBe(true)
        expect(losesInRewrite('Ask the Chief of Staff.', NORDLYS, WITHOUT_CHIEF)).toBe(true)
    })

    it('answers help with the support of the organization', () => {
        expect(said('Write to [help@rerun.build](mailto:help@rerun.build) and we restore it.')).toBe('Write to help@nordlys.example and we restore it.')
        expect(said('Publishing is decided by the Rerun team.')).toBe('Publishing is decided by support (help@nordlys.example).')
        expect(said('Ask on [Discord](https://discord.gg/rerun).')).toBe('Ask at help@nordlys.example.')
        expect(said('You can join our Discord.')).not.toMatch(/joat/)
        const noSupport = { ...NORDLYS, supportEmail: null }
        for (const line of ['Write to help@rerun.build.', 'Ask on Discord.', 'Ask the Rerun team.']) expect(said(line, noSupport), line).not.toMatch(/rerun|discord/i)
    })

    it('keeps or drops a block of code whole', () => {
        expect(said('Before.\n\n```json\n{ "name": "rerun", "ok": true }\n```\n\nAfter.')).toBe('Before.\n\n```json\n{ "name": "nordlys", "ok": true }\n```\n\nAfter.')
        expect(said('Before.\n\n```bash\ndocker pull ghcr.io/rerun-build/rerun-engine\nls\n```\n\nAfter.')).toBe('Before.\n\nAfter.')
        expect(said('One of `rerun`, `anthropic`, `claude`.')).toBe('One of `anthropic`, `claude`.')
    })
})

const DOCS = path.resolve(__dirname, '../../../docs')
const pages = readdirSync(DOCS, { recursive: true, encoding: 'utf8' })
    .filter(file => file.endsWith('.mdx') && !file.startsWith('snippets'))
    .map(file => ({ file, url: `https://docs.rerun.build/${file.replace(/\.mdx$/, '')}` }))

describe('the documentation as it is today', () => {
    const shared = pages.filter(page => isSharedDocsPage(page.url, WITHOUT_CHIEF))

    it('leaves what Rerun sells, hosts and ships out', () => {
        const urls = shared.map(page => new URL(page.url).pathname)
        expect(urls).toEqual(expect.arrayContaining(['/agents/apps', '/vault', '/brain', '/concepts', '/teams', '/templates/install', '/api/connect']))
        expect(urls.filter(url => /billing|self-host|selling|expert|quickstart|index|desktop|iphone|computers|chief-of-staff|create$/.test(url))).toEqual([])
    })

    it.each(shared.map(page => page.file))('%s says nothing of Rerun, and still says something', file => {
        const source = readFileSync(path.join(DOCS, file), 'utf8').replace(/^---[\s\S]*?^---/m, '')
        const text = said(source)
        expect(text.replace(/nordlys\.rerun\.work/g, '').match(/.{0,40}(?:rerun|discord|chief of staff|\$\d).{0,40}/gi) ?? []).toEqual([])
        expect(text.length).toBeGreaterThan(source.length / 3)
    })

    // The meetings page names the provider of a call, not a place a coworker joins.
    it.each(shared.map(page => page.file).filter(file => file !== 'agents/meetings.mdx'))('%s offers no coworker in Teams', file => {
        const source = readFileSync(path.join(DOCS, file), 'utf8').replace(/^---[\s\S]*?^---/m, '')
        expect(said(source, NORDLYS, WITH_CHIEF).match(/.{0,40}(?:Microsoft Teams|Slack, Teams|in Teams|your Teams).{0,40}/g) ?? []).toEqual([])
    })

    it("tells a workspace with a Chief of Staff about it, without a word of Rerun", () => {
        const source = readFileSync(path.join(DOCS, 'chief-of-staff.mdx'), 'utf8').replace(/^---[\s\S]*?^---/m, '')
        const text = said(source, NORDLYS, WITH_CHIEF)
        expect(text).toMatch(/Chief of Staff/)
        expect(text.replace(/nordlys\.rerun\.work/g, '').match(/.{0,40}(?:rerun|discord|\$\d).{0,40}/gi) ?? []).toEqual([])
    })
})
