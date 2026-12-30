import { stripAttachmentsRef } from '@rerun/contracts'
import { splitForSlack } from '@/lib/apps/slack/mrkdwn'
import { atxHeading, replaceEmphasis, replaceMarkdownLinks, stripControlSentinels } from '@/lib/markdown-line'

// A coworker writes Markdown; Telegram reads a small HTML (https://core.telegram.org/bots/api#html-style):
// <b>, <i>, <s>, <code>, <pre>, <a href>, <blockquote>, no headings, no lists, no tables, and &, <, >
// escaped everywhere else.

// Markdown cut below this length stays under Telegram's 4096 characters once it is HTML.
const CHUNK_MAX = 3500

const FENCE = /^```/

function escapeHtml(text: string): string {
    return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function escapeAttribute(text: string): string {
    return escapeHtml(text).replaceAll('"', '&quot;')
}

// Everything but code blocks: links, emphasis, headings, lists, quotes.
function convertProse(line: string): string {
    const held: string[] = []
    const hold = (html: string) => `\u0000${held.push(html) - 1}\u0000`
    let out = line.replace(/`([^`]+)`/g, (_whole, code: string) => hold(`<code>${escapeHtml(code)}</code>`))
    out = replaceMarkdownLinks(out, (label, url) => hold(`<a href="${escapeAttribute(url)}">${escapeHtml(label || url)}</a>`))
    const quoted = /^\s*>\s?/.test(out)
    if (quoted) out = out.replace(/^\s*>\s?/, '')
    out = escapeHtml(out)
    const heading = atxHeading(out)
    if (heading) out = `<b>${heading.text}</b>`
    out = out.replace(/^(\s*)[-*+]\s+/, '$1• ')
    out = replaceEmphasis(out, ['**', '__'], text => `<b>${text}</b>`)
    out = out.replace(/(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g, '<i>$1</i>')
    out = out.replace(/(?<![\w_])_(?=\S)([^_]+?)(?<=\S)_(?![\w_])/g, '<i>$1</i>')
    out = replaceEmphasis(out, ['~~'], text => `<s>${text}</s>`)
    out = out.replace(/\u0000(\d+)\u0000/g, (_whole, index: string) => held[Number(index)])
    return quoted ? `<blockquote>${out}</blockquote>` : out
}

function isTableLine(line: string): boolean {
    return /^\s*\|.*\|\s*$/.test(line)
}

export function markdownToTelegramHtml(markdown: string): string {
    const lines = stripControlSentinels(stripAttachmentsRef(markdown)).replace(/\r\n/g, '\n').split('\n')
    const out: string[] = []
    let block: string[] | null = null
    let inTable = false
    const closeBlock = () => {
        if (block) out.push(`<pre>${block.join('\n')}</pre>`)
        block = null
    }
    for (const line of lines) {
        if (FENCE.test(line.trim())) {
            if (inTable) {
                closeBlock()
                inTable = false
            }
            if (block) closeBlock()
            else block = []
            continue
        }
        if (block && !inTable) {
            block.push(escapeHtml(line))
            continue
        }
        // A table has no HTML in Telegram: it is kept aligned in a code block, its separator row dropped.
        if (isTableLine(line)) {
            if (!inTable) block = []
            inTable = true
            if (!/^\s*\|[\s:|-]+\|\s*$/.test(line)) block!.push(escapeHtml(line.trim()))
            continue
        }
        if (inTable) {
            closeBlock()
            inTable = false
        }
        out.push(convertProse(line))
    }
    closeBlock()
    return out
        .join('\n')
        .replace(/<\/blockquote>\n<blockquote>/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}

/**
 * The answer as the messages Telegram takes: cut between paragraphs when it can, a code block cut in
 * two closed and opened again, then each piece made HTML.
 */
export function telegramMessages(markdown: string): string[] {
    return splitForSlack(stripAttachmentsRef(markdown).trim(), CHUNK_MAX)
        .map(markdownToTelegramHtml)
        .filter(Boolean)
}
