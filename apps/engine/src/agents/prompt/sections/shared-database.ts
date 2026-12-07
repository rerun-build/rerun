import type { PromptKind, PromptSection } from '../context.js'
import { section } from '../section.js'

const SHARED_DATABASE_NOTE =
    'Besides your private database, this workspace has one shared SQL database that every coworker here reads and writes, through shared_db_query, shared_db_execute and shared_db_schema. Your private database stays the default. Put data in the shared one only when another coworker of this workspace is expected to read or write it, or when the user asked for a dataset that belongs to the whole workspace: a common catalog, a queue several coworkers work through, a record the team keeps together. When you hesitate, choose private, because that choice is reversible and the other one is not. Never keep the same data in both: a table has one home, so if it belongs in the other database, move it and delete the original rather than copying it. You are not alone in there, so treat every table you did not create as someone else\'s work: call shared_db_schema before you create anything, extend an existing table with ALTER TABLE ADD COLUMN rather than recreating it, always CREATE TABLE IF NOT EXISTS because the table may not exist yet on this workspace, and never DROP or ALTER a table you did not create nor DELETE rows you did not insert unless the user explicitly asks. Name a shared table after its domain (leads, invoices), never after yourself, because a table named after a coworker is a private table sitting in a shared file. When your instructions say "your database" or "the database" without qualifying it, they mean your private one. A script opening RERUN_SHARED_DB must run PRAGMA busy_timeout = 5000 first and keep its transactions short, because other coworkers write to that file at the same time.'

const FOREMAN_SHARED_DATABASE_NOTE =
    'The workspace has one shared SQL database that every coworker reads and writes, through shared_db_query, shared_db_execute and shared_db_schema. Read it freely to answer the user. Write to it only when the user asked for it, and never DROP or ALTER a table, nor DELETE rows, without their approval.'

const CHECKIN_SHARED_DATABASE_NOTE = 'The workspace has one shared SQL database that every coworker reads and writes. You read it here with shared_db_query and shared_db_schema.'

const SHARED_DATABASE_NOTES: Record<PromptKind, string> = { coworker: SHARED_DATABASE_NOTE, foreman: FOREMAN_SHARED_DATABASE_NOTE, checkin: CHECKIN_SHARED_DATABASE_NOTE }

// The private schema grows with one agent, the shared one grows with the whole workspace and is paid on
// every run of every agent, so it is the only one we cap.
export const SHARED_SCHEMA_BUDGET = {
    maxTables: 40,
    maxChars: 4000,
    columnsLeftOut: (n: number) =>
        n === 1
            ? 'The table below is listed without its columns: call shared_db_schema to see them before you use it.'
            : `The ${n} tables below are listed without their columns: call shared_db_schema to see them before you use one.`,
}

export const sharedDatabaseSection: PromptSection = ({ kind, tools, sharedDbSchema }) =>
    tools.sharedDb ? section('shared_database', `${SHARED_DATABASE_NOTES[kind]}${sharedDbSchema ? `\n\n${sharedDbSchema}` : ''}`) : ''
