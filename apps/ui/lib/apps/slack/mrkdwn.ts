import { stripAttachmentsRef } from '@rerun/contracts'

import { atxHeading, replaceEmphasis, replaceMarkdownLinks, stripControlSentinels } from '@/lib/markdown-line'

// A coworker writes Markdown; Slack reads its own mrkdwn (https://docs.slack.dev/messaging/formatting-message-text):
// *bold*, _italic_, ~strike~, <url|label>, no headings, no tables, and &, <, > escaped.

// One Slack message stays readable and under every Slack limit below this length.
const SLACK_CHUNK_MAX = 3500

const FENCE = /^```/

// Nobody asked the coworker to call out a whole channel: the broadcast mentions go out as plain words.
// `<!here>` and `<!here|label>` as `@here`, as `/<!(channel|here|everyone)(\|[^>]*)?>/g` reads them: a
// label runs to the first `>` after it, found once for every token that shares it.
function withoutBroadcastTokens(markdown: string): string {
    const token = /<!(channel|here|everyone)/g
    let out = ''
    let copied = 0
    let close = -1
    for (let match = token.exec(markdown); match; match = token.exec(markdown)) {
        const after = match.index + match[0].length
        if (markdown[after] === '|' && close < after) close = markdown.indexOf('>', after)
        const end = markdown[after] === '>' ? after : markdown[after] === '|' ? close : -1
        if (markdown[after] === '|' && close === -1) break
        if (end === -1) continue
        out += `${markdown.slice(copied, match.index)}@${match[1]}`
        copied = end + 1
        token.lastIndex = copied
    }
    return out + markdown.slice(copied)
}

export function stripBroadcasts(markdown: string): string {
    return withoutBroadcastTokens(stripControlSentinels(markdown)).replace(/(^|\s)@(channel|here|everyone)\b/g, '$1$2')
}

function escapeText(text: string): string {
    return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

// A person or a channel the coworker names the way Slack writes them: <@U123>, <#C123> or <#C123|sales>.
const MENTION = /<(?:@[UW][A-Z0-9]+|#[CG][A-Z0-9]+(?:\|[^<>|]*)?)>/g

// Everything but code: links, mentions, emphasis, headings, lists.
function convertProse(line: string): string {
    const codeSpans: string[] = []
    let out = line.replace(/`[^`]+`/g, span => {
        codeSpans.push(escapeText(span))
        return `\u0000${codeSpans.length - 1}\u0000`
    })
    const links: string[] = []
    out = replaceMarkdownLinks(out, (label, url) => {
        links.push(`<${url.replaceAll('&', '&amp;')}|${escapeText(label || url)}>`)
        return `\u0001${links.length - 1}\u0001`
    })
    const mentions: string[] = []
    out = out.replace(MENTION, mention => {
        mentions.push(mention)
        return `\u0003${mentions.length - 1}\u0003`
    })
    out = escapeText(out)
    const heading = atxHeading(out)
    if (heading) out = `\u0002${heading.text}\u0002`
    out = out.replace(/^(\s*)[-*+]\s+/, '$1• ')
    out = replaceEmphasis(out, ['**', '__'], text => `\u0002${text}\u0002`)
    out = out.replace(/(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g, '_$1_')
    out = replaceEmphasis(out, ['~~'], text => `~${text}~`)
    out = out.replaceAll('\u0002', '*')
    out = out.replace(/\u0001(\d+)\u0001/g, (_whole, index: string) => links[Number(index)])
    out = out.replace(/\u0003(\d+)\u0003/g, (_whole, index: string) => mentions[Number(index)])
    return out.replace(/\u0000(\d+)\u0000/g, (_whole, index: string) => codeSpans[Number(index)])
}

function isTableLine(line: string): boolean {
    return /^\s*\|.*\|\s*$/.test(line)
}

export function markdownToMrkdwn(markdown: string): string {
    const lines = stripControlSentinels(stripAttachmentsRef(markdown)).replace(/\r\n/g, '\n').split('\n')
    const out: string[] = []
    let inFence = false
    let inTable = false
    for (const line of lines) {
        if (FENCE.test(line.trim())) {
            if (inTable) {
                out.push('```')
                inTable = false
            }
            out.push('```')
            inFence = !inFence
            continue
        }
        if (inFence) {
            out.push(escapeText(line))
            continue
        }
        // A table has no mrkdwn: it is kept aligned in a code block, its separator row dropped.
        if (isTableLine(line)) {
            if (!inTable) out.push('```')
            inTable = true
            if (!/^\s*\|[\s:|-]+\|\s*$/.test(line)) out.push(escapeText(line.trim()))
            continue
        }
        if (inTable) {
            out.push('```')
            inTable = false
        }
        out.push(convertProse(line))
    }
    if (inTable || inFence) out.push('```')
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * Cuts a long answer into messages Slack takes, between paragraphs when it can, between lines
 * otherwise. A code block cut in two is closed at the end of one message and opened again at the
 * start of the next.
 */
export function splitForSlack(text: string, max = SLACK_CHUNK_MAX): string[] {
    if (text.length <= max) return text ? [text] : []
    const chunks: string[] = []
    let current = ''
    let open = false
    const flush = () => {
        if (!current) return
        chunks.push(open ? `${current}\n\`\`\`` : current)
        current = open ? '```' : ''
    }
    for (const line of text.split('\n')) {
        const pieces = line.length > max - 8 ? (line.match(new RegExp(`[\\s\\S]{1,${max - 8}}`, 'g')) ?? []) : [line]
        for (const piece of pieces) {
            const candidate = current ? `${current}\n${piece}` : piece
            if (candidate.length > max - 4) flush()
            current = current ? `${current}\n${piece}` : piece
            if (FENCE.test(piece.trim())) open = !open
        }
    }
    if (current && current !== '```') chunks.push(current)
    return chunks
}
