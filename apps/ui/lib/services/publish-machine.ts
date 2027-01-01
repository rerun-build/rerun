import type { PublishedCopy } from '@rerun/contracts'
import { agentPublishedBase, copyPublishedVersion, deleteFile, engineRefusal, EngineRequestError, uploadFileStream } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { siteContentType } from '@/lib/files/content-type'
import { siteObjectKey } from '@/lib/published/site-path'
import { decodedTitle, joinPath, listSiteFiles, maxPublishBytes, MAX_PUBLISH_BYTES, publishedFileName, readFileHead, SITE_ENTRY, tooLarge, type UploadedObjects } from '@/lib/services/publish-storage'

// What a publish writes on the machine of its workspace: the engine copies the files itself, from the
// coworker's folder (or the shared one) to a version of their own, so no byte goes through the hub.

// Just under the 180 s the coworker's tool waits, as for a read (publish-storage.ts).
const COPY_TIMEOUT_MS = 175_000

export type MachineTarget = { conn: EngineConnection; engineAgentId: string }
type Source = { base: string; scope: PublishedCopy['scope']; path: string }

// A version is never written twice: the one online stays whole until the row points at the next.
function versionOf(slug: string): Pick<PublishedCopy, 'slug' | 'version'> & { prefix: string } {
    const version = String(Date.now())
    return { slug, version, prefix: `${slug}/${version}` }
}

// The folder a version sits in, whatever its key names inside it.
export function versionFolderOf(key: string): string {
    return key.split('/').slice(0, 2).join('/')
}

export function thumbnailKeyBeside(storageKey: string): string {
    return `${versionFolderOf(storageKey)}/thumb.png`
}

// Best effort: the row already stopped pointing there. The slug opens the link, so neither it nor the
// path of the request is logged.
export async function removeFromMachine({ conn, engineAgentId }: MachineTarget, folder: string): Promise<void> {
    await deleteFile(conn, agentPublishedBase(engineAgentId), folder).catch((err: unknown) => {
        const reason = err instanceof EngineRequestError ? err.status : err instanceof Error ? err.message : err
        console.warn('[published] folder left on the machine', engineAgentId, folder.split('/')[1] ?? 'every version', reason)
    })
}

export async function uploadToMachine({ conn, engineAgentId }: MachineTarget, key: string, body: Buffer | ReadableStream<Uint8Array>, size = body instanceof Buffer ? body.byteLength : null): Promise<number> {
    const slash = key.lastIndexOf('/')
    const stream = body instanceof ReadableStream ? body : new Blob([new Uint8Array(body)]).stream()
    const { bytes } = await uploadFileStream(conn, agentPublishedBase(engineAgentId), { dir: key.slice(0, slash), name: key.slice(slash + 1), body: stream, size })
    return bytes
}

async function copy(target: MachineTarget, request: PublishedCopy, asked: string): Promise<number[]> {
    try {
        return await copyPublishedVersion(target.conn, target.engineAgentId, request, AbortSignal.timeout(COPY_TIMEOUT_MS))
    } catch (err) {
        if (err instanceof EngineRequestError && err.status === 404) throw new Error(`File not found in workspace: ${asked}`)
        throw new Error(engineRefusal(err) ?? (err instanceof Error ? err.message : 'The machine could not copy the files.'))
    }
}

export async function copyFileOnMachine(target: MachineTarget, { base, scope, path }: Source, slug: string): Promise<UploadedObjects> {
    const { head, contentType, size: announced } = await readFileHead(target.conn, base, path)
    const max = maxPublishBytes(contentType, path)
    if (announced > max) throw tooLarge(announced, max)
    const { prefix, version } = versionOf(slug)
    const [size] = await copy(target, { scope, paths: [path], slug, version }, path)
    // The file may have grown between the two.
    if (size > max) {
        await removeFromMachine(target, prefix)
        throw tooLarge(size, max)
    }
    return { kind: 'file', storedOn: 'machine', storageKey: siteObjectKey(prefix, 0), files: null, contentType, size, title: decodedTitle(head, contentType, publishedFileName(path)) }
}

export async function copySiteOnMachine(target: MachineTarget, { base, scope, path: root }: Source, slug: string): Promise<UploadedObjects> {
    const files = await listSiteFiles(target.conn, base, root)
    const { head } = await readFileHead(target.conn, base, joinPath(root, SITE_ENTRY))
    const { prefix, version } = versionOf(slug)
    const sizes = await copy(target, { scope, paths: files.map(file => joinPath(root, file)), slug, version }, root)
    const grown = sizes.find(size => size > MAX_PUBLISH_BYTES)
    if (grown !== undefined) {
        await removeFromMachine(target, prefix)
        throw tooLarge(grown, MAX_PUBLISH_BYTES)
    }
    const contentType = siteContentType(SITE_ENTRY)
    return { kind: 'site', storedOn: 'machine', storageKey: prefix, files, contentType, size: sizes.reduce((sum, size) => sum + size, 0), title: decodedTitle(head, contentType, publishedFileName(root)) }
}
