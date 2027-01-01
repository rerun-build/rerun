import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'

export const THUMBNAIL_SCOPE = 'published-thumbnail'

// Relative: the web app reads it on whatever host it is open on, an organization's included.
export function publishedThumbnailPath(workspaceId: number, slug: string, thumbnailKey: string): string {
    const version = thumbnailKey.split('/')[1] ?? ''
    return `/api/files/raw?${new URLSearchParams({ scope: THUMBNAIL_SCOPE, slug, v: version, [WORKSPACE_PARAM]: String(workspaceId) })}`
}

// The mobile app loads an image by its full address, and signs it only on the hub it talks to.
export function withThumbnailOrigin<File extends { thumbnailUrl: string | null }>(file: File, origin: string): File {
    return file.thumbnailUrl?.startsWith('/') ? { ...file, thumbnailUrl: `${origin}${file.thumbnailUrl}` } : file
}
