import { RERUN_BRAND } from '@rerun/contracts'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { findHelpArticle, HELP_CENTER_GROUPS, helpCenterContent, helpCenterIndex, isHelpPage, searchHelp } from './help-center'

vi.mock('./urls', () => ({ brandAppUrl: () => 'https://help.nordlys.example' }))

const NORDLYS = { ...RERUN_BRAND, organizationId: 'org', name: 'Nordlys', supportEmail: 'help@nordlys.example' }
const WITHOUT_CHIEF = { chiefOfStaff: false }
const WITH_CHIEF = { chiefOfStaff: true }

const BODIES: Record<string, string> = {
    '/brain': [
        'What every coworker of your workspace knows about your company.',
        '',
        'Rerun keeps the Brain on your machine. See [Vault](/vault#add) and [the docs](https://docs.rerun.build/agents/skills). Pay it on [Billing](/billing).',
        '',
        'Read [a run](/api/tools/runs#get_run) or [a page to come](/agents/written-tomorrow).',
        '',
        '> [tab] Pages',
        '> [!NOTE]',
        '> Press <kbd>⌘</kbd><kbd>K</kbd> to search.',
        '',
        '## Open the Brain',
        '',
        'Click the pill. Questions go to help@rerun.build.',
        '',
        '## Plans',
        '',
        'The Pro plan costs $20 a month.',
    ].join('\n'),
    '/api/tools/runs': ['Talk to a coworker.', '', '## send_message', '', 'Sends a message to a coworker and waits for its answer.'].join('\n'),
}

type NavNode = string | { tab?: string; group?: string; groups?: NavNode[]; pages?: NavNode[] }
const NAVIGATION = (JSON.parse(readFileSync(path.resolve(__dirname, '../../../docs/docs.json'), 'utf8')) as { navigation: { tabs: NavNode[] } }).navigation.tabs

const navigationPaths = (nodes: NavNode[]): string[] => nodes.flatMap(node => (typeof node === 'string' ? [`/${node}`] : navigationPaths([...(node.groups ?? []), ...(node.pages ?? [])])))

// Where each group of the help center sits in the documentation's navigation: a tab, or one group of it.
const DOCS_GROUPS = { start: ['Documentation', 'Get started'], workspace: ['Documentation', 'Your workspace'], coworkers: ['Documentation', 'Build a coworker'], templates: ['Templates'], api: ['API'] } as const

function docsGroupPages([tab, group]: readonly string[]): string[] {
    const groups = (NAVIGATION.find(node => typeof node !== 'string' && node.tab === tab) as { groups: NavNode[] }).groups
    return navigationPaths(group ? groups.filter(node => typeof node !== 'string' && node.group === group) : groups)
}

// One page of the export per page of the documentation's own navigation, as Mintlify writes it.
const ALL_PAGES = navigationPaths(NAVIGATION)
const EXPORT = ALL_PAGES.map(path => `# Page ${path}\nSource: https://docs.rerun.build${path}\n\n${BODIES[path] ?? `About ${path}.\n\nMore about it, in your workspace.`}\n`).join('\n')

const slugs = (reader = WITHOUT_CHIEF) => helpCenterContent(EXPORT, NORDLYS, reader).groups.flatMap(group => group.articles.map(article => `/${article.slug}`))

describe('the help center of an organization', () => {
    it.each(HELP_CENTER_GROUPS.map(group => [group.key, group.pages] as const))('lists the shared pages of %s as the documentation orders them', (key, pages) => {
        expect(pages).toEqual(docsGroupPages(DOCS_GROUPS[key]).filter(page => isHelpPage(page, WITH_CHIEF)))
    })

    it('holds every shared page of the documentation, without the Organization API', () => {
        expect(slugs()).toEqual(ALL_PAGES.filter(page => isHelpPage(page, WITHOUT_CHIEF)))
        expect(slugs().some(path => path.startsWith('/api/organization'))).toBe(false)
        expect(slugs()).toEqual(expect.arrayContaining(['/concepts', '/brain', '/agents/skills', '/templates/install', '/api/connect']))
    })

    it('shows the Chief of Staff only to an organization that gives one', () => {
        expect(slugs()).not.toContain('/chief-of-staff')
        expect(slugs(WITH_CHIEF)).toContain('/chief-of-staff')
    })

    it('puts the groups in the order of the documentation', () => {
        expect(helpCenterContent(EXPORT, NORDLYS, WITHOUT_CHIEF).groups.map(group => group.key)).toEqual(['start', 'workspace', 'coworkers', 'templates', 'api'])
    })

    it('reads an article under the brand, its links to other articles kept in the help center', () => {
        const content = helpCenterContent(EXPORT, NORDLYS, WITHOUT_CHIEF)
        const found = findHelpArticle(content, 'brain', '/help')
        expect(found?.groupKey).toBe('workspace')
        expect(found?.article.description).toBe('What every coworker of your workspace knows about your company.')
        const markdown = found?.article.markdown ?? ''
        expect(markdown).toContain('[Vault](/help/vault#add)')
        expect(markdown).toContain('[the docs](/help/agents/skills)')
        expect(markdown).toContain('[a run](/help/api/tools/runs#get-run)')
        expect(markdown).toContain('a page to come')
        expect(markdown).not.toContain('written-tomorrow')
        expect(markdown).toContain('**Pages**')
        expect(markdown).toContain('`⌘\u00a0K`')
        expect(markdown).toContain('help@nordlys.example')
        expect(markdown).not.toMatch(/rerun|\$\d|billing|\[!NOTE\]|<kbd>/i)
        expect(markdown).not.toContain('## Plans')
    })

    it('reads the asides of the documentation in place, and a name with an underscore whole', () => {
        const read = (body: string) => {
            const content = helpCenterContent(EXPORT.replace(BODIES['/brain'], `About it.\n\n${body}`), NORDLYS, WITHOUT_CHIEF)
            return { content, markdown: findHelpArticle(content, 'brain', '/help')?.article.markdown }
        }
        expect(read('Before\n\n> [card] Active  \n>\n> It runs.\n\n> [step]').markdown).toBe('Before\n\n> **Active**\n>\n> It runs.\n\n>')
        expect(read('Before\n\n\n> [!WARNING]\n> Mind this.\n\nAfter').markdown).toBe('Before\n>\n> Mind this.\n\nAfter')
        expect(searchHelp(read('## __Call__ run_now\n\nText.').content, 'run_now', '/help')[0]).toMatchObject({ title: 'Call run_now' })
    })

    it('sends the browser the titles alone', () => {
        const index = helpCenterIndex(helpCenterContent(EXPORT, NORDLYS, WITHOUT_CHIEF))
        expect(JSON.stringify(index)).not.toContain('Open the Brain')
        expect(index.groups[1].articles[0]).toEqual({ slug: 'brain', title: 'Page /brain', description: 'What every coworker of your workspace knows about your company.' })
    })

    it('finds a section of an article at its address in the help center', () => {
        const content = helpCenterContent(EXPORT, NORDLYS, WITHOUT_CHIEF)
        expect(searchHelp(content, 'open brain', '/help')[0]).toMatchObject({ title: 'Open the Brain', page: 'Page /brain', href: '/help/brain#open-the-brain' })
        expect(searchHelp(content, 'send message', '/help')[0]).toMatchObject({ title: 'send_message', page: 'Page /api/tools/runs', href: '/help/api/tools/runs#send-message' })
        expect(searchHelp(content, 'b', '/help')).toEqual([])
        expect(findHelpArticle(content, 'billing', '/help')).toBeNull()
    })
})
