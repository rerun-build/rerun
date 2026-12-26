import { existsSync } from 'node:fs'
import { brainDbPath } from '../config/paths.js'
import { EVERY_PAGE, type BrainPageReader, type BrainPageSummary } from '@rerun/contracts'
import { agentSpaceId } from './boxes.js'
import { listFileMeta } from './files.js'
import { hiddenSlugs, listPageFiles, readablePages } from './pages.js'
import { countOpenProposals } from './proposals.js'

const CARD_LINES = 12
const MAX_INDEX_PAGES = 80
const MAX_INDEX_CHARS = 4000
// A shop's product pages share one line, so they never push the identity pages out of the index.
const MAX_PRODUCT_LINE_CHARS = 1500
const MAX_BOX_FILES = 20

// The foreman is the one place the brain is written from a conversation, and its note only says so. The
// rules of reading and writing it are in the brain_ tools, and the index says what an unconfirmed section
// means only when one is there.
export const FOREMAN_BRAIN_NOTE =
    'You keep the company brain with the person you are talking to: the coworkers only propose changes to it, you write the ones the user gives you, asks for or confirms (brain_write), and settle theirs once the user decided (brain_proposals, brain_decide).'

const EMPTY = 'The company brain is still empty.'
export const EMPTY_FOR_AGENTS = `${EMPTY} Before you ask the user what the company does or sells, ask the coworkers of the workspace who may already know (call_agent): one that worked on its website or its marketing has usually read it.`
// A coworker asked by another one passing the question on is how an empty brain turned into a loop
// of coworkers asking each other (649 sessions in 7 minutes on one trial).
export const EMPTY_WHEN_CALLED = `${EMPTY} Another coworker is asking you: answer it from what you already hold, even if that is nothing, and never pass its question on to another coworker.`

function cardExcerpt(content: string): string {
    return content
        .split('\n')
        .map(l => l.trimEnd())
        .filter(l => l.trim().length > 0)
        .slice(0, CARD_LINES)
        .join('\n')
}

// Lives in the state of the workspace rather than in the per-turn recall: it changes when a person
// accepts something, not on every message, so the conversation carries it again only then.
// `reader`: the pages the run may read (reader.ts), the others left out as if they did not exist.
export async function buildBrainSection(calledByCoworker = false, agentId: string | null = null, reader: BrainPageReader = EVERY_PAGE): Promise<string> {
    const spaceId = agentId ? await agentSpaceId(agentId) : null
    return (await brainIndex(calledByCoworker ? EMPTY_WHEN_CALLED : EMPTY_FOR_AGENTS, spaceId, true, reader)).join('\n\n')
}

export async function buildForemanBrainSection(reader: BrainPageReader = EVERY_PAGE): Promise<string> {
    const parts = [FOREMAN_BRAIN_NOTE, ...(await brainIndex(EMPTY, null, true, reader))]
    const waiting = existsSync(brainDbPath()) ? await countOpenProposals(await hiddenSlugs(reader)) : 0
    if (waiting > 0) parts.push(`Changes proposed by the coworkers, waiting for review: ${waiting} (brain_proposals). Mention them when they bear on what the user is doing.`)
    return parts.join('\n\n')
}

const tagSuffix = (tags: string[]) => (tags.length ? ` ${tags.map(tag => `#${tag}`).join(' ')}` : '')

const UNCONFIRMED_SECTIONS_NOTE =
    'A section marked unconfirmed was imported from the public web and nobody at the company confirmed it: a starting point, not a fact. When what you deliver rests on one saying who the company sells to, how it speaks or what it aims for, deliver anyway and open your answer with one line naming that assumption and its source (e.g. "I targeted recruiters, as your LinkedIn page says. Tell me if you sell to someone else."); never hold the work back to ask first.'

async function brainIndex(empty: string, spaceId: string | null = null, explainUnconfirmed = false, reader: BrainPageReader = EVERY_PAGE): Promise<string[]> {
    if (!existsSync(brainDbPath())) return [empty]
    const [pages, allFiles] = await Promise.all([readablePages(reader), listPageFiles()])
    const readable = new Set(pages.map(page => page.slug))
    const files = allFiles.filter(file => readable.has(file.slug))
    if (pages.length === 0) return [empty]
    const unconfirmed = new Map(files.map(file => [file.slug, file.unconfirmed]))
    const company = files.find(file => file.slug === 'company')

    const parts: string[] = []
    if (explainUnconfirmed && files.some(file => file.unconfirmed.length > 0)) parts.push(UNCONFIRMED_SECTIONS_NOTE)
    if (company?.content) {
        const unconfirmedLine = company.unconfirmed.length ? `\nUnconfirmed: ${company.unconfirmed.join(', ')}` : ''
        parts.push(`Company card (brain_read "company" for the rest):\n${cardExcerpt(company.content)}${unconfirmedLine}`)
    }

    const products = pages.filter(page => page.type === 'product')
    const others = pages.filter(page => page.type !== 'product')
    const inBox = (page: BrainPageSummary) => spaceId !== null && page.spaceId === spaceId
    const own = others.filter(inBox)
    const rest = others.filter(page => !inBox(page))

    let chars = 0
    const indexLines = (list: BrainPageSummary[], room: number): string[] => {
        const lines: string[] = []
        for (const page of list.slice(0, room)) {
            const headings = unconfirmed.get(page.slug) ?? []
            const line = `- [[${page.slug}]] ${page.title} (${page.type}${headings.length ? `, unconfirmed: ${headings.join(', ')}` : ''})${tagSuffix(page.tags)}`
            if (chars + line.length > MAX_INDEX_CHARS) break
            lines.push(line)
            chars += line.length + 1
        }
        return lines
    }

    const ownLines = indexLines(own, MAX_INDEX_PAGES)
    const restLines = indexLines(rest, MAX_INDEX_PAGES - ownLines.length)
    const more = others.length - ownLines.length - restLines.length
    if (products.length) restLines.push(productLine(products))
    if (ownLines.length) parts.push(`Filed under your Box, read these first:\n${ownLines.join('\n')}`)
    parts.push(`${ownLines.length ? 'Other pages' : 'Pages'}:\n${restLines.join('\n')}${more > 0 ? `\n... and ${more} more, find them with brain_search.` : ''}`)

    if (spaceId) {
        const boxFiles = (await listFileMeta()).filter(file => file.spaceId === spaceId)
        if (boxFiles.length) {
            const lines = boxFiles.slice(0, MAX_BOX_FILES).map(file => `- shared:${file.path}${tagSuffix(file.tags)}`)
            const moreFiles = boxFiles.length - lines.length
            parts.push(`Files of the shared folder filed under your Box:\n${lines.join('\n')}${moreFiles > 0 ? `\n... and ${moreFiles} more.` : ''}`)
        }
    }
    return parts
}

function productLine(products: { slug: string; title: string }[]): string {
    const links: string[] = []
    let chars = 0
    for (const product of products) {
        const link = `[[${product.slug}]] ${product.title}`
        if (chars + link.length > MAX_PRODUCT_LINE_CHARS) break
        links.push(link)
        chars += link.length + 2
    }
    const more = products.length - links.length
    return `- Products (${products.length}): ${links.join(', ')}${more > 0 ? `, and ${more} more, find them with brain_search` : ''}`
}
