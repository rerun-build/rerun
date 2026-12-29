import { mergeAttributes, Node, nodeInputRule, type InputRuleMatch } from '@tiptap/core'
import type { MarkdownNodeSpec } from 'tiptap-markdown'

import { escapeHtml } from '@/lib/escape-html'

export type WikilinkAttrs = { target: string; label: string | null }

type WikilinkOptions = {
    titleOf: (slug: string) => string | undefined
    onOpen: (slug: string) => void
}

type InlineState = { src: string; pos: number; push: (type: string, tag: string, nesting: number) => { meta: unknown } }
// An ordered list that starts past 1 keeps its start as a number.
type Token = { content: string; attrs: [string, string | number][] | null; children: Token[] | null }
type CoreState = { src: string; tokens: Token[] }
type MarkdownIt = {
    core: { ruler: { after: (name: string, rule: string, fn: (state: CoreState) => void) => void; push: (rule: string, fn: (state: CoreState) => void) => void } }
    inline: { ruler: { before: (name: string, rule: string, fn: (state: InlineState, silent: boolean) => boolean) => void } }
    renderer: { rules: Record<string, (tokens: { meta: WikilinkAttrs }[], index: number) => string> }
}

const LINK_PIPE = '\uE000'
const LINK_ESCAPED_PIPE = '\uE001'

const WIKILINK_AT_START = /^\[\[([^\]|\uE000\uE001\n]+)(?:[|\uE000\uE001]([^\]\n]*))?\]\]/
const WIKILINK = /\[\[([^\]|\n]+)(?:\|([^\]\n]*))?\]\]/y
const ANY_WIKILINK = /\[\[[^\]\n]*\]\]/y

function nextIndexOf(text: string, char: string): (from: number) => number {
    let found = -1
    return from => {
        if (found < from) {
            const at = text.indexOf(char, from)
            found = at === -1 ? Infinity : at
        }
        return found
    }
}

// Every `[[` reads up to the first `]` or line break: when the one in front fails there, so does every
// `[[` before that stop, and the search resumes after it rather than at the next `[`.
function* linksIn(text: string, link: RegExp): Generator<RegExpExecArray> {
    const nextBracket = nextIndexOf(text, ']')
    const nextBreak = nextIndexOf(text, '\n')
    let open = text.indexOf('[[')
    while (open !== -1) {
        link.lastIndex = open
        const match = link.exec(text)
        if (match) {
            yield match
            open = text.indexOf('[[', open + match[0].length)
            continue
        }
        const stop = Math.min(nextBracket(open + 2), nextBreak(open + 2))
        if (stop === Infinity) return
        open = text.indexOf('[[', text.startsWith(']]', stop) ? open + 1 : stop + 1)
    }
}

export const wikilinks = (text: string) => linksIn(text, WIKILINK)

// The link the text before the cursor ends on, once its `]]` is typed.
export function typedWikilink(text: string): InputRuleMatch | null {
    if (!text.endsWith(']]')) return null
    let last: RegExpExecArray | undefined
    for (const match of wikilinks(text)) last = match
    if (!last || last.index + last[0].length !== text.length) return null
    return { index: last.index, text: last[0], replaceWith: last[1], data: { label: last[2] } }
}

// A table splits its rows on `|` before any link is read, so the `|` of a `[[slug|label]]` (and the
// `\|` Obsidian writes in a table) is set aside, then given back to whatever did not read it as a link.
export function hideLinkPipes(markdown: string): string {
    let hidden = ''
    let cursor = 0
    for (const link of linksIn(markdown, ANY_WIKILINK)) {
        hidden += markdown.slice(cursor, link.index) + link[0].replace(/\\?\|/g, pipe => (pipe === '|' ? LINK_PIPE : LINK_ESCAPED_PIPE))
        cursor = link.index + link[0].length
    }
    return hidden + markdown.slice(cursor)
}

export const showLinkPipes = (text: string) => text.replace(/[\uE000\uE001]/g, pipe => (pipe === LINK_PIPE ? '|' : '\\|'))

function showTokenPipes(tokens: Token[] | null) {
    for (const token of tokens ?? []) {
        token.content = showLinkPipes(token.content)
        token.attrs?.forEach(attr => {
            if (typeof attr[1] === 'string') attr[1] = showLinkPipes(attr[1])
        })
        showTokenPipes(token.children)
    }
}

// `[[slug#heading]]` still points at the page `slug`, as the engine reads it.
export const wikilinkSlug = (target: string) => target.split('#')[0].trim().toLowerCase()

const wikilinkMarkdown = ({ target, label }: WikilinkAttrs) => `[[${target}${label ? `|${label}` : ''}]]`

// tiptap-markdown runs every setup on each parse, against the same markdown-it instance.
const installed = new WeakSet<object>()

function installWikilinkRule(md: MarkdownIt) {
    if (installed.has(md)) return
    installed.add(md)
    md.core.ruler.after('normalize', 'wikilinkPipes', state => {
        state.src = hideLinkPipes(state.src)
    })
    md.core.ruler.push('wikilinkPipesBack', state => showTokenPipes(state.tokens))
    md.inline.ruler.before('link', 'wikilink', (state, silent) => {
        if (!state.src.startsWith('[[', state.pos)) return false
        const match = WIKILINK_AT_START.exec(state.src.slice(state.pos))
        if (!match) return false
        if (!silent) state.push('wikilink', '', 0).meta = { target: showLinkPipes(match[1]).trim(), label: showLinkPipes(match[2] ?? '').trim() || null }
        state.pos += match[0].length
        return true
    })
    md.renderer.rules.wikilink = (tokens, index) => {
        const { target, label } = tokens[index].meta
        return `<span data-wikilink="${escapeHtml(target)}"${label ? ` data-label="${escapeHtml(label)}"` : ''}></span>`
    }
}

// Obsidian's [[slug]] / [[slug|label]], kept as one atom: as plain text the markdown serializer
// would escape the brackets and the engine would no longer see a link.
export const Wikilink = Node.create<WikilinkOptions>({
    name: 'wikilink',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,

    addOptions() {
        return { titleOf: () => undefined, onOpen: () => {} }
    },

    addAttributes() {
        return {
            target: { default: '', parseHTML: element => element.getAttribute('data-wikilink') ?? '', renderHTML: attrs => ({ 'data-wikilink': attrs.target }) },
            label: { default: null, parseHTML: element => element.getAttribute('data-label'), renderHTML: attrs => (attrs.label ? { 'data-label': attrs.label } : {}) },
        }
    },

    parseHTML() {
        return [{ tag: 'span[data-wikilink]' }]
    },

    renderHTML({ node, HTMLAttributes }) {
        const attrs = node.attrs as WikilinkAttrs
        return ['span', mergeAttributes(HTMLAttributes), attrs.label || this.options.titleOf(wikilinkSlug(attrs.target)) || attrs.target]
    },

    renderText({ node }) {
        return wikilinkMarkdown(node.attrs as WikilinkAttrs)
    },

    addNodeView() {
        return ({ node }) => {
            const attrs = node.attrs as WikilinkAttrs
            const slug = wikilinkSlug(attrs.target)
            const title = this.options.titleOf(slug)
            const dom = document.createElement('span')
            dom.dataset.wikilink = attrs.target
            dom.textContent = attrs.label || title || attrs.target
            dom.className = title
                ? 'cursor-pointer font-medium text-foreground underline decoration-foreground/30 underline-offset-2 hover:decoration-foreground'
                : 'cursor-pointer text-muted-foreground underline decoration-dashed decoration-muted-foreground/40 underline-offset-2'
            dom.addEventListener('click', event => {
                event.preventDefault()
                this.options.onOpen(slug)
            })
            return { dom }
        }
    },

    addInputRules() {
        return [nodeInputRule({ find: typedWikilink, type: this.type, getAttributes: match => ({ target: match[1].trim(), label: (match.data?.label as string | undefined)?.trim() || null }) })]
    },

    addStorage() {
        const markdown: MarkdownNodeSpec = {
            // In a table cell the `|` of a label would split the cell, and neither the engine nor the
            // mobile app reads `[[slug\|label]]`: the link keeps its page and shows the page title.
            serialize(state, node) {
                const attrs = node.attrs as WikilinkAttrs
                const inTable = (state as typeof state & { inTable?: boolean }).inTable
                state.write(wikilinkMarkdown(inTable ? { ...attrs, label: null } : attrs))
            },
            parse: {
                setup(md) {
                    installWikilinkRule(md as unknown as MarkdownIt)
                },
            },
        }
        return { markdown }
    },
})
