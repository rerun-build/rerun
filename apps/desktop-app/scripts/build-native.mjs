// Builds the native helpers where the app ships them:
//   macOS    `native/mac/screen-helper.swift` and the files of `native/mac/apps-helper` into
//            `native/mac/build/rerun-{screen,apps}-helper`, one universal binary for both chips
//   Windows  the Rust crate `native/win` into `native/win/build/<x64|arm64>/rerun-screen-helper.exe`,
//            one per installer
//   Linux    the Rust crate `native/linux` into `native/linux/build/rerun-screen-helper`, for the chip it
//            builds on (the release builds x64 only)
//   All      node-pty, the terminals of a linked computer, into `native/pty/build/<platform>-<arch>`: its
//            published binary for each installer, without the debug symbols. `--helpers-only` leaves it out, for
//            a checkout without its dependencies
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MINIMUM_MACOS = '13.0'

const newestChange = path => (statSync(path).isDirectory() ? Math.max(...readdirSync(path).map(name => newestChange(join(path, name)))) : statSync(path).mtimeMs)
const upToDate = (outputs, sources) => outputs.every(existsSync) && Math.min(...outputs.map(output => statSync(output).mtimeMs)) >= Math.max(...sources.map(newestChange))

// The screen helper, and the helper of the Mac apps a coworker may use (Reminders, Notes…).
const MAC_HELPERS = [
    ['screen-helper.swift', 'rerun-screen-helper'],
    ['apps-helper', 'rerun-apps-helper'],
]

function buildMacHelper(sourceName, binary) {
    const source = join(root, 'native/mac', sourceName)
    const buildDir = join(root, 'native/mac/build')
    const output = join(buildDir, binary)
    if (upToDate([output], [source])) return
    mkdirSync(buildDir, { recursive: true })
    const files = statSync(source).isDirectory() ? readdirSync(source).filter(name => name.endsWith('.swift')).map(name => join(source, name)) : [source]
    const slices = ['arm64', 'x86_64'].map(arch => {
        const slice = join(buildDir, `${binary}-${arch}`)
        execFileSync('xcrun', ['swiftc', '-O', '-target', `${arch}-apple-macos${MINIMUM_MACOS}`, ...files, '-o', slice], { stdio: 'inherit' })
        return slice
    })
    execFileSync('lipo', ['-create', ...slices, '-output', output], { stdio: 'inherit' })
    for (const slice of slices) rmSync(slice, { force: true })
    console.log(`[build-native] ${output}`)
}

function buildMac() {
    for (const [source, binary] of MAC_HELPERS) buildMacHelper(source, binary)
}

const WINDOWS_TARGETS = { x64: 'x86_64-pc-windows-msvc', arm64: 'aarch64-pc-windows-msvc' }

const hasCommand = command => {
    try {
        execFileSync(command, ['--version'], { stdio: 'ignore' })
        return true
    } catch {
        return false
    }
}

function buildWindows() {
    const crate = join(root, 'native/win')
    // A release builds both installers; a developer's PC only the chip it runs, which needs no cross linker.
    const arches = process.env.CI ? Object.keys(WINDOWS_TARGETS) : [process.arch === 'arm64' ? 'arm64' : 'x64']
    const targets = arches.map(arch => [arch, WINDOWS_TARGETS[arch]])
    const outputs = arches.map(arch => join(crate, 'build', arch, 'rerun-screen-helper.exe'))
    if (upToDate(outputs, [join(crate, 'src'), join(crate, 'Cargo.toml'), join(crate, 'Cargo.lock')])) return
    if (!hasCommand('cargo')) {
        // A release or CI build without the helper would ship a Windows app with no screen control.
        if (process.env.CI) throw new Error('[build-native] cargo is missing: install Rust (https://rustup.rs) to build the screen helper.')
        console.warn('[build-native] cargo is missing: the app builds without screen control. Install Rust (https://rustup.rs) to get it.')
        return
    }
    if (hasCommand('rustup')) execFileSync('rustup', ['target', 'add', ...targets.map(([, target]) => target)], { stdio: 'inherit' })
    for (const [arch, target] of targets) {
        execFileSync('cargo', ['build', '--release', '--locked', '--target', target], { cwd: crate, stdio: 'inherit' })
        const output = join(crate, 'build', arch, 'rerun-screen-helper.exe')
        mkdirSync(dirname(output), { recursive: true })
        copyFileSync(join(crate, 'target', target, 'release', 'rerun-screen-helper.exe'), output)
        console.log(`[build-native] ${output}`)
    }
}

function buildLinux() {
    const crate = join(root, 'native/linux')
    const output = join(crate, 'build', 'rerun-screen-helper')
    if (upToDate([output], [join(crate, 'src'), join(crate, 'Cargo.toml'), join(crate, 'Cargo.lock')])) return
    if (!hasCommand('cargo')) {
        // A release or CI build without the helper would ship a Linux app with no screen control.
        if (process.env.CI) throw new Error('[build-native] cargo is missing: install Rust (https://rustup.rs) to build the screen helper.')
        console.warn('[build-native] cargo is missing: the app builds without screen control. Install Rust (https://rustup.rs) to get it.')
        return
    }
    // Static on musl: built on the newest Ubuntu, a glibc binary would not start on an older distribution.
    const target = `${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-unknown-linux-musl`
    const staticBuild = hasCommand('rustup')
    if (staticBuild) execFileSync('rustup', ['target', 'add', target], { stdio: 'inherit' })
    execFileSync('cargo', ['build', '--release', '--locked', ...(staticBuild ? ['--target', target] : [])], { cwd: crate, stdio: 'inherit' })
    mkdirSync(dirname(output), { recursive: true })
    copyFileSync(join(crate, 'target', ...(staticBuild ? [target] : []), 'release', 'rerun-screen-helper'), output)
    console.log(`[build-native] ${output}`)
}

// The installers of a release carry both chips; pnpm only installs the binary of the one it runs on.
const PTY_RELEASE_ARCHES = { darwin: ['arm64', 'x64'], win32: ['x64', 'arm64'] }
// The debug symbols, and a console of its own that Windows already has.
const PTY_LEFT_OUT = /\.pdb$|[\\/]prebuilds[\\/][^\\/]+[\\/]conpty$/

const lockedIntegrity = (name, version) => {
    // Git checks the file out with CRLF on Windows.
    const lockfile = readFileSync(join(root, '../../pnpm-lock.yaml'), 'utf8').replaceAll('\r\n', '\n')
    const entry = lockfile.split(`\n  /${name}@${version}:\n`)[1]
    const integrity = entry?.match(/^ {4}resolution: \{integrity: sha512-([^}]+)\}/)?.[1]
    if (!integrity) throw new Error(`[build-native] ${name}@${version} is not in pnpm-lock.yaml`)
    return integrity
}

async function downloadPackage(name, version, folder) {
    const response = await fetch(`https://registry.npmjs.org/${name}/-/${name.split('/')[1]}-${version}.tgz`, { signal: AbortSignal.timeout(60_000) })
    if (!response.ok) throw new Error(`[build-native] ${name}@${version}: the registry answered ${response.status}`)
    const tarball = Buffer.from(await response.arrayBuffer())
    if (createHash('sha512').update(tarball).digest('base64') !== lockedIntegrity(name, version)) throw new Error(`[build-native] ${name}@${version} is not the one of pnpm-lock.yaml`)
    mkdirSync(folder, { recursive: true })
    execFileSync('tar', ['-xzf', '-', '-C', folder], { input: tarball })
    return join(folder, 'package')
}

async function buildPty() {
    const installed = realpathSync(join(root, 'node_modules/@lydell/node-pty'))
    const { version } = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))
    const arches = (process.env.CI && PTY_RELEASE_ARCHES[process.platform]) || [process.arch]
    for (const arch of arches) {
        const target = `${process.platform}-${arch}`
        const name = `@lydell/node-pty-${target}`
        const output = join(root, 'native/pty/build', target)
        const stamp = join(output, '.version')
        if (existsSync(stamp) && readFileSync(stamp, 'utf8') === version) continue
        rmSync(output, { recursive: true, force: true })
        const download = join(root, 'native/pty/build', `${target}-download`)
        const source = arch === process.arch ? dirname(dirname(createRequire(join(installed, 'index.js')).resolve(name))) : await downloadPackage(name, version, download)
        cpSync(source, output, { recursive: true, dereference: true, filter: path => !PTY_LEFT_OUT.test(path) })
        rmSync(download, { recursive: true, force: true })
        writeFileSync(stamp, version)
        console.log(`[build-native] ${output}`)
    }
}

if (!process.argv.includes('--helpers-only')) await buildPty()
if (process.platform === 'darwin') buildMac()
else if (process.platform === 'win32') buildWindows()
else if (process.platform === 'linux') buildLinux()
