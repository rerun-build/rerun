import { describe, expect, it } from 'vitest'

import { samplesOf } from '@/test/samples'
import { LINEAR_BUDGET_MS, elapsedWarmMs } from '@/test/time-budget'
import { GOOGLE_DRIVE_SCOPE } from './drive-scope.googledrive'

const fieldsOf = (fields: string) => GOOGLE_DRIVE_SCOPE.scopeArgs('GOOGLEDRIVE_FIND_FILE', { q: 'x', fields }).fields

describe('the Google Drive scope on the fields of a search', () => {
    it('asks for what places each file, in the list the pattern found', () => {
        const placing = ['parents', 'mimeType', 'shortcutDetails']
        const reference = (fields: string) =>
            fields.replace(/files\(([^)]*)\)/, (_, inner: string) => {
                const asked = inner.split(',').map(field => field.trim())
                return `files(${[inner, ...placing.filter(field => !asked.includes(field))].filter(Boolean).join(',')})`
            })
        for (const fields of samplesOf(['files(', ')', '(', ',', 'id', 'parents', ' ', 'x'], 20_000, 10)) expect(fieldsOf(fields), fields).toBe(reference(fields))
        expect(fieldsOf('nextPageToken,files(id,name,parents)')).toBe('nextPageToken,files(id,name,parents,mimeType,shortcutDetails)')
    })

    it('reads long fields once', () => {
        expect(elapsedWarmMs(() => fieldsOf('files('.repeat(20_000)), () => fieldsOf('files(id)'))).toBeLessThan(LINEAR_BUDGET_MS)
    })
})
