import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// Any sharp pipeline fed bytes a person supplied must be built through `safeSharp`, which caps the
// time libvips may spend and the canvas it may decode, and draws an SVG in a process it can kill
// (RER-1996). A bare `sharp(...)` on untrusted bytes reopens the denial-of-service, so a new one is
// not allowed outside this short list of sites that only ever draw bytes we produce ourselves.
//
// The grep cannot tell trusted bytes from untrusted ones, so the list is explicit: our own SVGs for
// an email or a Slack buddy, a screenshot we captured, a card we just rendered. Add to it only a
// site proven to draw bytes the product made, never one that touches an upload, a link or a file.
const ROOT = join(__dirname, '../..')
const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', '.turbo', 'coverage', 'cloud-oss', 'scripts'])

const ALLOWED = new Set([
    'lib/images/safe-sharp.ts',
    'lib/apps/slack/icon.ts',
    'lib/og/alert-head-still.tsx',
    'lib/og/capture.ts',
    'app/email/icon/route.ts',
    'app/email/art/route.ts',
    'app/experts/[slug]/card.png/route.tsx',
])

function sourceFiles(dir: string): string[] {
    const out: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (!SKIP_DIRS.has(entry.name)) out.push(...sourceFiles(join(dir, entry.name)))
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
            out.push(join(dir, entry.name))
        }
    }
    return out
}

describe('image rasterization stays bounded', () => {
    it('never calls sharp directly outside safeSharp and the trusted-bytes sites', () => {
        const offenders = sourceFiles(ROOT)
            .filter(file => /(?<![A-Za-z0-9_])sharp\(/.test(readFileSync(file, 'utf8')))
            .map(file => relative(ROOT, file))
            .filter(file => !ALLOWED.has(file))
            .sort()
        expect(offenders).toEqual([])
    })
})
