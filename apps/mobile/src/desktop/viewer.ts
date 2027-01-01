import { hubPath, mobilePages } from '@rerun/contracts'

import { environment } from '@/config/environment'

// The hub's bare viewer page. The socket goes in the fragment, which no request carries.
export function viewerUrl(socketUrl: string, mode: 'watch' | 'drive'): string {
    return `${environment.apiUrl}${hubPath(mobilePages.desktopViewer, {})}#socket=${encodeURIComponent(socketUrl)}&mode=${mode}`
}

export const typeScript = (text: string) => `window.rerunDesktop && window.rerunDesktop.type(${JSON.stringify(text)}); true;`

export const keyScript = (keysym: number, code: string) => `window.rerunDesktop && window.rerunDesktop.key(${keysym}, ${JSON.stringify(code)}); true;`

// Asks the viewer page for small JPEG copies of the screen, `width` pixels wide, or stops them.
export const mirrorScript = (width: number | null) => `window.rerunDesktop && window.rerunDesktop.mirror && window.rerunDesktop.mirror(${width !== null}, ${width ?? 0}); true;`

// What the viewer page tells the app. `reached` comes with `disconnected`: false when the screen never
// came, so asking again would only wait as long again. An older hub leaves it out.
export function messageOf(data: string): { type?: unknown; uri?: unknown; reached?: unknown } {
    try {
        const parsed: unknown = JSON.parse(data)
        return typeof parsed === 'object' && parsed !== null ? parsed : {}
    } catch {
        return {}
    }
}
