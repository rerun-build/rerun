import { mediaLibrary } from '@/lib/media-library'

export const canSaveImage = mediaLibrary !== null

// false when the person did not let the app add to the photos.
export async function saveImage(uri: string): Promise<boolean> {
    if (!mediaLibrary) return false
    const { granted } = await mediaLibrary.requestPermissionsAsync(true)
    if (!granted) return false
    await mediaLibrary.saveToLibraryAsync(uri)
    return true
}
