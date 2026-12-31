// The email addresses of the coworkers. Read only: who may write to a coworker is changed in the app.
export const EMAIL_TOOL_DEFS = [
    {
        name: 'list_email_settings',
        description:
            "The email settings of every coworker you can reach, the Chief of Staff first, in one read: its `address` (null while it has none yet), `senderName` (null when it signs with its own name), `allowedSenders` (the \"Also allowed\" list: outside addresses, or whole domains written @company.com), `unknownSenders` (the \"Anyone else\" setting: `ask` keeps a stranger's mail waiting for a person, `ignore` never reads it) and `level`: `open` (members and allowedSenders are read, unknownSenders decides for the rest), `strict` (only allowedSenders are read) or `off` (no mail at all). unknownSenders counts only at `open`. `workspaceReceives` false means the workspace switched mail off for everyone, whatever each coworker says; `disabled` marks a deactivated coworker, which receives nothing. Read only: these settings are changed in the Rerun app, by clicking the coworker's address on its card.",
        inputSchema: { type: 'object', properties: {} },
    },
] as const
