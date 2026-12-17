// A coworker's private database and the shared one of its Box.
export const DATABASE_TOOL_DEFS = [
    {
        name: 'list_tables',
        description:
            'Structure of the coworker private database: every table with its columns, SQLite types, primary keys and not-null flags. Each coworker has exactly one private database, persistent across runs. It is its own, not a lock: any coworker with a shell on the workspace machine can read its file. The workspace has a separate database every one of its coworkers shares: see list_space_tables.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' } },
            required: ['agentId'],
        },
    },
    {
        name: 'db_query',
        description: 'Run a read-only SELECT against the coworker private database and get the rows back. Use ? placeholders with `params` rather than pasting values into the SQL. Anything that writes is refused here — use db_execute.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string' },
                sql: { type: 'string', description: 'A single SELECT (or WITH … SELECT).' },
                params: { type: 'array', description: 'Values bound to the ? placeholders, in order.', items: {} },
                limit: { type: 'number', description: 'Max rows returned. Default 100, max 1000.' },
            },
            required: ['agentId', 'sql'],
        },
    },
    {
        name: 'db_execute',
        description:
            'Change the coworker private database: CREATE / ALTER / DROP a table, or INSERT / UPDATE / DELETE rows. This is how you give a coworker its tables up front instead of hoping it creates them on its first run. Pass one `sql` statement, or `statements` to run several atomically in a single transaction (the right way to lay out a schema), never both. It is plain SQLite, so column types are TEXT, INTEGER, REAL, BLOB or NUMERIC.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string' },
                sql: { type: 'string', description: 'A single statement.' },
                params: { type: 'array', description: 'Values bound to the ? placeholders in sql, in order.', items: {} },
                statements: {
                    type: 'array',
                    description: 'Several statements applied atomically, e.g. a whole schema.',
                    items: { type: 'object', properties: { sql: { type: 'string' }, params: { type: 'array', items: {} } }, required: ['sql'] },
                },
            },
            required: ['agentId'],
        },
    },

    {
        name: 'list_space_tables',
        description:
            'Structure of the database shared by every coworker of the workspace: every table with its columns, SQLite types, primary keys and not-null flags. It is separate from each coworker private database, and every coworker reads and writes it. Get the spaceId from list_spaces.',
        inputSchema: {
            type: 'object',
            properties: { spaceId: { type: 'string' } },
            required: ['spaceId'],
        },
    },
    {
        name: 'space_db_query',
        description: 'Run a read-only SELECT against the database shared by every coworker of the workspace and get the rows back. Use ? placeholders with `params` rather than pasting values into the SQL. Anything that writes is refused here — use space_db_execute.',
        inputSchema: {
            type: 'object',
            properties: {
                spaceId: { type: 'string' },
                sql: { type: 'string', description: 'A single SELECT (or WITH … SELECT).' },
                params: { type: 'array', description: 'Values bound to the ? placeholders, in order.', items: {} },
                limit: { type: 'number', description: 'Max rows returned. Default 100, max 1000.' },
            },
            required: ['spaceId', 'sql'],
        },
    },
    {
        name: 'space_db_execute',
        description:
            'Change the database shared by every coworker of the workspace: CREATE / ALTER / DROP a table, or INSERT / UPDATE / DELETE rows. This is how you lay out the common tables a group of coworkers works from, before any of them runs. Every coworker sees the result immediately, so prefer CREATE TABLE IF NOT EXISTS and do not drop a table the coworkers already fill. Pass one `sql` statement, or `statements` to run several atomically in a single transaction, never both. It is plain SQLite, so column types are TEXT, INTEGER, REAL, BLOB or NUMERIC.',
        inputSchema: {
            type: 'object',
            properties: {
                spaceId: { type: 'string' },
                sql: { type: 'string', description: 'A single statement.' },
                params: { type: 'array', description: 'Values bound to the ? placeholders in sql, in order.', items: {} },
                statements: {
                    type: 'array',
                    description: 'Several statements applied atomically, e.g. a whole schema.',
                    items: { type: 'object', properties: { sql: { type: 'string' }, params: { type: 'array', items: {} } }, required: ['sql'] },
                },
            },
            required: ['spaceId'],
        },
    },

] as const
