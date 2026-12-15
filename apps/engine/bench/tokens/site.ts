// A small shop site on localhost that the `browse` scenario reads in the browser. Every page is built
// from code, the same on every run, and `setSiteVersion` changes a few of them between two turns: the
// same page read twice then differs by one line, or by everything, which is what a diff of the browser
// is measured on.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const BREADS = ['Sourdough loaf', 'Baguette', 'Kouign-amann tray', 'Rye loaf 1 kg', 'Brioche', 'Croissant box', 'Buckwheat crêpes', 'Far breton', 'Pain au levain', 'Fougasse']
const SHOPS = ['Brest Siam', 'Brest Recouvrance', 'Quimper Kerfeunteun', 'Lorient Merville', 'Vannes Port', 'Morlaix Viaduc']

let version = 1

export function setSiteVersion(next: number): void {
    version = next
}

const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1>${body}<p><a href="/catalog">Catalog</a> · <a href="/stock">Stock</a> · <a href="/news">News</a></p></body></html>`

// The stock of the kouign-amann tray at the shop of Brest Siam drops from 42 to 17 at version 2.
function stockPage(): string {
    const rows = BREADS.flatMap((bread, b) =>
        SHOPS.map((shop, s) => {
            const n = b * SHOPS.length + s
            const units = bread === 'Kouign-amann tray' && shop === 'Brest Siam' ? (version >= 2 ? 17 : 42) : n % 9 === 4 ? 3 : 20 + ((n * 7) % 31)
            return `<tr><td>${bread}</td><td>${shop}</td><td>${units}</td><td>Shelf ${String.fromCharCode(65 + (n % 6))}${(n % 12) + 1}, restocked by the morning team of the shop</td></tr>`
        }),
    )
    return page('Stock by shop', `<p>Units on the shelves at opening time, one line per bread and shop.</p><table><tr><th>Bread</th><th>Shop</th><th>Units</th><th>Where</th></tr>${rows.join('')}</table>`)
}

// The rye loaf goes from 4.20 € to 4.65 € at version 3.
function catalogPage(): string {
    const items = Array.from({ length: 120 }, (_, i) => {
        const bread = BREADS[i % BREADS.length]
        const name = i < BREADS.length ? bread : `${bread}, batch ${Math.floor(i / BREADS.length) + 1}`
        const price = name === 'Rye loaf 1 kg' ? (version >= 3 ? '4.65' : '4.20') : (1.1 + ((i * 37) % 53) / 10).toFixed(2)
        return `<li><strong>${name}</strong>: ${price} € — baked in Brest every morning with flour from the Minoterie Kerlann, sold in all six shops while stocks last.</li>`
    })
    return page('Catalog', `<p>Prices include VAT.</p><ul>${items.join('')}</ul>`)
}

// The whole article is replaced at version 4: a diff would be larger than the page.
function newsPage(): string {
    const headline = version >= 4 ? 'Pain de Mer opens its seventh shop in Concarneau' : 'Flour delivery strike planned for 3 February'
    const topic = version >= 4 ? 'the new shop in Concarneau, its oven and its team of nine bakers' : 'the strike of the flour lorries and the stock the shops keep for it'
    const paragraphs = Array.from({ length: 60 }, (_, i) => `<p>Paragraph ${i + 1} on ${topic}: the shops of the chain adapt their orders, the bakers plan the week ahead, and the customers are told at the counter what changes for them this month.</p>`)
    return page(headline, paragraphs.join(''))
}

const PAGES = new Map<string, () => string>([
    ['/stock', stockPage],
    ['/catalog', catalogPage],
    ['/news', newsPage],
])

export async function startSite(): Promise<{ url: string; close: () => Promise<void> }> {
    const server = createServer((req, res) => {
        const render = PAGES.get((req.url ?? '/').split('?')[0]!)
        res.writeHead(render ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' })
        res.end(render ? render() : page('Not found', '<p>No such page.</p>'))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    return { url: `http://127.0.0.1:${port}`, close: () => new Promise(resolve => server.close(() => resolve())) }
}
