import type { Context } from 'hono'
import { BRAIN_READER_HEADER, brainReaderPersonSchema, EVERY_PAGE, type BrainPageReader } from '@rerun/contracts'
import { badRequest } from '../lib/errors.js'

// The person the hub reads the Brain for, as it sent them. Without the header the hub reads for the
// workspace itself (an API key, its own jobs): every page.
export function brainReaderOf(c: Context): BrainPageReader {
    const raw = c.req.header(BRAIN_READER_HEADER)
    if (!raw) return EVERY_PAGE
    let parsed: unknown
    try {
        parsed = JSON.parse(raw)
    } catch {
        throw badRequest(`Invalid ${BRAIN_READER_HEADER} header.`)
    }
    const person = brainReaderPersonSchema.safeParse(parsed)
    if (!person.success) throw badRequest(`Invalid ${BRAIN_READER_HEADER} header.`)
    return { person: person.data }
}
