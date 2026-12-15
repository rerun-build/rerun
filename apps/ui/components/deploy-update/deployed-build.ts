const BUILD_SHA = process.env.NEXT_PUBLIC_BUILD_SHA

export const VERSION_CHECK_INTERVAL_MS = 5 * 60_000

/** Whether the server now runs another build than the one this page was loaded from. */
export async function deployedBuildChanged(): Promise<boolean> {
    try {
        const response = await fetch('/api/version', { cache: 'no-store' })
        if (!response.ok) return false
        const { buildSha } = (await response.json()) as { buildSha?: string }
        return Boolean(buildSha) && buildSha !== BUILD_SHA
    } catch {
        return false
    }
}

// The cooldown keeps a build that never matches its own /api/version from reloading in a loop.
export function reloadAtMostEvery(key: string, cooldownMs: number): void {
    const reloadedAt = Number(sessionStorage.getItem(key))
    if (Date.now() - reloadedAt < cooldownMs) return
    sessionStorage.setItem(key, String(Date.now()))
    window.location.reload()
}
