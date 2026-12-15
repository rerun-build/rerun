import { saveToolResult, TOOL_RESULT_READ_TOOL } from './tool-result-file.js'

// A page read on the web goes back to the model whole up to this size. A longer one keeps its start,
// the titles of what is left out and its end; its whole text is saved, and the model is told where to
// read on, rather than carrying 50,000 characters it mostly did not need on every later call.
export const PAGE_TEXT_LIMIT = 15_000
const HEAD_CHARS = 11_000
const TAIL_CHARS = 3_000
const OMITTED_TITLES_CHARS = 800

// The headings of the part left out: markdown titles, the lines a page renders as its sections.
function titlesOf(text: string): string[] {
    return text
        .split('\n')
        .map(line => line.trim())
        .filter(line => /^#{1,4}\s+\S/.test(line))
        .map(line => line.replace(/^#+\s+/, ''))
}

export async function pageExcerpt(agentId: string, toolName: string, text: string): Promise<string> {
    if (text.length <= PAGE_TEXT_LIMIT) return text
    const omitted = text.slice(HEAD_CHARS, text.length - TAIL_CHARS)
    const titles: string[] = []
    let room = OMITTED_TITLES_CHARS
    for (const title of titlesOf(omitted)) {
        if (title.length + 2 > room) break
        titles.push(title)
        room -= title.length + 2
    }
    const sections = titles.length ? ` Its sections there: ${titles.join('; ')}.` : ''
    // The text, not the HTML of the page copy: a page is often one minified line.
    const saved = await saveToolResult(agentId, toolName, text)
    const where = saved ? ` The whole text is saved at ${saved}: read on with ${TOOL_RESULT_READ_TOOL} from offset ${HEAD_CHARS}.` : ''
    return `${text.slice(0, HEAD_CHARS)}\n\n[… ${omitted.length} characters of the middle of the page left out.${sections}${where}]\n\n${text.slice(text.length - TAIL_CHARS)}`
}
