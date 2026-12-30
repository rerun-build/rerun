import { isSharedDocsPage, rewriteDocs, type DocsReader } from '@/lib/brand/docs'
import { docsAnchor, parseDocsPages, rankDocsSections, type DocsSection } from '@/lib/foreman/search-docs'
import type { Brand } from '@rerun/contracts'

// The groups of the help center, in the order of the documentation's own navigation
// (`apps/docs/docs.json`, which `help-center.test.ts` holds this list to). Only the pages
// `isSharedDocsPage` lets through are shown.
export const HELP_CENTER_GROUPS = [
    { key: 'start', pages: ['/concepts'] },
    { key: 'workspace', pages: ['/chief-of-staff', '/brain', '/vault', '/teams'] },
    {
        key: 'coworkers',
        pages: ['/agents/configure', '/agents/skills', '/agents/apps', '/agents/add-ons', '/agents/slack', '/agents/telegram', '/agents/email', '/agents/meetings', '/agents/automations', '/agents/human-in-the-loop', '/agents/data'],
    },
    { key: 'templates', pages: ['/templates/install'] },
    {
        key: 'api',
        pages: [
            '/api/introduction',
            '/api/authentication',
            '/api/connect',
            '/api/protocol',
            '/api/tools/agents',
            '/api/tools/skills',
            '/api/tools/memory-and-files',
            '/api/tools/brain',
            '/api/tools/schedules',
            '/api/tools/triggers',
            '/api/tools/runs',
            '/api/tools/conversations',
            '/api/tools/databases',
            '/api/tools/connectors',
            '/api/tools/vault',
            '/api/tools/published-pages',
            '/api/tools/sharing',
            '/api/tools/template-library',
            '/api/webhooks',
            '/api/outgoing-webhooks',
            '/api/voice-calls',
            '/api/limits',
        ],
    },
] as const

export type HelpGroupKey = (typeof HELP_CENTER_GROUPS)[number]['key']

export type HelpArticleSummary = { slug: string; title: string; description: string }
export type HelpArticle = HelpArticleSummary & { markdown: string }
type HelpGroup ={ key: HelpGroupKey; articles: HelpArticle[] }
export type HelpCenterContent = { groups: HelpGroup[]; sections: DocsSection[] }

// What the browser receives: the titles of every article, and the body of the open one alone.
export type HelpIndex = { groups: { key: HelpGroupKey; articles: HelpArticleSummary[] }[] }
export type HelpSearchHit = { title: string; page: string | null; href: string; snippet: string }

// A link to another page of the help center, kept through `rewriteDocs` (which drops every address of
// Rerun, a relative one included) and turned into the help center's own address once rewritten.
const HELP_LINK = 'help/'

const DOCS_HOST = /^https?:\/\/docs\.rerun\.build/i
const SEARCH_LIMIT = 6
const SNIPPET_CHARS = 160

const pathOf = (url: string): string => (URL.canParse(url) ? new URL(url).pathname : url).replace(/\/$/, '') || '/'

// The Organization API is the agency's own, never its clients'.
export const isHelpPage = (path: string, reader: DocsReader): boolean => isSharedDocsPage(path, reader) && !path.startsWith('/api/organization')

// Mintlify writes its components as asides (`> [tab] Title`, `> [!NOTE]`) and its keys as `<kbd>`:
// the help center reads them as an aside and a shortcut as one piece of code.
function fromMintlify(markdown: string): string {
    return markdown
        .replace(/^([^\S\r\n]*>\s*)\[(?:tab|card|accordion|step|note|tip|info|warning|check)\](?:\s*(\S.*)|\s*)$/gim, (_line, quote: string, title?: string) => (title ? `${quote}**${title.trim()}**` : quote.trimEnd()))
        // The blank lines above a callout go, so two asides in a row stay one block.
        .replace(/(?<!\s)\s+(?=>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$)/gim, gap => (gap.includes('\n') ? gap.slice(0, gap.indexOf('\n') + 1) : gap))
        .replace(/^[^\S\r\n]*>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/gim, '>')
        .replace(/<\/kbd>\s*<kbd>/g, '\u00a0')
        .replace(/<kbd>([^<]*)<\/kbd>/g, '`$1`')
        .replace(/<video[^>]*>(?:[\s\S]*?<\/video>)?/g, '')
}

// Only a page that is an article keeps its link; any other is left to `rewriteDocs`, which keeps its
// words. Its anchor is Mintlify's (`#get_run`): the article's headings carry `docsAnchor`'s.
export function keepHelpLinks(markdown: string, currentPath: string, articles: ReadonlySet<string>): string {
    return markdown.replace(/\]\(((?:https?:\/\/docs\.rerun\.build)?\/[^)\s#]*|)(?:#([^)\s]*))?\)/gi, (link, target: string, hash: string | undefined) => {
        const path = target ? pathOf(target.replace(DOCS_HOST, '')) : currentPath
        return articles.has(path) ? `](${HELP_LINK}${path.slice(1)}${hash ? `#${docsAnchor(hash)}` : ''})` : link
    })
}

// The links `keepHelpLinks` kept, at the help center's address.
export const openHelpLinks = (markdown: string, basePath: string): string => markdown.replaceAll(`](${HELP_LINK}`, `](${basePath}/`)

// The pages of the documentation an organization's help center may show.
export const helpArticlePaths = (reader: DocsReader): Set<string> => new Set<string>(HELP_CENTER_GROUPS.flatMap(group => group.pages.filter(path => isHelpPage(path, reader))))

// Emphasis goes, the underscores inside a name (`send_message`) stay.
const plainHeading = (heading: string): string =>
    heading
        .replace(/[*`]/g, '')
        .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '')
        .trim()

function snippetOf(text: string): string {
    if (text.length <= SNIPPET_CHARS) return text
    const cut = text.slice(0, SNIPPET_CHARS)
    return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : SNIPPET_CHARS).replace(/(?<![\s.,;:])[\s.,;:]+$/, '')}…`
}

const plainText = (markdown: string): string =>
    markdown
        .replace(/^#+ .*$/gm, '')
        .replace(/```[\s\S]*?```/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[*_`>|#-]/g, '')
        .replace(/\s+/g, ' ')
        .trim()

// A heading whose whole section the rewrite took out (what it said of prices, of Rerun) goes with it.
function withoutEmptySections(markdown: string): string {
    const blocks = markdown.split(/^(?=#{2,3} )/m)
    return blocks
        .filter((block, index) => {
            const [heading, ...rest] = block.split('\n')
            if (!/^#{2,3} /.test(heading) || rest.join('\n').trim()) return true
            const next = blocks[index + 1]
            return heading.startsWith('## ') && next?.startsWith('### ')
        })
        .join('')
        .trim()
}

function splitDescription(body: string): { description: string; rest: string } {
    const trimmed = body.trim()
    const end = trimmed.search(/\n\s*\n/)
    if (end === -1) return { description: trimmed, rest: '' }
    return { description: trimmed.slice(0, end).trim(), rest: trimmed.slice(end).trim() }
}

function sectionsOf(article: HelpArticle): DocsSection[] {
    const headings = [...article.markdown.matchAll(/^## (.+)$/gm)]
    const intro = article.markdown.slice(0, headings[0]?.index ?? article.markdown.length).trim()
    const url = `${HELP_LINK}${article.slug}`
    return [
        { page: article.title, heading: null, url, body: `${article.description}\n\n${intro}`.trim() },
        ...headings.map((heading, index) => ({
            page: article.title,
            heading: plainHeading(heading[1]),
            url: `${url}#${docsAnchor(plainHeading(heading[1]))}`,
            body: article.markdown.slice(heading.index ?? 0, headings[index + 1]?.index ?? article.markdown.length).trim(),
        })),
    ]
}

const searchHitHref = (url: string, basePath: string): string => `${basePath}/${url.slice(HELP_LINK.length)}`

// The help center of an organization, made from the documentation export (`llms-full.txt`) at the
// moment it is read: each shared page rewritten for its clients, in the groups of the documentation.
export function helpCenterContent(llmsFull: string, brand: Brand, reader: DocsReader): HelpCenterContent {
    const pages = new Map(parseDocsPages(llmsFull).map(page => [pathOf(page.url), page]))
    const articlePaths = new Set([...helpArticlePaths(reader)].filter(path => pages.has(path)))

    const groups = HELP_CENTER_GROUPS.map(group => ({
        key: group.key,
        articles: group.pages.flatMap(path => {
            const page = pages.get(path)
            if (!page || !articlePaths.has(path)) return []
            const { description, rest } = splitDescription(fromMintlify(page.body))
            const markdown = withoutEmptySections(rewriteDocs(keepHelpLinks(rest, path, articlePaths), brand, reader))
            const title = rewriteDocs(page.title, brand, reader)
            if (!title || !markdown) return []
            return [{ slug: path.slice(1), title, description: rewriteDocs(description, brand, reader), markdown }]
        }),
    })).filter(group => group.articles.length > 0)

    return { groups, sections: groups.flatMap(group => group.articles.flatMap(sectionsOf)) }
}

export function helpCenterIndex(content: HelpCenterContent): HelpIndex {
    return { groups: content.groups.map(group => ({ key: group.key, articles: group.articles.map(({ slug, title, description }) => ({ slug, title, description })) })) }
}

// The article as the page draws it: its links to other articles lead to the help center's address.
export function findHelpArticle(content: HelpCenterContent, slug: string, basePath: string): { article: HelpArticle; groupKey: HelpGroupKey } | null {
    for (const group of content.groups) {
        const article = group.articles.find(item => item.slug === slug)
        if (article) return { article: { ...article, markdown: openHelpLinks(article.markdown, basePath) }, groupKey: group.key }
    }
    return null
}

export function searchHelp(content: HelpCenterContent, query: string, basePath: string): HelpSearchHit[] {
    if (query.trim().length < 2) return []
    return rankDocsSections(content.sections, query, SEARCH_LIMIT).map(section => ({
        title: section.heading ?? section.page,
        page: section.heading ? section.page : null,
        href: searchHitHref(section.url, basePath),
        snippet: snippetOf(plainText(section.body)),
    }))
}
