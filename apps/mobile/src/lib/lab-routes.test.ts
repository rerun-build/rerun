// Jest runs this test in Node, but the app's TypeScript program has no Node types: the two modules
// it reads the routes with are declared here, as in hub-paths.test.ts.
declare const require: (id: 'node:fs' | 'node:path') => {
    readdirSync(path: string, options: { recursive: true; encoding: 'utf8' }): string[]
    join(...parts: string[]): string
}
declare const __dirname: string

const { readdirSync } = require('node:fs')
const { join } = require('node:path')

// Only the (lab) group is closed to the builds of the stores: a lab written beside the other screens
// would open in them from a link (`rerun://lab-insets`), signed in or not.
it('keeps every lab in the group a store build cannot open', () => {
    const screens = readdirSync(join(__dirname, '..', 'app'), { recursive: true, encoding: 'utf8' })
    const strays = screens.filter(path => /(^|\/)lab[^/]*\.tsx$/.test(path) && !path.startsWith('(lab)/'))

    expect(screens.some(path => path.startsWith('(lab)/lab'))).toBe(true)
    expect(strays).toEqual([])
})
