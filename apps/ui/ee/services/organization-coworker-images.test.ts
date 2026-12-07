import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { BASE_COWORKER_IMAGES } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

const MIGRATION = path.join(process.cwd(), '../../supabase/migrations/20261207150000_organization_coworker_images.sql')

function migrationDefault(): unknown {
    const sql = readFileSync(MIGRATION, 'utf8')
    const json = /default '(\[[\s\S]*?\])'::jsonb/.exec(sql)?.[1]
    if (!json) throw new Error('The migration no longer sets the library by default')
    return JSON.parse(json)
}

describe('the base library of coworker images', () => {
    it('is the one the migration gives every organization', () => {
        expect(migrationDefault()).toEqual(BASE_COWORKER_IMAGES)
    })

    it('is served by the app, image by image', () => {
        for (const { url } of BASE_COWORKER_IMAGES) expect(existsSync(path.join(process.cwd(), 'public', url)), url).toBe(true)
    })
})
