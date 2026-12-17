// A yes kept by this browser (or the desktop app's own storage): a card closed, a story seen. A storage
// that refuses (private mode, a full quota) reads as no.
export function readLocalFlag(key: string): boolean {
    try {
        return localStorage.getItem(key) === '1'
    } catch {
        return false
    }
}

export function setLocalFlag(key: string) {
    try {
        localStorage.setItem(key, '1')
    } catch {}
}
