import { SERVICE_BROWSE_MAX, type ServiceSearchResultView } from '@rerun/contracts'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { browseServices, searchServices } from '@/api/services'
import { useAuth } from '@/auth/AuthProvider'
import { AppCatalog } from '@/components/coworker/AppCatalog'
import { webHost } from '@/config/environment'
import { useCoworkerManageLock } from '@/data/useCoworkerAccess'
import { useVaultAccounts } from '@/data/useVaultAccounts'
import { addService } from '@/lib/add-service'

const DEBOUNCE_MS = 300
const PAGE_SIZE = 60

// The list read for one query. `nextOffset` counts the catalog rows asked for so far, the paid apps the
// hub leaves out included; null once the catalog is read to its end, and for a search.
type Answer = { query: string; services: ServiceSearchResultView[]; nextOffset: number | null }

export default function CoworkerCatalogScreen() {
    const { id: agentId, name = '' } = useLocalSearchParams<{ id: string; name?: string }>()
    const { session, me } = useAuth()
    const t = useTranslations('mobileCoworker.catalog')
    const tCommon = useTranslations('mobileCommon')
    const lock = useCoworkerManageLock(agentId)
    const vault = useVaultAccounts(agentId)
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const [query, setQuery] = useState('')
    const [answer, setAnswer] = useState<Answer | null>(null)
    const [failedQuery, setFailedQuery] = useState<string | null>(null)
    const [loadingMore, setLoadingMore] = useState(false)
    const [addingSlug, setAddingSlug] = useState<string | null>(null)
    // Bumped when the page comes back on screen, so an app added one level down shows as added.
    const [reads, setReads] = useState(0)
    const answerRef = useRef(answer)
    const asked = query.trim()

    useEffect(() => {
        answerRef.current = answer
    }, [answer])

    useFocusEffect(useCallback(() => setReads(count => count + 1), []))

    useEffect(() => {
        if (!accessToken || !workspaceId || reads === 0) return
        const caller = { accessToken, workspaceId }
        const controller = new AbortController()
        // Read again on coming back, the catalog keeps every page already read so its list stays in place.
        const kept = answerRef.current
        const limit = Math.min(SERVICE_BROWSE_MAX, Math.max(PAGE_SIZE, !asked && kept?.query === '' ? (kept.nextOffset ?? SERVICE_BROWSE_MAX) : 0))
        const timer = setTimeout(
            () => {
                const read = asked ? searchServices(caller, agentId, asked, controller.signal) : browseServices(caller, agentId, { offset: 0, limit }, controller.signal)
                read.then(
                    found => {
                        setAnswer({ query: asked, services: found, nextOffset: !asked && found.length > 0 ? limit : null })
                        setFailedQuery(null)
                    },
                    () => !controller.signal.aborted && setFailedQuery(asked)
                )
            },
            asked ? DEBOUNCE_MS : 0
        )
        return () => {
            clearTimeout(timer)
            controller.abort()
        }
    }, [accessToken, workspaceId, agentId, asked, reads])

    const loadMore = () => {
        const offset = answer?.query === '' ? answer.nextOffset : null
        if (!accessToken || !workspaceId || offset === null || offset === undefined || loadingMore) return
        setLoadingMore(true)
        browseServices({ accessToken, workspaceId }, agentId, { offset, limit: PAGE_SIZE })
            .then(page =>
                setAnswer(current =>
                    current?.query === '' && current.nextOffset === offset ? { ...current, services: [...current.services, ...page], nextOffset: page.length > 0 ? offset + PAGE_SIZE : null } : current
                )
            )
            .catch(() => {})
            .finally(() => setLoadingMore(false))
    }

    const markRow = (slug: string, installStatus: 'active' | 'needs_auth') =>
        setAnswer(current => current && { ...current, services: current.services.map(service => (service.slug === slug ? { ...service, installed: installStatus === 'active', installStatus } : service)) })

    const openSetup = (service: ServiceSearchResultView) => router.push({ pathname: '/coworker/[id]/add-app', params: { id: agentId, slug: service.slug, name: service.name } })

    const add = async (service: ServiceSearchResultView) => {
        if (!accessToken || !workspaceId || addingSlug || lock.locked) return
        if (service.requiresSecrets || vault.accountsFor(service.slug).length > 0) return openSetup(service)
        setAddingSlug(service.slug)
        try {
            const outcome = await addService({ accessToken, workspaceId }, agentId, service.slug, {})
            if (outcome.status === 'added') markRow(service.slug, 'active')
            // The app is on the coworker, waiting for its sign-in: the row says so, as its Apps page does.
            else if (outcome.status === 'cancelled') markRow(service.slug, 'needs_auth')
            else if (outcome.status === 'needs_config') openSetup(service)
            else if (outcome.status === 'web_only') Alert.alert(service.name, t('webOnly', { host: webHost }))
            else if (outcome.status === 'error') Alert.alert(t('addFailed', { name: service.name }), outcome.message)
        } catch (err) {
            Alert.alert(t('addFailed', { name: service.name }), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
        } finally {
            setAddingSlug(null)
        }
    }

    const shown = answer?.query === asked ? answer.services : null

    return (
        <AppCatalog
            name={name}
            services={shown}
            failed={failedQuery === asked}
            query={query}
            onQuery={setQuery}
            addingSlug={addingSlug}
            locked={lock.locked}
            loadingMore={loadingMore}
            onEndReached={loadMore}
            onAdd={add}
            onBack={() => router.back()}
        />
    )
}
