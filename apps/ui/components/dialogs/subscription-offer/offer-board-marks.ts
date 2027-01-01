import { CLAUDE_ORANGE, PROVIDER_LOGO_PATHS } from '@rerun/contracts'

// The catalog has no tile icon for the two chat plans, so their brand marks are inlined, already
// drawn for a dark tile (the tone filter only reads a catalog URL, never a data one).
function inlineMark(svg: string) {
    return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export const CLAUDE_MARK = inlineMark(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${CLAUDE_ORANGE}"><path d="${PROVIDER_LOGO_PATHS.claude[0]}"/></svg>`
)

export const CHATGPT_MARK = inlineMark(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#ffffff"><path d="${PROVIDER_LOGO_PATHS.openai[0]}"/></svg>`
)

export const OPENROUTER_MARK = inlineMark(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#ffffff"><path d="${PROVIDER_LOGO_PATHS.openrouter[0]}"/></svg>`
)
