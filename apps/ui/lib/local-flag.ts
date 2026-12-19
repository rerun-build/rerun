// A value kept by this browser (or the desktop app's own storage): a card closed, a story seen. A storage
// that refuses (private mode, a full quota) reads as nothing.
export function readLocalValue(key: string): string | null {
    try {
        return localStorage.getItem(key)
    } catch {
        return null
    }
}

export function setLocalValue(key: string, value: string) {
    try {
        localStorage.setItem(key, value)
    } catch {}
}

export function readLocalFlag(key: string): boolean {
    return readLocalValue(key) === '1'
}

export function setLocalFlag(key: string) {
    setLocalValue(key, '1')
}
