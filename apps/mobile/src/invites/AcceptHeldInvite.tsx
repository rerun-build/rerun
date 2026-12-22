import { useNavigationContainerRef } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { acceptInvitation } from '@/api/account'
import { useAuth } from '@/auth/AuthProvider'
import { environment } from '@/config/environment'
import { messageOf } from '@/data/useAiConnections'
import { backToHome } from '@/notifications/PushRouting'

import { forgetInvite, isSameServer, usePendingInvite } from './invite-link'

// Mounted once the person is signed in: the invitation their link opened is accepted, as the web's
// invitation page accepts it, and the phone moves to the workspace it joined, on its Home. An invitation
// of another server is not asked for here: the person is told where to sign in.
export function AcceptHeldInvite() {
    const invite = usePendingInvite()
    const { session, switchWorkspace } = useAuth()
    const t = useTranslations('mobileHome.workspace')
    const navigation = useNavigationContainerRef()
    const accessToken = session?.access_token
    const acceptedFor = useRef<string | null>(null)

    useEffect(() => {
        if (!invite || !accessToken || acceptedFor.current === invite.id) return
        acceptedFor.current = invite.id
        if (invite.server && !isSameServer(invite.server, environment.apiUrl)) {
            Alert.alert(t('joinFailed'), t('otherServer', { host: new URL(invite.server).host }))
            forgetInvite(invite.id)
            return
        }
        acceptInvitation({ accessToken }, invite.token)
            .then(
                async ({ workspaceId }) => {
                    await switchWorkspace(workspaceId)
                    if (navigation.isReady()) backToHome(navigation)
                },
                error => Alert.alert(t('joinFailed'), messageOf(error))
            )
            .catch(error => console.warn('[invite] switching to the joined workspace failed', error))
            .finally(() => forgetInvite(invite.id))
    }, [invite, accessToken, switchWorkspace, navigation, t])

    return null
}
