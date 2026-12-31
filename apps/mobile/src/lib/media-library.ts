import { requireOptionalNativeModule } from 'expo'

type MediaLibrary = typeof import('expo-media-library/legacy')

const native = requireOptionalNativeModule('ExpoMediaLibrary')

// null in a build made before expo-media-library was added to it.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when the build has its native side, which its import would require at once
export const mediaLibrary: MediaLibrary | null = native ? (require('expo-media-library/legacy') as MediaLibrary) : null
