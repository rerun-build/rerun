import { requireOptionalNativeModule } from 'expo'

// Saving to the photos needs expo-media-library in the build: an older build hides the target.
type MediaLibrary = typeof import('expo-media-library/legacy')

const native = requireOptionalNativeModule('ExpoMediaLibrary')
// eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when the build has its native side, which its import would require at once
const library: MediaLibrary | null = native ? (require('expo-media-library/legacy') as MediaLibrary) : null

export const canSaveImage = library !== null

// false when the person did not let the app add to the photos.
export async function saveImage(uri: string): Promise<boolean> {
    if (!library) return false
    const { granted } = await library.requestPermissionsAsync(true)
    if (!granted) return false
    await library.saveToLibraryAsync(uri)
    return true
}
