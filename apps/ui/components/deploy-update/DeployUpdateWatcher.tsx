'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { onPageShownOrHidden, pageAttention } from '@/lib/desktop-shell/attention'
import { deployedBuildChanged, reloadAtMostEvery, VERSION_CHECK_INTERVAL_MS } from './deployed-build'
import { dismissUpdateAvailableToast, showUpdateAvailableToast } from './showUpdateAvailableToast'
import { UpdateRequiredDialog } from './UpdateRequiredDialog'

const ACTION_NOT_FOUND_HEADER = 'x-nextjs-action-not-found'
const CHUNK_LOAD_FAILURE = /Loading chunk|Failed to load chunk|ChunkLoadError/
const UNATTENDED_RELOAD_KEY = 'deploy-update-reloaded-at'
const UNATTENDED_RELOAD_COOLDOWN_MS = 10 * 60_000

// Nobody is looking at a hidden tab, so it catches up with the deploy on its own and its owner
// comes back to a working app instead of a failed action.
function reloadIfUnattended() {
    if (pageAttention() === 'hidden') reloadAtMostEvery(UNATTENDED_RELOAD_KEY, UNATTENDED_RELOAD_COOLDOWN_MS)
}

function isChunkLoadError(error: unknown) {
    if (!(error instanceof Error)) return false
    return error.name === 'ChunkLoadError' || CHUNK_LOAD_FAILURE.test(error.message)
}

export function DeployUpdateWatcher() {
    const t = useTranslations('layout.update')
    const [stale, setStale] = useState(false)

    useEffect(() => {
        const originalFetch = window.fetch
        // Callers usually swallow a failed server action in their own catch, so the stale deploy is
        // caught on the response itself, before Next turns it into an UnrecognizedActionError.
        window.fetch = async (...args) => {
            const response = await originalFetch(...args)
            if (response.headers.get(ACTION_NOT_FOUND_HEADER) === '1') setStale(true)
            return response
        }

        const onError = (event: ErrorEvent) => {
            if (isChunkLoadError(event.error)) setStale(true)
        }
        const onRejection = (event: PromiseRejectionEvent) => {
            if (isChunkLoadError(event.reason)) setStale(true)
        }
        window.addEventListener('error', onError)
        window.addEventListener('unhandledrejection', onRejection)

        return () => {
            window.fetch = originalFetch
            window.removeEventListener('error', onError)
            window.removeEventListener('unhandledrejection', onRejection)
        }
    }, [])

    useEffect(() => {
        if (stale) {
            dismissUpdateAvailableToast()
            reloadIfUnattended()
            return onPageShownOrHidden(reloadIfUnattended)
        }

        const checkVersion = async () => {
            if (!(await deployedBuildChanged())) return
            if (pageAttention() === 'hidden') reloadIfUnattended()
            else showUpdateAvailableToast({ title: t('available.title'), description: t('available.description'), reload: t('reload') })
        }

        const interval = window.setInterval(checkVersion, VERSION_CHECK_INTERVAL_MS)
        const stopWatching = onPageShownOrHidden(checkVersion)
        return () => {
            window.clearInterval(interval)
            stopWatching()
        }
    }, [stale, t])

    return <UpdateRequiredDialog open={stale} />
}
