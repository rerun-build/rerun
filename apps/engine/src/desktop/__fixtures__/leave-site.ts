import { createServer, type IncomingMessage } from 'node:http'

// A small site with what makes real forms hard to fill: a list drawn with plain divs, a read-only date
// picked in a calendar, a rich text description over a hidden textarea, a field in a frame, a sign-in by
// password, and a form that leaves the page as it is sent.
export type LeaveSite = { url: string; sent: Array<Record<string, string>>; rename: (from: string, to: string) => void; signOut: () => void; close: () => Promise<void> }

const SIGN_IN = `<h1>Sign in</h1><form method="post" action="/session">
<label for="email">Email</label><input id="email" name="email" type="email">
<label for="password">Password</label><input id="password" name="password" type="password">
<button>Sign in</button></form>`

const HOME = '<h1>Calendar</h1><a href="/new">New event</a>'

const NEW_EVENT = `<h1>New event</h1><form method="post" action="/events">
<div><label for="name">Name *</label><input id="name" name="name" autocomplete="off"></div>
<div><div>Starts</div><input id="starts" name="starts" readonly placeholder="Pick a date"><div id="cal" hidden style="position:absolute;background:#fff;border:1px solid;padding:8px;z-index:5"></div></div>
<div><div>Calendar</div><div id="list" style="cursor:pointer;border:1px solid;width:200px">Choose one</div><div id="choices" hidden style="position:absolute;background:#fff;border:1px solid;z-index:5"><div style="cursor:pointer">Personal</div><div style="cursor:pointer">Team</div></div><input type="hidden" name="calendar" id="calendar"></div>
<div><label for="room">Room</label><select id="room" name="room"><option>None</option><option>Blue room</option></select></div>
<div><span id="dl">Description</span><div id="rich" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="dl" style="border:1px solid;min-height:40px"></div><textarea name="description" id="description" style="display:none"></textarea></div>
<div><label><input type="checkbox" name="notify" value="yes"> Tell the team</label></div>
<iframe src="/note" style="width:400px;height:60px"></iframe>
<button id="create">Create</button></form>
<script>
const $ = id => document.getElementById(id)
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']
let shown = new Date(2027, 0, 1)
function draw() {
  const days = new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate()
  $('cal').innerHTML = '<button type="button" aria-label="Previous month">‹</button><b>' + MONTHS[shown.getMonth()] + ' ' + shown.getFullYear() + '</b><button type="button" aria-label="Next month">›</button><div>' + Array.from({ length: days }, (_, i) => '<button type="button" class="day">' + (i + 1) + '</button>').join('') + '</div>'
  const [previous, next] = $('cal').querySelectorAll('[aria-label]')
  previous.onclick = () => { shown.setMonth(shown.getMonth() - 1); draw() }
  next.onclick = () => { shown.setMonth(shown.getMonth() + 1); draw() }
  for (const day of $('cal').querySelectorAll('.day')) day.onclick = () => { $('starts').value = MONTHS[shown.getMonth()].slice(0, 3) + ' ' + day.textContent + ', ' + shown.getFullYear(); $('cal').hidden = true }
}
$('starts').onclick = () => { $('cal').hidden = false; draw() }
$('list').onclick = () => { $('choices').hidden = !$('choices').hidden }
for (const choice of $('choices').children) choice.onclick = () => { $('list').textContent = choice.textContent; $('calendar').value = choice.textContent; $('choices').hidden = true }
$('rich').oninput = () => { $('description').value = $('rich').innerText }
</script>`

// Goes to the next page on its own, long after it was asked to save.
const SLOW = `<h1>Settings</h1><button onclick="setTimeout(() => { location.href = '/new' }, 2500)">Save</button>`

const PAY = `<h1>Pay</h1><form method="post" action="/events">
<label for="amount">Amount</label><input id="amount" name="amount">
<label for="number">Card number</label><input id="number" autocomplete="cc-number">
<label for="code">Security code</label><input id="code">
<button>Pay</button></form>`

const PAGES: Record<string, string> = { '/new': NEW_EVENT, '/slow': SLOW, '/pay': PAY }

const NOTE = '<label for="note">Private note</label><input id="note">'

const page = (body: string): string => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Leave</title></head><body>${body}</body></html>`

async function formOf(request: IncomingMessage): Promise<Record<string, string>> {
    let body = ''
    for await (const chunk of request) body += String(chunk)
    return Object.fromEntries(new URLSearchParams(body))
}

export async function openLeaveSite({ asksPassword = true } = {}): Promise<LeaveSite> {
    const sent: LeaveSite['sent'] = []
    const renamed: Array<[string, string]> = []
    let session = 1
    const server = createServer((request, response) => {
        const show = (body: string) => response.writeHead(200, { 'content-type': 'text/html' }).end(renamed.reduce((html, [from, to]) => html.replaceAll(from, to), page(body)))
        const answer = async () => {
            const form = await formOf(request)
            if (request.url === '/session') return response.writeHead(303, { location: '/', 'set-cookie': `session=${session}; path=/; max-age=86400` }).end()
            if (request.url === '/note') return show(NOTE)
            if (asksPassword && !request.headers.cookie?.includes(`session=${session}`)) return show(SIGN_IN)
            if (request.url !== '/events') return show(PAGES[request.url ?? ''] ?? HOME)
            sent.push(form)
            return show('<h1>Event created</h1>')
        }
        void answer()
    })
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    const address = server.address()
    return {
        url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/`,
        sent,
        rename: (from, to) => void renamed.push([from, to]),
        signOut: () => void session++,
        // A tab still open keeps its connection, which a plain close would wait for.
        close: () =>
            new Promise<void>(done => {
                server.close(() => done())
                server.closeAllConnections()
            }),
    }
}
