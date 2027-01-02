import type { AgentVariables } from '@/components/agent/AgentVariables'
import type { CoworkerBackupsProps } from '@/components/agent/backups/CoworkerBackups'
import type { CoworkerRoutesProps } from '@/components/agent/routes/CoworkerRoutes'
import type { SharedLinksListProps } from '@/components/agent/share/SharedLinksList'
import type { EngineVerbosity } from '@/lib/engine/types'
import type { ComponentProps, ReactNode } from 'react'

export type InstructionsSetting = {
    // `soul`: what the coworker is, `own`: what one member asks of the Chief of Staff.
    kind: 'soul' | 'own'
    value: string
    // Writes the text at once and answers the error to show, null once it is saved.
    onSave: (value: string) => Promise<string | null>
    readOnlyReason?: string
}

// Everything the General tab shows. A setting left out has no row: its kind, the plan or the machine
// does not offer it, or there is nothing in it yet (no variable, no link).
export type AgentSettingsProps = {
    // Why most of the settings are missing: the coworker is inactive, or its engine does not answer.
    notice?: ReactNode
    name: string
    onRename: (name: string) => void
    // Why the coworker cannot be changed by this person.
    readOnlyReason?: string
    active?: { on: boolean; busy: boolean; disabledReason?: string; onChange: (on: boolean) => void }
    instructions?: InstructionsSetting
    verbosity?: { value: EngineVerbosity; onChange: (value: EngineVerbosity) => void }
    // `loading` keeps the row in its place while its value is read.
    routes?: CoworkerRoutesProps | 'loading'
    backups?: CoworkerBackupsProps | 'loading'
    access?: { summary: string; onManage?: () => void }
    links?: SharedLinksListProps
    // What the reads of this group say when one of them fails.
    accessError?: ReactNode
    variables?: ComponentProps<typeof AgentVariables>
    notifications: { value: string; onOpen: () => void }
    // Wraps the button that deletes it with its confirmation.
    remove?: { disabledReason?: string; confirm: (button: ReactNode) => ReactNode }
    // The floating bar of unsaved changes.
    bar?: ReactNode
}

export type AgentSettingsDetail = 'routes' | 'backups' | 'links' | 'variables'
