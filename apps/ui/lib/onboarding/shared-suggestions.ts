import type { AgentSuggestion } from '@rerun/ui/new-agent'

// The first tasks several industries offer: each list gives its own id.
export const SEO_SUGGESTION: Omit<AgentSuggestion, 'id'> = {
    title: 'Automate my SEO',
    description: 'The fixes worth doing, ranked, with the briefs.',
    name: 'SEO Assistant',
    kickoff: "Audit my website's SEO. List the ten highest-impact fixes ranked by effort, then draft the content briefs for the pages that need one.",
    apps: ['google-search-console', 'ahrefs'],
}

export const INBOX_SUGGESTION: Omit<AgentSuggestion, 'id'> = {
    title: 'Triage my inbox',
    description: 'What needs you today, with the replies drafted.',
    name: 'Inbox Triage',
    kickoff: 'Help me get through my inbox. Ask me which account to work on, then sort what arrives, tell me what actually needs me today, and draft the replies I can send as they are.',
    apps: ['gmail'],
}

export const RESEARCH_SUGGESTION: Omit<AgentSuggestion, 'id'> = {
    title: 'Research things for me',
    description: 'A briefing you can act on, with the sources.',
    name: 'Research Assistant',
    kickoff: 'I want you to research topics for me. Ask me what to look into first, then read around it and come back with a briefing I can act on, with the sources.',
    apps: ['perplexity'],
}

export const MEETING_NOTES_SUGGESTION: Omit<AgentSuggestion, 'id'> = {
    title: 'Turn my meetings into tasks',
    description: 'Notes, and who owes what by when.',
    name: 'Meeting Notes',
    kickoff: 'Turn my meetings into notes and tasks. Ask me where the recordings or transcripts land, then summarise each one and list who owes what by when.',
    apps: ['fathom', 'notion'],
}

export const DAILY_BRIEF_SUGGESTION: Omit<AgentSuggestion, 'id'> = {
    title: 'Brief me every morning',
    description: 'Your day: meetings, emails and what is due.',
    name: 'Daily Brief',
    kickoff: 'Every morning, tell me what my day looks like: my meetings, the emails that need me, and what is due.',
    apps: ['google-calendar', 'gmail', 'slack'],
}

export const FOLLOW_UPS_SUGGESTION: Omit<AgentSuggestion, 'id'> = {
    title: 'Chase what I am waiting on',
    description: 'Who owes you an answer, and the nudge to send.',
    name: 'Follow-up Chaser',
    kickoff: 'Keep track of what I am waiting on. Every morning, tell me who owes me an answer and draft the nudge for each of them.',
    apps: ['gmail', 'slack'],
}

export const WEEKLY_REPORT_SUGGESTION: Omit<AgentSuggestion, 'id'> = {
    title: 'Build my weekly report',
    description: 'The numbers pulled and written up, every Friday.',
    name: 'Report Builder',
    kickoff: "Every Friday, pull the week's numbers from my spreadsheet and write the report I send to the team.",
    apps: ['google-sheets', 'slack'],
}
