const FOLDER_PREFIX = 'folder:'

export const folderPlace = (id: string) => `${FOLDER_PREFIX}${id}` as const

export function folderOfPlace(place: string): string | null {
    return place.startsWith(FOLDER_PREFIX) ? place.slice(FOLDER_PREFIX.length) : null
}
