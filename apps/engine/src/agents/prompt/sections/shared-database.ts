import type { PromptKind, PromptSection } from '../context.js'
import { section } from '../section.js'

const FOREMAN_SHARED_DATABASE_NOTE =
    'The workspace has one shared SQL database that every coworker reads and writes, through shared_db_query, shared_db_execute and shared_db_schema. Read it freely to answer the user. Write to it only when the user asked for it, and never DROP or ALTER a table, nor DELETE rows, without their approval.'

const CHECKIN_SHARED_DATABASE_NOTE = 'The workspace has one shared SQL database that every coworker reads and writes. You read it here with shared_db_query and shared_db_schema.'

// A coworker's rules for the shared database are in its shared_db_ tools: its section only carries the schema.
const SHARED_DATABASE_NOTES: Record<PromptKind, string> = { coworker: '', foreman: FOREMAN_SHARED_DATABASE_NOTE, checkin: CHECKIN_SHARED_DATABASE_NOTE }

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
    tools.sharedDb ? section('shared_database', [SHARED_DATABASE_NOTES[kind], sharedDbSchema].filter(Boolean).join('\n\n')) : ''
