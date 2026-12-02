// Builds the native helper of screen control (`native/mac/screen-helper.swift`) into
// `native/mac/build/rerun-screen-helper`, one universal binary for both chips. Only on macOS, where
// it ships; elsewhere there is nothing to build and the app offers no screen control.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const root = resolve(dirname(new URL(import.meta.url).pathname), '..')
const source = join(root, 'native/mac/screen-helper.swift')
const buildDir = join(root, 'native/mac/build')
const output = join(buildDir, 'rerun-screen-helper')
const MINIMUM_MACOS = '13.0'

if (process.platform !== 'darwin') process.exit(0)

if (existsSync(output) && statSync(output).mtimeMs >= statSync(source).mtimeMs) process.exit(0)

mkdirSync(buildDir, { recursive: true })
const slices = ['arm64', 'x86_64'].map(arch => {
    const slice = join(buildDir, `rerun-screen-helper-${arch}`)
    execFileSync('xcrun', ['swiftc', '-O', '-target', `${arch}-apple-macos${MINIMUM_MACOS}`, source, '-o', slice], { stdio: 'inherit' })
    return slice
})
execFileSync('lipo', ['-create', ...slices, '-output', output], { stdio: 'inherit' })
for (const slice of slices) rmSync(slice, { force: true })
console.log(`[build-native] ${output}`)
