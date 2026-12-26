import type { Client } from '@libsql/client'
import { brainDbDir, brainDbPath } from '../config/paths.js'
import { latestVersion, migrateSqlite, type SqliteMigration } from './ladder.js'
import { openStore } from './sqlStore.js'
import * as frozen from './frozen/brain-db.js'

const STORE_KEY = 'brain'

// A schema change is a new step at the end, never an edit to a shipped one: see `db/ladder.ts`. Its body
// lives in `frozen/brain-db.ts`. A file from before the ladder sits at version 0 with the baseline
// tables already there.
export const BRAIN_DB_MIGRATIONS: SqliteMigration[] = [
    { version: 1, id: 'baseline', up: frozen.baseline },
    { version: 2, id: 'proposal-headline', up: frozen.proposalHeadline },
    {
        // Tags, first author and Box of each page and file. The pages' own copy lives in their
        // frontmatter; a page written before keeps the author of its oldest revision as its creator.
        // brain_agent_boxes is the hub's copy of which Box each coworker sits in.
        version: 3,
        id: 'item-tags-and-box',
        up: frozen.itemTagsAndBox,
    },
    {
        // The vector index weighed about 40 times the chunks it indexed (617 MB for 1,932 chunks),
        // while comparing the query with every embedding takes a few milliseconds at that size and
        // finds the exact nearest passages instead of approximate ones. A fresh file still gets the
        // index from the baseline, empty, and loses it here. An older engine opening the file
        // afterwards searches it by keywords only.
        version: 4,
        id: 'drop-vector-index',
        up: frozen.dropChunkVectorIndex,
    },
    {
        // The versions of the skills of the Brain, and the copy of who uses and edits them that the
        // engine last wrote. An older engine opening the file ignores both tables.
        version: 5,
        id: 'brain-skill-history',
        up: frozen.brainSkillHistory,
    },
    {
        // Deleting a page left its versions behind, and a page created later at the same slug got
        // them back (RER-1709). Deleting now takes them; this clears what earlier deletions left. An
        // older engine opening the file only misses history no page shows.
        version: 6,
        id: 'forget-deleted-page-history',
        up: frozen.forgetDeletedPageHistory,
    },
    {
        // Who reads each page, the index's copy of its frontmatter: null is the whole workspace, which
        // every page written before was. An older engine opening the file ignores the column and shows
        // every page to everyone.
        version: 7,
        id: 'brain-page-access',
        up: frozen.brainPageAccess,
    },
]

export const BRAIN_DB_VERSION = latestVersion(BRAIN_DB_MIGRATIONS)

let ready: Promise<Client> | null = null

export function getBrainDb(): Promise<Client> {
    if (!ready) {
        ready = openStore(STORE_KEY, brainDbPath(), brainDbDir())
            .then(async client => {
                await migrateSqlite(client, BRAIN_DB_MIGRATIONS, brainDbPath())
                return client
            })
            .catch(e => {
                ready = null
                throw e
            })
    }
    return ready
}
