import { hashSeed } from '@/lib/experts/schedule/rng'

// The mark of a workspace without a logo of its own: its initial in liquid chrome, in a tint drawn
// from its name. The files are rendered once and shipped in public/workspace-letters, so a
// self-hosted install has them too. A name that starts outside A-Z and 0-9 gets a chrome circle.
export const WORKSPACE_LETTER_TINTS = ['silver', 'lavender', 'indigo', 'sky', 'cyan', 'mint', 'green', 'yellow', 'orange', 'magenta'] as const

const CIRCLE = 'circle'

function glyphOf(name: string): string {
    const initial = Array.from(name.trim().normalize('NFD').replace(/\p{Diacritic}/gu, ''))[0]?.toUpperCase() ?? ''
    return /^[A-Z0-9]$/.test(initial) ? initial : CIRCLE
}

export function workspaceLetterIcon(name: string | null | undefined): string {
    const label = name?.trim() ?? ''
    const tint = WORKSPACE_LETTER_TINTS[hashSeed(label) % WORKSPACE_LETTER_TINTS.length]
    return `/workspace-letters/${glyphOf(label)}-${tint}.webp`
}

// What a workspace shows: the logo it was given, else its letter.
export function workspaceIconSrc(workspace: { name: string | null; icon_url: string | null }): string {
    return workspace.icon_url || workspaceLetterIcon(workspace.name)
}
