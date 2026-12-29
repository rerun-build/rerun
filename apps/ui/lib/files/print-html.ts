// Opens the browser's print window on a piece of the page under its title, where "Save as PDF" writes
// the file. It is printed from a hidden frame with the app's own styles, in the light theme; the browser
// offers the title as the file's name.
export function printHtml(title: string, html: string): void {
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;inset-inline-end:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
    document.body.appendChild(frame)
    const doc = frame.contentDocument
    const view = frame.contentWindow
    if (!doc || !view) {
        frame.remove()
        return
    }

    doc.open()
    doc.write('<!doctype html><html class="light"><head><meta charset="utf-8"></head><body></body></html>')
    doc.close()
    doc.title = title
    doc.documentElement.lang = document.documentElement.lang
    doc.documentElement.dir = document.documentElement.dir
    const styles = [...document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style')].map(node => doc.importNode(node, true))
    doc.head.append(...styles)
    const page = doc.createElement('style')
    page.textContent = '@page{margin:18mm}body{background:#fff;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}'
    doc.head.append(page)

    const article = doc.createElement('article')
    const heading = doc.createElement('h1')
    heading.className = 'mb-6 text-3xl font-semibold text-foreground'
    heading.textContent = title
    article.innerHTML = html
    article.prepend(heading)
    for (const node of article.querySelectorAll('[contenteditable]')) node.removeAttribute('contenteditable')
    doc.body.append(article)

    const remove = () => setTimeout(() => frame.remove(), 0)
    view.addEventListener('afterprint', remove, { once: true })
    // The print window opens once the copied stylesheets are read, or it would print an unstyled page.
    const sheets = styles.filter((node): node is HTMLLinkElement => node instanceof HTMLLinkElement)
    const loaded = (sheet: HTMLLinkElement) =>
        new Promise<void>(resolve => {
            sheet.addEventListener('load', () => resolve(), { once: true })
            sheet.addEventListener('error', () => resolve(), { once: true })
        })
    void Promise.all(sheets.map(loaded)).then(() => {
        view.focus()
        view.print()
    })
}
