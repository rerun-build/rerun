'use client'

import { BrainSkillHistory } from '@/components/brain/BrainSkillHistory'
import { BrainNewSkill, BrainShareSkill, BrainSkillMissing, BrainSkillPage, BrainSkillsList } from '@/components/brain/BrainSkills'
import type { BrainSelection } from '@/components/brain/selection'
import { invalidateAllAgentSkillSummaries } from '@/hooks/useAgentSkillSummaries'
import type { BrainFiling } from '@/lib/brain/items'
import type { BrainSkill } from '@rerun/contracts'

type BrainSkillSelection = Extract<BrainSelection, { kind: 'skills' | 'skill' | 'skill-history' | 'new-skill' | 'share-skill' }>

type BrainSkillsPanelProps = {
    selection: BrainSkillSelection
    skills: BrainSkill[]
    filing: BrainFiling
    audienceAvailable: boolean
    editorsAvailable: boolean
    historyAvailable: boolean
    onSkillsChange: (update: (skills: BrainSkill[]) => BrainSkill[]) => void
    // Moves in the Brain as the sidebar does, closing it on a phone.
    onSelect: (next: BrainSelection) => void
    // Steps between a skill and its history, the sidebar left as it is.
    onNavigate: (next: BrainSelection) => void
}

// The Skills tab of the Brain: the list, one skill, its history, a new one, a coworker's to share.
export function BrainSkillsPanel({ selection, skills, filing, audienceAvailable, editorsAvailable, historyAvailable, onSkillsChange, onSelect, onNavigate }: BrainSkillsPanelProps) {
    const openSkills = () => onSelect({ kind: 'skills' })

    const savedSkill = (skill: BrainSkill) => {
        invalidateAllAgentSkillSummaries()
        onSkillsChange(current => (current.some(item => item.slug === skill.slug) ? current.map(item => (item.slug === skill.slug ? skill : item)) : [...current, skill].sort((a, b) => a.slug.localeCompare(b.slug))))
    }

    const createdSkill = (skill: BrainSkill) => {
        savedSkill(skill)
        onSelect({ kind: 'skill', slug: skill.slug })
    }

    const deletedSkill = (slug: string) => {
        invalidateAllAgentSkillSummaries()
        onSkillsChange(current => current.filter(item => item.slug !== slug))
        openSkills()
    }

    switch (selection.kind) {
        case 'skills':
            return <BrainSkillsList skills={skills} filing={filing} onOpen={slug => onSelect({ kind: 'skill', slug })} onShare={() => onSelect({ kind: 'share-skill' })} onNew={() => onSelect({ kind: 'new-skill' })} />
        case 'skill':
        case 'skill-history': {
            const skill = skills.find(item => item.slug === selection.slug)
            if (!skill) return <BrainSkillMissing slug={selection.slug} onOpenList={openSkills} />
            if (selection.kind === 'skill-history') return <BrainSkillHistory key={skill.slug} skill={skill} onOpenList={openSkills} onBack={() => onNavigate({ kind: 'skill', slug: skill.slug })} onRestored={savedSkill} />
            return (
                <BrainSkillPage
                    key={skill.slug}
                    skill={skill}
                    filing={filing}
                    audienceAvailable={audienceAvailable}
                    editorsAvailable={editorsAvailable}
                    historyAvailable={historyAvailable}
                    onOpenList={openSkills}
                    onHistory={() => onNavigate({ kind: 'skill-history', slug: skill.slug })}
                    onSaved={savedSkill}
                    onDeleted={deletedSkill}
                />
            )
        }
        case 'new-skill':
            return <BrainNewSkill onOpenList={openSkills} onCreated={createdSkill} />
        case 'share-skill':
            return <BrainShareSkill skills={skills} filing={filing} audienceAvailable={audienceAvailable} onOpenList={openSkills} onShared={savedSkill} />
    }
}
