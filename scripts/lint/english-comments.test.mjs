import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// The repository is public and its comments are written in English (root CLAUDE.md). An accented letter
// in a comment is the cheap sign of a French one slipping back in.

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const ROOTS = ['apps', 'packages']
const SOURCE = /\.(ts|tsx|js|mjs|cjs|mts|jsx|css)$/
const SKIPPED_DIRS = new Set(['node_modules', '.next', '.turbo', '.expo', '.vercel', 'dist', 'build', 'out', 'coverage', 'Pods', 'release', '.react-email'])
// The data-dir of a local engine (`RERUN_DATA_DIR=./data` of its .env.example): files its coworkers
// wrote, git-ignored, in whatever language their owner speaks.
const SKIPPED_PATHS = new Set(['apps/engine/data'])
const FRENCH_LETTER = /[éèêàùçôîûïëâœ]/iu

// English comments that quote French on purpose, with the exact words they may hold.
const ALLOWED_QUOTES = {
    // A file name, as an example of output that has to come back as written.
    'apps/desktop-app/src/worker/shell.ts': ['Vidéos été 2026'],
    // The name of a database, as Notion answers it.
    'apps/engine/bench/tokens/fixtures/notion-mcp.mjs': ['Tâches'],
    // Words a person types, as examples of what an ASCII-only tokenizer would break.
    'apps/engine/src/lib/fts.ts': ['procédure'],
    'apps/engine/src/db/repos/memories.ts': ['comptabilité'],
    // The Latin letters a slug drops.
    'apps/engine/src/tools/builtin/skill-propose.ts': ['œ, ß, ø'],
    // The name of a person in the fixture.
    'apps/ui/app/api/_services/mention.service.test.ts': ['Chloé'],
    // A French date, whose short month ends on its own period.
    'apps/ui/ee/components/dialogs/cancel-subscription/cancel-flow-copy.ts': ['18 déc..'],
    // A recurrence a person may write, as an example of the input.
    'apps/ui/lib/ai/parse-schedule.ts': ['demain à 15h'],
    // A name Slack refuses as an app handle.
    'apps/ui/lib/apps/slack/manifest.ts': ['Léa'],
    // The key of a French AZERTY keyboard.
    'apps/ui/lib/board/board-shortcuts.ts': ['`é`'],
    // A page title and a person's name, as examples of what the matching has to handle.
    'apps/ui/lib/company/explore/catalog-collector.ts': ['Sac à dos dragon'],
    'apps/ui/lib/company/explore/social.ts': ['Hélène Dubois'],
    // The name of the person behind the Bird inbox.
    'apps/ui/lib/whatsapp/recipient.ts': ['Clément'],
    // French replies the rule reads.
    'packages/contracts/src/chat-quick-replies.ts': ['Voilà', 'accès'],
    // The French name of an overseas region.
    'packages/contracts/src/eu-time-zones.ts': ['Réunion'],
    // Each language written in its own words.
    'packages/i18n/src/locales.ts': ['Français'],
    // The label of a button of the French /admin back office.
    'packages/ui/src/iso-grid/card-capture.ts': ['Régénérer toutes les vignettes'],
}

function sourceFiles(dir) {
    const files = []
    for (const entry of readdirSync(path.join(REPO_ROOT, dir), { withFileTypes: true })) {
        const relative = path.posix.join(dir, entry.name)
        if (entry.isDirectory()) {
            if (!SKIPPED_DIRS.has(entry.name) && !SKIPPED_PATHS.has(relative)) files.push(...sourceFiles(relative))
        } else if (SOURCE.test(entry.name)) {
            files.push(relative)
        }
    }
    return files
}

function cssComments(text) {
    return [...text.matchAll(/\/\*[\s\S]*?\*\//g)].map(match => ({ line: text.slice(0, match.index).split('\n').length, text: match[0] }))
}

function comments(file, text) {
    if (file.endsWith('.css')) return cssComments(text)
    const kind = /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : /\.(ts|mts)$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JS
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, kind)
    const ranges = new Map()
    const collect = found => {
        for (const range of found ?? []) ranges.set(range.pos, range)
    }
    const visit = node => {
        // A JSX text may start with `//` that is not a comment.
        if (node.kind !== ts.SyntaxKind.JsxText) {
            collect(ts.getLeadingCommentRanges(text, node.pos))
            collect(ts.getTrailingCommentRanges(text, node.end))
        }
        for (const child of node.getChildren(source)) visit(child)
    }
    visit(source)
    return [...ranges.values()].map(range => ({
        line: source.getLineAndCharacterOfPosition(range.pos).line + 1,
        text: text.slice(range.pos, range.end),
    }))
}

function frenchComments(file, text) {
    const allowed = ALLOWED_QUOTES[file] ?? []
    return comments(file, text)
        .filter(comment => FRENCH_LETTER.test(allowed.reduce((rest, quote) => rest.replaceAll(quote, ''), comment.text)))
        .map(comment => `${file}:${comment.line} ${comment.text.split('\n')[0]}`)
}

describe('comments in English', () => {
    it('finds the accented letter of a French comment and nothing in code or strings', () => {
        const code = ["const label = 'Préférences' // Le libellé du bouton", '/** Ouvre la fenêtre. */', 'export const open = () => label'].join('\n')
        expect(frenchComments('apps/ui/lib/new-file.ts', code)).toEqual([
            'apps/ui/lib/new-file.ts:1 // Le libellé du bouton',
            'apps/ui/lib/new-file.ts:2 /** Ouvre la fenêtre. */',
        ])
    })

    it('reads the comments of JSX', () => {
        const code = 'export const Row = () => (\n    <div>\n        {/* Décalé d’un cran */}\n        <span>Créer</span>\n    </div>\n)'
        expect(frenchComments('apps/ui/components/NewFile.tsx', code)).toEqual(['apps/ui/components/NewFile.tsx:3 /* Décalé d’un cran */'])
    })

    it('reads the comments of a stylesheet, not its strings', () => {
        const css = ".tile {\n    content: 'Créer';\n    /* Le liseré de la tuile */\n    border: 1px solid;\n}"
        expect(frenchComments('packages/ui/src/new.css', css)).toEqual(['packages/ui/src/new.css:3 /* Le liseré de la tuile */'])
    })

    it('lets an allowed quote through, but nothing else in the same file', () => {
        const file = 'apps/engine/src/lib/fts.ts'
        expect(frenchComments(file, '// would turn "procédure" into "proc dure".')).toEqual([])
        expect(frenchComments(file, '// Découpe la requête.')).toEqual([`${file}:1 // Découpe la requête.`])
    })

    it('holds for every source file of apps/ and packages/', () => {
        const found = ROOTS.flatMap(sourceFiles).flatMap(file => {
            const text = readFileSync(path.join(REPO_ROOT, file), 'utf8')
            return FRENCH_LETTER.test(text) ? frenchComments(file, text) : []
        })
        expect(found).toEqual([])
    })

    it('only allows quotes that are still in their file', () => {
        const stale = Object.entries(ALLOWED_QUOTES).flatMap(([file, quotes]) => {
            const text = readFileSync(path.join(REPO_ROOT, file), 'utf8')
            return quotes.filter(quote => !text.includes(quote)).map(quote => `${file}: ${quote}`)
        })
        expect(stale).toEqual([])
    })
})
