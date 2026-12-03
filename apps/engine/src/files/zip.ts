import { createReadStream, type ReadStream } from 'node:fs'
import { once } from 'node:events'
import { stat } from 'node:fs/promises'
import { relative, sep } from 'node:path'
import { Readable } from 'node:stream'
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate'
import { HttpError, badRequest } from '../lib/errors.js'
import { resolveWithinReal } from '../tools/sandbox.js'
import { walkFiles } from './store.js'

// fflate writes no ZIP64 records, so one archive stays inside the classic format: 65,535 entries,
// and offsets under 4 GiB (4 GB of files leaves room for the headers).
export const ZIP_LIMITS = { maxEntries: 65_535, maxBytes: 4_000_000_000 }
export type ZipLimits = typeof ZIP_LIMITS

// Deflating these again costs the engine CPU and saves nothing.
const COMPRESSED_EXTENSIONS = new Set([
    'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'heic',
    'mp3', 'm4a', 'aac', 'ogg', 'opus', 'mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi',
    'zip', 'gz', 'tgz', 'bz2', 'xz', 'zst', '7z', 'rar',
    'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'jar', 'apk', 'woff', 'woff2',
])

export type ZipEntry = { path: string; name: string; modifiedAt: Date; mode: number }

// A folder a coworker works in changes while it is zipped: a file gone by the time it is reached is left out.
function isGone(err: unknown): boolean {
    const code = (err as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR'
}

function tooLarge(reason: string): HttpError {
    return new HttpError(413, `This folder is too large for one ZIP (${reason}). Download its subfolders one by one.`)
}

// Listed and measured before the first byte goes out, so a folder past the limits is refused with a
// message instead of a download cut in the middle. `walkFiles` leaves out symlinks, `node_modules`
// and `.git`.
export async function listFolderForZip(root: string, rel: string, limits: ZipLimits = ZIP_LIMITS): Promise<ZipEntry[]> {
    const folder = await resolveWithinReal(root, rel)
    if (!(await stat(folder)).isDirectory()) throw badRequest(`"${rel}" is not a folder`)

    const paths: string[] = []
    await walkFiles(folder, paths, limits.maxEntries + 1)
    if (paths.length > limits.maxEntries) throw tooLarge(`more than ${limits.maxEntries} files`)

    let totalBytes = 0
    const entries: ZipEntry[] = []
    for (const path of paths) {
        const info = await stat(path).catch((err: unknown) => {
            if (isGone(err)) return null
            throw err
        })
        if (!info) continue
        totalBytes += info.size
        if (totalBytes > limits.maxBytes) throw tooLarge(`more than ${limits.maxBytes / 1e9} GB`)
        entries.push({ path, name: relative(folder, path).split(sep).join('/'), modifiedAt: info.mtime, mode: info.mode })
    }
    return entries
}

// A ZIP date is a DOS date, which fflate refuses outside 1980-2099: such a file keeps today's date.
function zipDate(date: Date): Date | undefined {
    const year = date.getFullYear()
    return year >= 1980 && year <= 2099 ? date : undefined
}

// Opened before its entry is added, so a file that is gone leaves no half-written entry behind. Once
// open, a file removed meanwhile is still read to its end.
async function openForZip(path: string): Promise<ReadStream | null> {
    const stream = createReadStream(path)
    try {
        await once(stream, 'open')
        return stream
    } catch (err) {
        stream.destroy()
        if (isGone(err)) return null
        throw err
    }
}

async function* zipChunks(entries: ZipEntry[]): AsyncGenerator<Uint8Array> {
    const ready: Uint8Array[] = []
    const state: { failure: Error | null } = { failure: null }
    const zip = new Zip((err, chunk) => {
        if (err) state.failure = err
        else ready.push(chunk)
    })
    function* drain(): Generator<Uint8Array> {
        if (state.failure) throw state.failure
        while (ready.length > 0) yield ready.shift()!
    }

    for (const entry of entries) {
        const stream = await openForZip(entry.path)
        if (!stream) continue
        const extension = entry.name.split('.').pop()?.toLowerCase() ?? ''
        const file = COMPRESSED_EXTENSIONS.has(extension) ? new ZipPassThrough(entry.name) : new ZipDeflate(entry.name, { level: 6 })
        file.mtime = zipDate(entry.modifiedAt)
        // Unix, with the mode in the high bits as Info-ZIP writes it: a script stays executable once unzipped.
        file.os = 3
        file.attrs = (entry.mode << 16) >>> 0
        zip.add(file)
        for await (const chunk of stream) {
            file.push(chunk as Buffer)
            yield* drain()
        }
        file.push(new Uint8Array(0), true)
        yield* drain()
    }
    zip.end()
    yield* drain()
}

// Pulled by the reader, one file chunk at a time: a folder far larger than the machine's memory goes out
// without being held, and a download the browser cancels stops reading the disk.
export function zipStream(entries: ZipEntry[]): ReadableStream<Uint8Array> {
    return Readable.toWeb(Readable.from(zipChunks(entries))) as ReadableStream<Uint8Array>
}
