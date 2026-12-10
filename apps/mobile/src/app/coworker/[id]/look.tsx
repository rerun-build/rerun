import type { CoworkerLook } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchBoard } from '@/api/board'
import { fetchSavedCoworkerLook, setCoworkerLook } from '@/api/coworker'
import { listStickerIcons, shrinkStickerPicture } from '@/api/sticker-icons'
import { manageLock } from '@/auth/access'
import { useAuth } from '@/auth/AuthProvider'
import { CoworkerLookEditor } from '@/components/coworker/CoworkerLookEditor'
import { loadHub } from '@/data/hub-store'
import { cachedBoard } from '@/data/local-cache'
import { useStickerIcons } from '@/data/sticker-icons'
import { boardKey } from '@/data/useBoard'
import { useCoworkerAccess } from '@/data/useCoworkerAccess'

// A coworker's appearance, from its card: saved where the web saves it, so every buddy of the board,
// the web and the other phones wears it once the board is read again.
export default function CoworkerLookSheet() {
    const { id: agentId } = useLocalSearchParams<{ id: string }>()
    const { session, me } = useAuth()
    const t = useTranslations('mobileCoworker.look')
    const tCommon = useTranslations('mobileCommon')
    const caller = session && me ? { accessToken: session.access_token, workspaceId: me.workspace.id } : null
    const accessToken = caller?.accessToken
    const workspaceId = caller?.workspaceId
    // Read each time the sheet opens: the board's look is adapted to older builds, and saving it back
    // would drop a sticker or a free colour given on the web.
    const [saved, setSaved] = useState<{ look: CoworkerLook | null } | null>(null)
    useEffect(() => {
        if (!accessToken || workspaceId === undefined) return
        let current = true
        fetchSavedCoworkerLook({ accessToken, workspaceId }, agentId).then(
            look => current && setSaved({ look }),
            err => current && Alert.alert(t('readFailed'), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'), [{ text: t('close'), onPress: () => router.back() }]),
        )
        return () => {
            current = false
        }
    }, [accessToken, workspaceId, agentId, t, tCommon])
    const look = saved?.look ?? null
    const wornIcon = look?.sticker?.kind === 'icon' ? look.sticker.icon : null
    const icons = useStickerIcons(wornIcon ? [wornIcon] : [], caller, saved !== null)
    const lock = manageLock(useCoworkerAccess(agentId))
    const [saving, setSaving] = useState(false)
    const iconSvg = wornIcon ? (icons.get(wornIcon) ?? null) : null

    const save = (next: typeof look) => {
        if (!caller) return
        setSaving(true)
        setCoworkerLook(caller, agentId, next)
            // Saved already: a board that fails to read again is read on its next turn.
            .then(() => loadHub(boardKey(caller.workspaceId), () => fetchBoard(caller), cachedBoard(caller.workspaceId), { again: true }).catch(() => null))
            .then(() => router.back())
            .catch(err => {
                setSaving(false)
                Alert.alert(t('saveFailed'), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
            })
    }

    return (
        <CoworkerLookEditor
            key={saved ? 'read' : 'reading'}
            agentId={agentId}
            look={saved ? saved.look : undefined}
            iconSvg={iconSvg}
            listIcons={(q, offset) => (caller ? listStickerIcons(caller, q, offset) : Promise.reject(new Error(tCommon('errors.tryAgainShortly'))))}
            shrinkPicture={base64 => (caller ? shrinkStickerPicture(caller, base64) : Promise.reject(new Error(tCommon('errors.tryAgainShortly'))))}
            saving={saving}
            disabled={lock.locked || !saved}
            onCancel={() => router.back()}
            onSave={save}
        />
    )
}
