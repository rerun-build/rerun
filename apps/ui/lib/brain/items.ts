import { brainFolderAncestors, parseBrainAuthor, type BrainBox, type BrainCoworker, type BrainFileMeta, type BrainPageSummary } from '@rerun/contracts'

export type { BrainBox, BrainCoworker }

// What the Brain knows of the workspace's Boxes, to file its pages and files under them.
export type BrainFiling = { boxes: BrainBox[]; coworkers: BrainCoworker[]; files: BrainFileMeta[] }

export const EMPTY_FILING: BrainFiling = { boxes: [], coworkers: [], files: [] }

// Who first put a page in the Brain; a page from before the Brain kept that reads its last author.
export function addedByOf(page: Pick<BrainPageSummary, 'createdBy' | 'updatedBy'>): string {
    return page.createdBy ?? page.updatedBy
}

// The coworker that wrote an item, itself or through one of its routines.
export function agentHandleOfAuthor(author: string): string | null {
    const parsed = parseBrainAuthor(author)
    return parsed.kind === 'agent' || parsed.kind === 'routine' ? parsed.handle : null
}

export function coworkerOfAuthor(author: string | null | undefined, coworkers: BrainCoworker[]): BrainCoworker | null {
    const handle = author ? agentHandleOfAuthor(author) : null
    if (!handle) return null
    return coworkers.find(coworker => coworker.handle === handle) ?? null
}

// A file inside an imported folder carries the folder's filing when it has none of its own.
export function fileMetaOf(path: string, files: BrainFileMeta[]): BrainFileMeta | null {
    const byPath = new Map(files.map(file => [file.path, file]))
    for (const candidate of [path, ...brainFolderAncestors(path).reverse()]) {
        const meta = byPath.get(candidate)
        if (meta) return meta
    }
    return null
}

export function allTags(pages: Pick<BrainPageSummary, 'tags'>[], files: Pick<BrainFileMeta, 'tags'>[]): string[] {
    return [...new Set([...pages, ...files].flatMap(item => item.tags))].sort()
}
