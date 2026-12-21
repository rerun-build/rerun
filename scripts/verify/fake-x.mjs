// A stand-in for X (its OAuth 2.0 sign-in and the API calls of the managed X app), so the X connection
// runs in `verify:ui` without an X developer account nor a cent spent. The hub reaches it through
// RERUN_X_API_URL=http://127.0.0.1:<port>, with any RERUN_X_CLIENT_ID / RERUN_X_CLIENT_SECRET.
//
//   node scripts/verify/fake-x.mjs <port>
//
// What it was sent is read back at GET /_calls: the posts, messages and uploads, newest last.
import { createServer } from 'node:http'

const PORT = Number(process.argv[2] ?? 4620)
const TOKEN = 'fake-x-access-token'
const ME = { id: '1888000000000000001', username: 'rerun_test', name: 'Rerun Test' }
const calls = []
let nextId = 1900000000000000000n

function json(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
}

const readBody = req =>
    new Promise(resolve => {
        const chunks = []
        req.on('data', chunk => chunks.push(chunk))
        req.on('end', () => resolve(Buffer.concat(chunks)))
    })

// X shortens every link of a stored post through t.co, which is what bills it as a post with a URL, and
// ends a post with images on one more t.co link to them.
const shortened = text => text.replace(/https?:\/\/\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|build|io|dev|org|net|fr)\b\S*/gi, () => 'https://t.co/fake')

const posts = count => Array.from({ length: count }, (_, i) => ({ id: String(nextId + BigInt(i)), text: `Mention ${i + 1} of @${ME.username}`, author_id: `20000${i}` }))

createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
    const path = url.pathname
    if (path === '/_calls') return json(res, 200, calls)
    if (path === '/i/oauth2/authorize') {
        const back = new URL(url.searchParams.get('redirect_uri'))
        back.searchParams.set('code', 'fake-x-code')
        back.searchParams.set('state', url.searchParams.get('state') ?? '')
        res.writeHead(302, { location: back.toString() })
        return res.end()
    }
    if (path === '/2/oauth2/token') {
        if (!(req.headers.authorization ?? '').startsWith('Basic ')) return json(res, 401, { error: 'unauthorized_client', error_description: 'Missing valid authorization header' })
        return json(res, 200, { token_type: 'bearer', access_token: TOKEN, refresh_token: 'fake-x-refresh-token', expires_in: 7200, scope: 'tweet.read tweet.write users.read dm.read dm.write media offline.access' })
    }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(res, 401, { title: 'Unauthorized', detail: 'Unauthorized', type: 'about:blank', status: 401 })
    const body = await readBody(req)

    if (path === '/2/users/me') return json(res, 200, { data: ME })
    if (path.startsWith('/2/users/by/username/')) return json(res, 200, { data: { id: '1888000000000000099', username: path.split('/').pop(), name: 'Someone' } })
    if (/^\/2\/users\/\d+\/mentions$/.test(path)) {
        const data = posts(Math.min(Number(url.searchParams.get('max_results') ?? 10), 3))
        return json(res, 200, { data, includes: { users: data.map(post => ({ id: post.author_id, username: `fan${post.author_id}` })) }, meta: { result_count: data.length } })
    }
    if (/^\/2\/users\/\d+\/tweets$/.test(path)) return json(res, 200, { data: posts(2), meta: { result_count: 2 } })
    if (path === '/2/dm_events') return json(res, 200, { data: [{ id: 'dm1', event_type: 'MessageCreate', text: 'Hi!', sender_id: '20000' }], meta: { result_count: 1 } })
    if (path === '/2/media/upload' && req.method === 'POST') {
        calls.push({ kind: 'upload', bytes: body.length })
        return json(res, 200, { data: { id: `media${calls.length}`, media_key: `3_media${calls.length}` } })
    }
    if (path === '/2/tweets' && req.method === 'POST') {
        const sent = JSON.parse(body.toString() || '{}')
        const id = String(nextId++)
        calls.push({ kind: 'post', id, ...sent })
        const mediaLink = sent.media?.media_ids?.length ? ' https://t.co/media' : ''
        return json(res, 201, { data: { id, text: `${shortened(sent.text ?? '')}${mediaLink}` } })
    }
    if (/^\/2\/tweets\/\d+$/.test(path) && req.method === 'DELETE') {
        calls.push({ kind: 'delete', id: path.split('/').pop() })
        return json(res, 200, { data: { deleted: true } })
    }
    if (/^\/2\/tweets\/\d+$/.test(path)) return json(res, 200, { data: { id: path.split('/').pop(), text: 'A post', author_id: ME.id } })
    const dm = /^\/2\/dm_conversations\/with\/(\d+)\/messages$/.exec(path)
    if (dm && req.method === 'POST') {
        calls.push({ kind: 'dm', to: dm[1], ...JSON.parse(body.toString() || '{}') })
        return json(res, 201, { data: { dm_conversation_id: `c-${dm[1]}`, dm_event_id: `e${calls.length}` } })
    }
    return json(res, 404, { title: 'Not Found Error', detail: path, type: 'https://api.x.com/2/problems/resource-not-found' })
}).listen(PORT, '127.0.0.1', () => console.log(`fake X on http://127.0.0.1:${PORT}`))
