import { constants } from 'node:fs'
import { copyFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { MAX_PUBLISHED_FILE_BYTES } from '@rerun/contracts'
import { badRequest } from '../lib/errors.js'
import { newId } from '../lib/ids.js'
import { resolveWithinReal } from '../tools/sandbox.js'

export type PublishedVersion = { from: string; paths: string[]; to: string; slug: string; version: string }

// Copied beside its place, then renamed there once every file landed: a disk that fills up or a file
// that goes away midway leaves no version, and the one online untouched.
export async function copyPublishedVersion({ from, paths, to, slug, version }: PublishedVersion): Promise<number[]> {
    const target = await resolveWithinReal(to, join(slug, version))
    const staging = await resolveWithinReal(to, join(slug, `.part-${newId().slice(0, 8)}`))
    await mkdir(staging, { recursive: true })
    try {
        const sizes: number[] = []
        for (const [index, path] of paths.entries()) sizes.push(await copyWithin(from, path, join(staging, String(index))))
        await rename(staging, target)
        return sizes
    } catch (err) {
        await rm(staging, { recursive: true, force: true })
        throw err
    }
}

async function copyWithin(root: string, path: string, to: string): Promise<number> {
    const source = await resolveWithinReal(root, path)
    const info = await stat(source)
    if (!info.isFile()) throw badRequest(`"${path}" is not a file`)
    if (info.size > MAX_PUBLISHED_FILE_BYTES) throw badRequest(`"${path}" is larger than the ${MAX_PUBLISHED_FILE_BYTES / 1024 / 1024} MB a published file may weigh.`)
    await copyFile(source, to, constants.COPYFILE_FICLONE)
    return (await stat(to)).size
}
