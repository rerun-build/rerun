import { brainPageMarkdown, type BrainPageReader } from '@rerun/contracts'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { zipDate } from '../files/zip.js'
import { readablePageFile, readablePages } from './pages.js'

// Every page the reader may read, one `<slug>.md` each, written as a page downloaded alone. Pages are
// text of a few kilobytes, so the archive is built in memory.
export async function exportPagesZip(reader: BrainPageReader): Promise<Uint8Array> {
    const files: Zippable = {}
    for (const { slug } of await readablePages(reader)) {
        const page = await readablePageFile(slug, reader)
        if (!page) continue
        files[`${slug}.md`] = [strToU8(brainPageMarkdown(page)), { mtime: zipDate(new Date(page.updatedAt)) }]
    }
    return zipSync(files, { level: 6 })
}
