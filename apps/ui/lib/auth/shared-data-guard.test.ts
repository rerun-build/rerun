// Every function of these files that reaches the shared engine asks for a role permission in its own
// body, with requirePermission or through a resolver that does, and so does every account MCP tool of
// the shared database. A new one without it fails here, like a table without its policy in
// two-step/rls.test.ts.

import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TOOL_PERMISSION_ENTRIES } from '@/lib/workspace/feature-tools'

const UI = join(__dirname, '../..')

const GUARDED_FILES = [
    'app/api/_actions/workspace-db.actions.ts',
    'app/api/_actions/data-views.actions.ts',
    'app/api/_actions/brain-seed.actions.ts',
    'app/api/_actions/workspace-file.actions.ts',
    'app/api/files/_lib/folder-routes.ts',
    'app/api/files/zip/route.ts',
    'app/api/data/export/route.ts',
    'app/api/_services/coworker-details.service.ts',
]

// The other files that name the shared database or folder, each with what stands in for the check.
const GUARDED_ELSEWHERE: Record<string, string> = {
    'lib/engine/client.ts': 'the client of the engine: it names the address, it lets nobody in',
    'lib/engine/client/db.ts': 'defines SPACE_DATA_BASE',
    'lib/engine/client/files.ts': 'defines SHARED_FILES_BASE',
    'app/api/files/_lib/files-base.ts': 'resolves the folder of a request: a whole folder is checked by files/zip, one file by its path stays open',
    'app/api/_services/mcp-account/db.ts': 'every tool is in TOOL_PERMISSIONS, checked below',
    'app/api/_services/mcp-knowledge.service.ts': 'fileLocation asks brain.read, file_in_box is brain.edit in TOOL_PERMISSIONS',
    'app/api/_services/machine-storage.service.ts': 'freeing the disk asks workspace.machine in its action and its route',
    'lib/services/published-data.ts': 'offers the shared tables with brain.read, gives a page the right to write them with brain.edit',
    'lib/services/publish.ts': 'a coworker publishes a file it delivered',
    'lib/published/page-tables.ts': 'the tables a coworker asks for its page',
    'lib/published/data-api.ts': 'a visitor of a page reads the tables that page was given',
    'lib/files/box-file.ts': 'a coworker hands over one file by its path',
}

// A single shared file by its path: a conversation opens the file a coworker delivered with it.
const OPEN_BY_DESIGN = new Set(['readWorkspaceFileAction', 'readFromFolder'])

const SHARED_MARKERS = [/SPACE_DATA_BASE/, /SHARED_FILES_BASE/, /['"`]\/shared\/files['"`]/, /resolveFilesBase\s*\(/, /scope\b[^\n]*===\s*['"]shared['"]/, /kind === 'shared'/, /requestCompanyBrainSeed\s*\(/]
const GUARD_MARKERS = [/requirePermission\s*\(/, /assertPermission\s*\(/, /resolve\s*\(\s*scope\s*,\s*['"](?:read|edit)['"]\s*\)/, /resolveUploadTarget\s*\(/]

// Top-level functions and constants, exported or not, so the shared branch of a resolver is covered too.
// The body starts after the name: a resolver that guards its callers does not guard itself by being declared.
function functionsOf(source: string): { name: string; body: string }[] {
    const matches = [...source.matchAll(/^(?:export\s+)?(?:(?:async\s+)?function\s+|const\s+)(\w+)/gm)]
    return matches.map((match, index) => ({
        name: match[1],
        body: source.slice(match.index + match[0].length, matches[index + 1]?.index ?? source.length),
    }))
}

describe('shared data and Brain surfaces all carry a permission check (RER-1988)', () => {
    for (const relative of GUARDED_FILES) {
        it(`${relative} guards every shared-engine function`, () => {
            const source = readFileSync(join(UI, relative), 'utf8').replace(/\/\/.*$/gm, '')
            const reaching = functionsOf(source)
                .filter(fn => !OPEN_BY_DESIGN.has(fn.name))
                .filter(fn => SHARED_MARKERS.some(marker => marker.test(fn.body)))
            expect(reaching.length, 'nothing here is recognised as shared: the markers no longer see this file').toBeGreaterThan(0)
            const offenders = reaching
                .filter(fn => !GUARD_MARKERS.some(marker => marker.test(fn.body)))
                .map(fn => fn.name)
            expect(offenders, `these functions reach the shared engine with no requirePermission: ${offenders.join(', ')}`).toEqual([])
        })
    }
})

describe('no other file reaches the shared data unseen (RER-1988)', () => {
    const NAMES_SHARED = /SPACE_DATA_BASE|SHARED_FILES_BASE|['"`]\/shared\/(?:files|data)|resolveFilesBase\s*\(/

    it('every file naming the shared database or folder is guarded above, or says what guards it', () => {
        const naming = ['app', 'lib']
            .flatMap(folder => readdirSync(join(UI, folder), { recursive: true, withFileTypes: true }))
            .filter(entry => entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name))
            .map(entry => relative(UI, join(entry.parentPath, entry.name)))
            .filter(file => NAMES_SHARED.test(readFileSync(join(UI, file), 'utf8')))
        expect(naming.sort()).toEqual([...GUARDED_FILES.filter(file => NAMES_SHARED.test(readFileSync(join(UI, file), 'utf8'))), ...Object.keys(GUARDED_ELSEWHERE)].sort())
    })
})

describe('account MCP tools on the shared database carry a permission (RER-1988)', () => {
    it('every space_* tool is in TOOL_PERMISSIONS', () => {
        const db = readFileSync(join(UI, 'app/api/_services/mcp-account/db.ts'), 'utf8')
        const sharedTools = [...db.matchAll(/(\w+):\s*async\s*\(\{[^}]*\}\)\s*=>\s*\{/g)]
            .map(match => match[1])
            .filter(name => name.startsWith('space_') || name === 'list_space_tables')
        expect(sharedTools.length).toBeGreaterThan(0)
        const withPermission = new Set(TOOL_PERMISSION_ENTRIES.map(([tool]) => tool))
        const missing = sharedTools.filter(tool => !withPermission.has(tool))
        expect(missing, `these shared-database MCP tools have no permission: ${missing.join(', ')}`).toEqual([])
    })
})
