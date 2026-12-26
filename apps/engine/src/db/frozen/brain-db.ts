import type { Client } from '@libsql/client'
import { dropVectorIndex } from './vector-index.js'

// The steps of the brain.db ladder, frozen as they shipped: same rule as `frozen/system-db.ts`.

// The markdown files in brain/ are the source of truth; everything here is either rebuilt from them
// (pages, chunks, links) or only exists here (proposals, revisions).
const BRAIN_DDL = `
CREATE TABLE IF NOT EXISTS brain_pages (
    slug TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    type TEXT NOT NULL,
    hash TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS brain_chunks (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL,
    heading TEXT NOT NULL,
    ordinal INTEGER NOT NULL,
    content TEXT NOT NULL,
    text_hash TEXT NOT NULL,
    embedding F32_BLOB(1536)
);
CREATE INDEX IF NOT EXISTS brain_chunks_slug_idx ON brain_chunks(slug);
CREATE INDEX IF NOT EXISTS brain_chunks_vec_idx ON brain_chunks(libsql_vector_idx(embedding));

CREATE VIRTUAL TABLE IF NOT EXISTS brain_chunks_fts USING fts5(content, chunk_id UNINDEXED);

CREATE TABLE IF NOT EXISTS brain_links (
    from_slug TEXT NOT NULL,
    to_slug TEXT NOT NULL,
    PRIMARY KEY (from_slug, to_slug)
);
CREATE INDEX IF NOT EXISTS brain_links_to_idx ON brain_links(to_slug);

CREATE TABLE IF NOT EXISTS brain_proposals (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    session_id TEXT NOT NULL,
    slug TEXT NOT NULL,
    mode TEXT NOT NULL,
    title TEXT NOT NULL,
    type TEXT NOT NULL,
    content TEXT NOT NULL,
    reason TEXT NOT NULL,
    sources_json TEXT NOT NULL,
    base_hash TEXT,
    fingerprint TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'proposed',
    created_at TEXT NOT NULL,
    decided_at TEXT,
    decided_by TEXT
);
CREATE INDEX IF NOT EXISTS brain_proposals_status_idx ON brain_proposals(status);
CREATE INDEX IF NOT EXISTS brain_proposals_fingerprint_idx ON brain_proposals(fingerprint);

CREATE TABLE IF NOT EXISTS brain_revisions (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    hash TEXT NOT NULL,
    author TEXT NOT NULL,
    proposal_id TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS brain_revisions_slug_idx ON brain_revisions(slug, created_at);
`

async function addColumn(client: Client, table: string, column: string, type: string): Promise<void> {
    const existing = await client.execute(`PRAGMA table_info('${table}')`)
    if (existing.rows.some(r => r.name === column)) return
    await client.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
}

export async function baseline(client: Client): Promise<void> {
    await client.executeMultiple(BRAIN_DDL)
}

export async function proposalHeadline(client: Client): Promise<void> {
    await addColumn(client, 'brain_proposals', 'headline', 'TEXT')
    await addColumn(client, 'brain_proposals', 'highlights_json', 'TEXT')
}

export async function itemTagsAndBox(client: Client): Promise<void> {
    await addColumn(client, 'brain_pages', 'tags_json', 'TEXT')
    await addColumn(client, 'brain_pages', 'created_by', 'TEXT')
    await addColumn(client, 'brain_pages', 'space_id', 'TEXT')
    await client.execute(`
                UPDATE brain_pages SET created_by = COALESCE(
                    (SELECT r.author FROM brain_revisions r WHERE r.slug = brain_pages.slug ORDER BY r.created_at ASC, r.rowid ASC LIMIT 1),
                    updated_by
                ) WHERE created_by IS NULL`)
    await addColumn(client, 'brain_proposals', 'tags_json', 'TEXT')
    await addColumn(client, 'brain_proposals', 'space_id', 'TEXT')
    await client.executeMultiple(`
                CREATE TABLE IF NOT EXISTS brain_files (
                    path TEXT PRIMARY KEY,
                    tags_json TEXT NOT NULL DEFAULT '[]',
                    created_by TEXT,
                    space_id TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS brain_files_space_idx ON brain_files(space_id);
                CREATE TABLE IF NOT EXISTS brain_agent_boxes (
                    agent_id TEXT PRIMARY KEY,
                    space_id TEXT
                );
            `)
}

export function dropChunkVectorIndex(client: Client): Promise<void> {
    return dropVectorIndex(client, 'brain_chunks_vec_idx')
}

// Every version of each skill of the Brain, its whole folder in `files_json` (path to the hash of its
// content), each content kept once in `brain_skill_blobs`, and the last copy of `.brain-skills.json`
// the engine wrote: what a change made outside the Brain is put back to.
export async function brainSkillHistory(client: Client): Promise<void> {
    await client.executeMultiple(`
                CREATE TABLE IF NOT EXISTS brain_skill_revisions (
                    id TEXT PRIMARY KEY,
                    slug TEXT NOT NULL,
                    hash TEXT NOT NULL,
                    files_json TEXT NOT NULL,
                    author TEXT,
                    kind TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS brain_skill_revisions_slug_idx ON brain_skill_revisions(slug, created_at);
                CREATE TABLE IF NOT EXISTS brain_skill_blobs (
                    hash TEXT PRIMARY KEY,
                    content BLOB NOT NULL
                );
                CREATE TABLE IF NOT EXISTS brain_skill_meta (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    content TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
            `)
}

// The versions and the decided proposals that deleted pages left behind. An index with no page at all
// is one never rebuilt from disk rather than a Brain emptied by hand, so nothing goes then.
export async function forgetDeletedPageHistory(client: Client): Promise<void> {
    const indexed = await client.execute('SELECT 1 FROM brain_pages LIMIT 1')
    if (!indexed.rows.length) return
    await client.batch(
        [
            `DELETE FROM brain_proposals WHERE status != 'proposed'
                 AND slug IN (SELECT slug FROM brain_revisions WHERE slug NOT IN (SELECT slug FROM brain_pages))`,
            'DELETE FROM brain_revisions WHERE slug NOT IN (SELECT slug FROM brain_pages)',
        ],
        'write'
    )
}

export async function brainPageAccess(client: Client): Promise<void> {
    await addColumn(client, 'brain_pages', 'access_json', 'TEXT')
}
