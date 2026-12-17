import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { arch, platform } from 'node:os'
import { join } from 'node:path'
import { KIMI_REGION } from '@rerun/contracts'
import { kimiToolsDir, noBrowserDir } from '../config/paths.js'
import { passedThroughEnv, pinnedCli } from './pinned-cli.js'

// The one Kimi Code CLI a box runs a Kimi Code plan on. A version too old can be cut off by Kimi
// (403 `access_terminated_error`): the pin moves with an engine release, after a real run. Its own
// updater is switched off (`KIMI_CODE_NO_AUTO_UPDATE`).
export const KIMI_VERSION = '2.10.1'

// Per asset of the release `@moonshot-ai/kimi-code@<version>`: the `digest` GitHub publishes for the
// archive, checked before it is unpacked, and the checksum the release's `manifest.json` gives for the
// one binary inside it (`kimi`).
export const KIMI_SHA256: Record<string, { archive: string; binary: string }> = {
    'linux-x64': { archive: '305eaf72f5b5a604b4ee47f7b8e447d82c8197cccf5c2313545bbf9843322bd9', binary: '00bd19fe50514544e392026b84ce493c67f79f8100a24377eaa41026b58baec5' },
    'linux-arm64': { archive: '9968acc41115f0c14eec136695a19ede46766dcb9cfd29f89e461bdfe5181b9a', binary: '9826b348efd7ad0085b1cf3e9a9f1fffffd22bcc298e58fda9fa803621dc6ae3' },
    'darwin-arm64': { archive: '07a0da0f57c05a50b0403b815d5c678c97a7e86ee7e32ccde07daca43c3d6b9a', binary: 'f357ddd6d12936776b7e21b6d2845fbb14b71a15cc1a47daefe544358ce0a7a4' },
    'darwin-x64': { archive: '80980c84f828fdc1350b779dc4a02c940fe5a0308b58d9dd07b58b60df845690', binary: '305a12dc757da4d7cbd6403480df5d5776aae8c5dd412113eb4d8c8fb0f519e9' },
}

const RELEASE_URL = 'https://github.com/MoonshotAI/kimi-code/releases/download'

export class KimiUnavailableError extends Error {}

export function kimiAsset(os = platform(), cpu = arch()): string | null {
    if (cpu !== 'x64' && cpu !== 'arm64') return null
    if (os !== 'linux' && os !== 'darwin') return null
    return `${os}-${cpu}`
}

// The tag holds a slash and two `@`: GitHub takes it encoded, the slash kept.
export function kimiArchiveUrl(asset: string, version = KIMI_VERSION): string {
    const tag = `@moonshot-ai/kimi-code@${version}`.split('/').map(encodeURIComponent).join('/')
    return `${RELEASE_URL}/${tag}/kimi-code-${asset}.tar.gz`
}

const kimi = pinnedCli({
    name: 'Kimi Code',
    version: KIMI_VERSION,
    binary: 'kimi',
    configuredVar: 'RERUN_KIMI_PATH',
    toolsDir: kimiToolsDir,
    asset: () => kimiAsset(),
    archiveUrl: kimiArchiveUrl,
    archiveSha256: asset => KIMI_SHA256[asset]?.archive,
    binarySha256: asset => KIMI_SHA256[asset]?.binary,
    // The archive is 65 MB and unpacks to 185 MB, both in the staging folder for a moment.
    freeBytesNeeded: 400 * 1024 * 1024,
    unavailable: message => new KimiUnavailableError(message),
})

// A machine Moonshot publishes no CLI for runs a Kimi Code plan only on a binary of its own (`RERUN_KIMI_PATH`).
export const kimiRunsHere = kimi.runsHere
export const installedKimiPath = kimi.installedPath
export const kimiPath = kimi.path
export const updateInstalledKimi = kimi.updateInstalled

// `kimi login` opens a browser on the sign-in link before it prints it: a box has none, and a desktop
// install must not open one behind the person's back.
async function writeNoBrowserOpeners(): Promise<void> {
    const dir = noBrowserDir()
    await mkdir(dir, { recursive: true, mode: 0o755 })
    for (const name of ['open', 'xdg-open']) {
        const path = join(dir, name)
        await writeFile(path, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
        await chmod(path, 0o755)
    }
}

// Every `kimi` process starts through here: on the first sign-in, and on the first run after a restore
// (the backups leave `tools/` out).
export async function ensureKimiInstalled(): Promise<string> {
    const path = await kimi.ensureInstalled()
    await writeNoBrowserOpeners()
    return path
}

export function kimiProcessEnv(home: string): NodeJS.ProcessEnv {
    return {
        ...passedThroughEnv(),
        HOME: home,
        KIMI_CODE_HOME: home,
        PATH: `${noBrowserDir()}:/usr/local/bin:/usr/bin:/bin`,
        TERM: 'dumb',
        NO_COLOR: '1',
        KIMI_CODE_NO_AUTO_UPDATE: '1',
        KIMI_DISABLE_TELEMETRY: '1',
    }
}

export function kimiLoginArgs(): string[] {
    return ['login', '--region', KIMI_REGION]
}
