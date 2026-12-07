import { hubPath, mobilePages } from '@rerun/contracts'

// Jest runs these tests in Node, but the app's TypeScript program has no Node types: the two modules
// this test reads the sources with are declared here.
declare const require: (id: 'node:fs' | 'node:path') => {
    readdirSync(path: string, options: { recursive: true; encoding: 'utf8' }): string[]
    readFileSync(path: string, encoding: 'utf8'): string
    join(...parts: string[]): string
}
declare const __dirname: string

const { readdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')

const SRC = join(__dirname, '..')

function linesMatching(pattern: RegExp, skip: (file: string) => boolean = () => false): string[] {
    return readdirSync(SRC, { recursive: true, encoding: 'utf8' })
        .filter(file => /\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file) && !skip(file))
        .flatMap(file =>
            readFileSync(join(SRC, file), 'utf8')
                .split('\n')
                .map((line, index) => ({ file, line: index + 1, text: line.trim() }))
                .filter(({ text }) => !text.startsWith('//') && pattern.test(text))
                .map(({ file, line, text }) => `${file}:${line} ${text}`)
        )
}

// Every call to the hub goes through the registry of @rerun/contracts (`hub(mobileApi.x, …)`,
// `hubPath(mobileApi.x, …)`): a path typed by hand is a call the contract does not know, and the hub
// could break it without a test noticing.
describe('the calls of the app to the hub', () => {
    it('name no path by hand', () => {
        expect(linesMatching(/['"`]\/api\//)).toEqual([])
    })

    // A page the app opens in a WebView or the browser is an entry of `mobilePages`. The labs only
    // stand in for what the hub sends, such as the picture of a push notification.
    it('open no page of the hub by a path written by hand', () => {
        expect(linesMatching(/\$\{environment\.apiUrl\}\//, file => file.startsWith('app/(lab)/'))).toEqual([])
    })
})

describe('the pages of the hub the app opens', () => {
    it('keep the path and the query a shipped build opens', () => {
        expect(hubPath(mobilePages.authBoard, {}, { theme: 'dark' })).toBe('/render/app-auth?theme=dark')
        expect(hubPath(mobilePages.desktopViewer, {})).toBe('/desktop-view')
        expect(hubPath(mobilePages.webApp, {})).toBe('/')
        expect(hubPath(mobilePages.webApp, {}, { agent: 'agent 1' })).toBe('/?agent=agent%201')
    })
})
