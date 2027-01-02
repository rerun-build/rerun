import { readdir, rm } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'

// A tool the engine downloads keeps one folder per version, hundreds of megabytes each: once a version
// is installed in `dir`, its neighbours go, half-done installs included.
export async function removeOtherVersions(dir: string): Promise<void> {
    const root = dirname(dir)
    for (const entry of await readdir(root).catch(() => [])) {
        if (entry !== basename(dir)) await rm(resolve(root, entry), { recursive: true, force: true })
    }
}
