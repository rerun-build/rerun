'use client'

import { track } from '@rerun/analytics/client'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { inviteOrganizationTeamMemberAction, listOrganizationTeamAction, revokeOrganizationTeamInvitationAction } from '@/ee/actions/organization.actions'
import { CONSOLE_GETTING_STARTED } from '@/ee/lib/organizations/console-routes'
import { useErrorText } from '@/hooks/useErrorText'

import { attempt } from '../attempt'
import { isEmail } from '../input'
import type { InviteTeammate } from '../team/InviteLine'
import { SCREEN_ROLE, type TeamInvite } from '../team/people'

export function welcomeHref(invited = 0): string {
    return `${CONSOLE_GETTING_STARTED}?${new URLSearchParams({ welcome: '1', ...(invited > 0 && { invited: String(invited) }) })}`
}

// The last step: each invitation leaves at once from the console's own invite line, and Continue also sends
// the address still typed in it. `line` is what holds that line: its form answers for itself, so whether it
// sent anything is read once its submit went through.
export function useTeamStep({ ownEmail }: { ownEmail: string | null }) {
    const errorText = useErrorText()
    const line = useRef<HTMLDivElement>(null)
    const sent = useRef(false)
    const leavesAfter = useRef(false)
    const [invites, setInvites] = useState<TeamInvite[]>([])
    const [typed, setTyped] = useState('')
    const [pressed, setPressed] = useState(false)
    const [sending, setSending] = useState(false)
    const [left, setLeft] = useState(false)
    const [cancelling, setCancelling] = useState<string | null>(null)
    const hasTyped = typed.trim() !== ''

    // The browser's back brings this page as it was left, its button still busy: read again, it is the console.
    useEffect(() => {
        const comeBack = (event: PageTransitionEvent) => {
            if (event.persisted) window.location.reload()
        }
        window.addEventListener('pageshow', comeBack)
        return () => window.removeEventListener('pageshow', comeBack)
    }, [])

    const leave = (invited: number) => {
        setLeft(true)
        window.location.assign(welcomeHref(invited))
    }

    const finish = (invited: number) => {
        track('white_label_start_team_sent', { count: invited }, { leavingPage: true })
        leave(invited)
    }

    const invite: InviteTeammate = async (email, role) => {
        sent.current = true
        const leaves = leavesAfter.current
        leavesAfter.current = false
        setSending(true)
        const result = await attempt(() => inviteOrganizationTeamMemberAction(email, role))
        if (!result.ok) {
            setSending(false)
            track('white_label_start_team_send_failed', { error_code: result.code ?? 'generic' })
            return result
        }
        track('white_label_start_team_invited', { role: SCREEN_ROLE[role] })
        setTyped('')
        // A link to hand over by hand keeps the person here until it is copied.
        if (leaves && !result.inviteUrl) {
            finish(invites.length + 1)
            return result
        }
        const team = await attempt(listOrganizationTeamAction)
        const now = new Date().toISOString()
        setInvites(known => (team.ok ? team.invitations : [...known, { id: '', email, role, createdAt: now, expiresAt: now, invitedBy: null }]))
        setSending(false)
        return result
    }

    const cancel = async ({ id }: TeamInvite) => {
        setCancelling(id)
        const result = await attempt(() => revokeOrganizationTeamInvitationAction(id))
        setCancelling(null)
        if (!result.ok) return void toast.error(errorText(result))
        setInvites(known => known.filter(other => other.id !== id))
        track('white_label_start_team_invite_canceled', {})
    }

    const next = () => {
        if (sending || left) return
        if (hasTyped) {
            leavesAfter.current = true
            return line.current?.querySelector('form')?.requestSubmit()
        }
        if (invites.length > 0) return finish(invites.length)
        setPressed(true)
        track('white_label_start_team_empty_pressed', {})
        line.current?.querySelector('input')?.focus()
    }

    const skip = () => {
        track('white_label_start_team_skipped', { had_typed: hasTyped }, { leavingPage: true })
        leave(invites.length)
    }

    const onSubmitted = () => {
        if (sent.current) return
        leavesAfter.current = false
        const email = typed.trim().toLowerCase()
        if (email && !sending) track('white_label_start_team_invalid', { reason: !isEmail(email) ? 'invalid' : email === ownEmail?.toLowerCase() ? 'own_email' : 'duplicate' })
    }

    return {
        line,
        invites,
        invite,
        cancel,
        cancelling,
        type: (value: string) => {
            setTyped(value)
            setPressed(false)
        },
        onSubmit: () => {
            sent.current = false
        },
        onSubmitted,
        missing: pressed && !hasTyped && invites.length === 0,
        ready: hasTyped || invites.length > 0,
        busy: sending || left,
        next,
        skip,
    }
}

export type TeamStepState = ReturnType<typeof useTeamStep>
