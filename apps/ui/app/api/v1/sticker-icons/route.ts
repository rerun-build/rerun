import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { loadStickerIconNames, loadStickerIconSvg, POPULAR_STICKER_ICONS } from '@rerun/cloud/sticker-icons'
import { matchesEveryWord, mobileApi, STICKER_ICON_PAGE, stickerIconWords } from '@rerun/contracts'

// The pack never changes under a build of the hub: the app keeps a page a day.
const CACHE_CONTROL = 'private, max-age=86400'

// Popular first, as the web's picker shows them, then the rest of the pack.
async function orderedNames(): Promise<readonly string[]> {
    const names = await loadStickerIconNames()
    const popular = POPULAR_STICKER_ICONS.filter(name => names.includes(name))
    const shown = new Set(popular)
    return [...popular, ...names.filter(name => !shown.has(name))]
}

export const GET = apiRoute(mobileApi.listStickerIcons, { auth: 'user' }, async ({ query }) => {
    const all = await orderedNames()
    const found = query.q ? all.filter(name => matchesEveryWord(stickerIconWords(name), query.q!)) : all
    const page = found.slice(query.offset, query.offset + STICKER_ICON_PAGE)
    const drawn = await Promise.all(page.map(async name => ({ name, svg: await loadStickerIconSvg(name) })))
    const icons = drawn.flatMap(({ name, svg }) => (svg ? [{ name, svg }] : []))
    return Response.json({ total: found.length, icons }, { headers: { 'Cache-Control': CACHE_CONTROL } })
})
