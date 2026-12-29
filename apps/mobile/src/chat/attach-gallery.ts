import { NativeModule, requireOptionalNativeModule } from 'expo'

export type GalleryItem = { id: string; video: boolean }
export type GalleryFile = { uri: string; name: string; mimeType: string; size: number; durationSeconds?: number; previewUri?: string }

declare class AttachGalleryModule extends NativeModule {
    embedded: boolean
    read(id: string): Promise<GalleryFile>
    release(ids: string[]): void
}

// Only in a binary built with it.
const AttachGallery = requireOptionalNativeModule<AttachGalleryModule>('AttachGallery')

// Whether the system draws its gallery inside the app: every iPhone, Android from 14 on once updated.
export const GALLERY_EMBEDDED = AttachGallery?.embedded ?? false

// The file of an item picked in the gallery, once the phone has it.
export async function readGalleryItem(id: string): Promise<GalleryFile> {
    if (!AttachGallery) throw new Error('No gallery in this build')
    return AttachGallery.read(id)
}

// The same photo may be picked for one question and attached to another: its copy goes with the last of them.
const holds = new Map<string, number>()

export function holdGalleryItem(id: string) {
    holds.set(id, (holds.get(id) ?? 0) + 1)
}

export function releaseGalleryItem(id: string) {
    const left = (holds.get(id) ?? 1) - 1
    if (left > 0) return void holds.set(id, left)
    holds.delete(id)
    AttachGallery?.release([id])
}
