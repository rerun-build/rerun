// Jest runs this test in Node, but the app's TypeScript program has no Node types: the two modules
// it reads the routes with are declared here, as in hub-paths.test.ts.
declare const require: (id: 'node:fs' | 'node:path') => {
    readdirSync(path: string, options: { recursive: true; encoding: 'utf8' }): string[]
    join(...parts: string[]): string
}
declare const __dirname: string

const { readdirSync } = require('node:fs')
const { join } = require('node:path')

// A lab never ships: Expo Router bundles every file under `app/`, and a store build opens any of them
// from a link (`rerun://lab`), signed in or not. A design's lab lives on its branch and goes once the
// design is validated: this test keeps it from merging.
it('ships no lab screen', () => {
    const routes = readdirSync(join(__dirname, '..', 'app'), { recursive: true, encoding: 'utf8' })
    const labs = routes.filter(path => path.split('/').some(part => /^lab\b|^\(lab\)$/.test(part)))

    expect(routes).toContain('_layout.tsx')
    expect(labs).toEqual([])
})
