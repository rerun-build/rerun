import { EMPTY_THEME, THEME_FONT_ROLES, THEME_VARIABLES, themeFontSchema, type OrganizationTheme, type ThemeSide } from '@rerun/contracts'

const KNOWN = new Set(THEME_VARIABLES.map(({ name }) => name))
const BLOCK = (selector: string) => new RegExp(`${selector}\\s*\\{([^}]*)\\}`)

function sideOf(block: string | undefined): ThemeSide {
    const side: ThemeSide = {}
    for (const [, name, value] of block?.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g) ?? []) if (KNOWN.has(name)) side[name] = value.trim()
    return side
}

// The `:root` and `.dark` blocks of a shadcn theme as ui.shadcn.com or tweakcn give them; a variable the
// app does not know is left out.
export function readShadcnTheme(css: string): Pick<OrganizationTheme, 'light' | 'dark'> | null {
    const light = css.match(BLOCK(':root'))?.[1]
    const dark = css.match(BLOCK('\\.dark'))?.[1]
    if (!light && !dark) return null
    return { light: sideOf(light), dark: sideOf(dark) }
}

const knownOnly = (side: unknown): ThemeSide => Object.fromEntries(Object.entries(side ?? {}).filter(([name, value]) => KNOWN.has(name) && typeof value === 'string'))

// A font that does not read is left out, as an unknown variable is.
function readableFonts(fonts: unknown): OrganizationTheme['fonts'] {
    const sent = (fonts ?? {}) as Record<string, unknown>
    return Object.fromEntries(THEME_FONT_ROLES.flatMap(role => {
        const font = themeFontSchema.safeParse(sent[role])
        return font.success ? [[role, font.data]] : []
    }))
}

export function readThemeJson(text: string): OrganizationTheme | null {
    try {
        const parsed = JSON.parse(text) as Partial<OrganizationTheme> | null
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
        return { ...EMPTY_THEME, light: knownOnly(parsed.light), dark: knownOnly(parsed.dark), fonts: readableFonts(parsed.fonts), css: typeof parsed.css === 'string' ? parsed.css : '' }
    } catch {
        return null
    }
}

export function downloadTheme(theme: OrganizationTheme, name: string) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(theme, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${name}-theme.json`
    link.click()
    URL.revokeObjectURL(url)
}
