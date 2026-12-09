'use server'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import type { AcademyGuide } from '@/components/academy/academy'
import { landingUrl } from '@/lib/site'
import { selectMany } from '@/supabase/supabase-helpers'

// The client is a service role one, so RLS filters nothing: the date filter keeps drafts and
// scheduled videos out.
export async function listAcademyGuidesAction(): Promise<AcademyGuide[]> {
    const { supabase } = await requireWorkspaceContext()
    const { data, error } = await selectMany(
        supabase,
        'academy_videos',
        ['slug', 'title', 'summary', 'topic', 'video_url', 'duration_seconds'] as const,
        { published_at: { lte: new Date().toISOString() } },
        { column: 'published_at', ascending: false },
    )
    if (error) throw new Error(`academy_videos: ${error.message}`)
    return (data ?? []).map(row => ({
        slug: row.slug,
        title: row.title,
        summary: row.summary,
        topic: row.topic,
        videoUrl: row.video_url,
        durationSeconds: row.duration_seconds,
        pageUrl: landingUrl(`/academy/${row.slug}`),
    }))
}
