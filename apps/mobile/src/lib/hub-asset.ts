import { environment } from '@/config/environment'

// An icon of the catalog is a full URL, or a path the hub serves (`/services/gmail.svg`).
export function hubAssetUrl(path: string | null | undefined): string | null {
    if (!path) return null
    if (/^https?:\/\//i.test(path)) return path
    return path.startsWith('/') ? `${environment.apiUrl.replace(/\/$/, '')}${path}` : null
}
