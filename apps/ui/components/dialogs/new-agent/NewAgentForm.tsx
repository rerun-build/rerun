'use client'

import { Orb } from '@rerun/ui/foreman'
import { type AgentSuggestion, BrowseTemplates, Composer, type ConnectorCatalog, Floor, ForYouCards, SUGGESTION_CARDS, type JobReader, type JobReading, type NewAgentDraft, type NewAgentRequest, OrbLight, ROOM_FADE, roomFloorLight, useFollow, useNewAgentDraft } from '@rerun/ui/new-agent'
import { useTranslations } from 'next-intl'
import { type ReactNode, type RefObject, useRef } from 'react'

const ORB_SIZE = 56

// What a capture needs and a user never does: a draft and its reading to open on, the element the
// pointer rests on, the cursor drawn in its place, and a caret drawn in the field.
export type NewAgentStill = { draft: NewAgentDraft; reading?: JobReading; aim?: string; cursorRef?: RefObject<HTMLElement | null>; drawnCaret?: boolean; overlay?: ReactNode }

// The Orb is the only light in the dialog, and it follows the pointer. The question and its field
// are one block; the suggestions sit a clear step below, and the templates a step further, as the
// other way in.
//
// Nothing is created here: `onCreate` receives the agent as described, and whoever owns the dialog
// sends it to the board to be placed, with the model it put in `modelSlot`.
export function NewAgentForm({ suggestions, suggestionsHeading, catalog, read, onCreate, onBrowseTemplates, modelSlot, still, timeZone }: { suggestions: AgentSuggestion[]; suggestionsHeading?: string; catalog: ConnectorCatalog | null; read: JobReader; onCreate: (agent: NewAgentRequest) => void; onBrowseTemplates: () => void; modelSlot?: ReactNode; still?: NewAgentStill; timeZone?: string | null }) {
    const t = useTranslations('dialogs.newAgent')
    const rootRef = useRef<HTMLDivElement>(null)
    const anchorRef = useRef<HTMLSpanElement>(null)
    const gaze = useFollow({ rootRef, anchorRef, cursorRef: still?.cursorRef, aim: still?.aim })
    const { name, described, pending, editing, composer, forYou } = useNewAgentDraft({ suggestions, shown: SUGGESTION_CARDS, read, onCreate, seed: still, timeZone })

    return (
        <div ref={rootRef} className="relative isolate flex min-h-0 flex-1 flex-col items-center overflow-x-hidden overflow-y-auto bg-background px-4 sm:h-full sm:overflow-hidden sm:px-10">
            {/* Sits a little above the middle of the dialog, where the eye puts the centre. */}
            <div className="relative flex w-full max-w-[700px] flex-col items-center pt-6 pb-8 sm:my-auto sm:pt-0 sm:pb-12">
                <div className="hidden sm:contents">
                    <Floor fade={ROOM_FADE} lights={[roomFloorLight(described)]} style={{ top: ORB_SIZE / 2 }} />
                    <OrbLight focused={described} top={ORB_SIZE / 2} className="z-10" />
                </div>
                <div className="relative z-20">
                    <span ref={anchorRef} aria-hidden className="absolute top-1/2 start-1/2" />
                    <div style={{ transform: 'translate(var(--orb-x, 0px), var(--orb-y, 0px))' }}>
                        <Orb state={pending ? 'thinking' : 'listening'} size={ORB_SIZE} gaze={gaze} />
                    </div>
                </div>
                <h2 className="mt-5 text-center font-heading text-2xl font-medium tracking-tight">{name ? t('headingNamed', { name }) : t('heading')}</h2>
                <Composer {...composer} catalog={catalog} modelSlot={modelSlot} drawnCaret={Boolean(still?.drawnCaret) && !editing} className="mt-6 w-full" />
                <ForYouCards {...forYou} heading={suggestionsHeading} catalog={catalog} className="mt-9 w-full" />
                <BrowseTemplates onBrowse={onBrowseTemplates} className="mt-7 w-full" />
            </div>
            {still?.overlay}
        </div>
    )
}
