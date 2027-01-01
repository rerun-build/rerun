'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { uploadOrganizationCoworkerImageAction } from '@/ee/actions/organization.actions'
import { useErrorText } from '@/hooks/useErrorText'
import { LOGO_MAX_BYTES } from '@/lib/workspace/logo-input'

import { attempt } from '../attempt'
import { coworkerImageProblem } from '../input'

// A picture is hosted as soon as it is picked, and joins the profile when its window is saved.
export function useExpertUpload(folder: 'expert-cover' | 'expert-work', onHosted: (url: string) => void) {
    const t = useTranslations('organization.brand.images.problems')
    const errorText = useErrorText()
    const [uploading, setUploading] = useState(false)
    const [problem, setProblem] = useState<string | null>(null)

    const upload = async ([file]: File[]) => {
        if (!file || uploading) return
        const unfit = coworkerImageProblem(file)
        setProblem(unfit && t(unfit, { name: file.name, max: LOGO_MAX_BYTES / (1024 * 1024) }))
        if (unfit) return
        const form = new FormData()
        form.set('folder', folder)
        form.set('image', file)
        setUploading(true)
        const result = await attempt(() => uploadOrganizationCoworkerImageAction(form))
        setUploading(false)
        if (result.ok) onHosted(result.url)
        else setProblem(errorText(result))
    }

    return { uploading, problem, upload }
}
