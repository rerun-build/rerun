import matter from 'gray-matter'

const KEY_LINE = /^([\w.-]+):(.*)$/
const LEADING_BLANKS = /^[ \t]+/

type Engine = { parse: (str: string, options?: unknown) => object; stringify: (data: object, options?: unknown) => string }

const grayMatterEngines = (matter as unknown as { engines: Record<string, Engine> }).engines

const strictYaml = grayMatterEngines.yaml!.parse

// gray-matter merges its built-in engines with the ones we pass, so a `yaml` engine of our own does
// not remove the built-in `javascript` one, which runs the front matter through `eval`. A file whose
// author is not the one installing it (a shared coworker, a skill, a Brain page, an imported archive)
// could therefore run code in the engine by opening its front matter with `---js`. Two guards close it:
// the language is read first and anything but YAML is refused, and the `javascript` engine is replaced
// by one that throws, so even an opener this reader did not foresee cannot reach `eval`.
const ALLOWED_LANGUAGES = new Set(['yaml', 'yml'])

function declaredLanguage(content: string): string | null {
    if (!content.startsWith('---')) return null
    // `----…` is a thematic break, not a front-matter fence: gray-matter leaves it alone, so do we.
    if (content[3] === '-') return null
    const newline = content.search(/\r?\n/)
    const firstLine = newline === -1 ? content.slice(3) : content.slice(3, newline)
    // Empty = a plain `---` fence: that is YAML, the allowed case, so no language is declared.
    return firstLine.trim().toLowerCase() || null
}

function refuseEngine(): never {
    throw new Error('front matter language not allowed')
}

const REFUSED_ENGINE: Engine = { parse: refuseEngine, stringify: refuseEngine }

// Every call to gray-matter reads its engines from this one shared object, `matter.stringify` of a
// string and the frozen data-dir steps (which may not import this file) included: replacing the
// `javascript` engine here closes `eval` for all of them.
export function closeScriptedEngines(): void {
    grayMatterEngines.javascript = REFUSED_ENGINE
}

closeScriptedEngines()

function unquote(value: string): string {
    const trimmed = value.trim()
    if (trimmed.length < 2) return trimmed
    const quote = trimmed[0]!
    if ((quote === '"' || quote === "'") && trimmed.endsWith(quote)) return trimmed.slice(1, -1)
    return trimmed
}

function parseFlatFrontmatter(block: string): Record<string, string> {
    const data: Record<string, string> = {}
    let key: string | null = null
    for (const line of block.split('\n')) {
        if (!line.trim() || line.trimStart().startsWith('#')) {
            key = null
            continue
        }
        const match = KEY_LINE.exec(line)
        if (match) {
            key = match[1]!
            data[key] = unquote(match[2]!.replace(LEADING_BLANKS, ''))
            continue
        }
        if (key) data[key] = `${data[key]} ${line.trim()}`.trim()
    }
    return data
}

function tolerantYaml(block: string, options?: unknown): object {
    try {
        return strictYaml(block, options)
    } catch {
        return parseFlatFrontmatter(block)
    }
}

// The one reader of front matter in the engine: YAML only. `tolerant` is for a skill a person wrote by
// hand (an unquoted `description: a: b`): invalid YAML falls back to flat strings instead of throwing.
// Everywhere else (schedules, triggers, memories, pages) invalid YAML throws, as a flag read back as the
// string "false" would switch on what was off. `frontmatter.invariant.test.ts` fails on any other
// caller of `matter(...)` outside the frozen data-dir steps.
export function parseFrontmatter(content: string, { tolerant = false }: { tolerant?: boolean } = {}): { data: Record<string, unknown>; body: string } {
    const withoutBom = content.replace(/^\uFEFF/, '')
    const language = declaredLanguage(withoutBom)
    if (language !== null && !ALLOWED_LANGUAGES.has(language)) refuseEngine()
    const parsed = matter(withoutBom, { engines: { yaml: tolerant ? tolerantYaml : strictYaml, javascript: REFUSED_ENGINE } })
    return { data: parsed.data as Record<string, unknown>, body: parsed.content }
}
