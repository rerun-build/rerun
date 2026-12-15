'use server'

import { requireLightSessionActor } from '@/app/api/_auth/access'
import { framingAllowed } from '@/lib/browser/framing'
import { discardBody } from '@/lib/net/discard-body'
import { fetchPublic } from '@/lib/net/public-fetch'

const PROBE_TIMEOUT_MS = 5_000

// Whether a link from the chat can be shown in Rerun's browser window. The browser hides a refused
// frame's answer from the page, so the server reads the site's headers first. A plain http link in an
// https app, a host out of reach or a probe that fails is shown as refused, with the way out, rather
// than as a blank window. `url` is where the link's redirects landed: the window shows that site.
export async function probeFramingAction(url: string, appOrigin: string): Promise<{ framable: boolean; url: string }> {
    await requireLightSessionActor()
    try {
        if (new URL(url).protocol !== 'https:' && new URL(appOrigin).protocol === 'https:') return { framable: false, url }
        const response = await fetchPublic(url, { headers: { accept: 'text/html' } }, { timeoutMs: PROBE_TIMEOUT_MS })
        discardBody(response)
        return { framable: framingAllowed(response.headers, appOrigin), url: response.url || url }
    } catch {
        return { framable: false, url }
    }
}
