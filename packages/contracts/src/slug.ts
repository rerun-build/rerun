const ENGINE_SLUG_MAX = 64

export function slugify(input: string, options: { maxLength?: number } = {}): string {
    const slug = input
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    return options.maxLength === undefined ? slug : slug.slice(0, options.maxLength).replace(/-+$/, '')
}

// The folder the engine files a skill, a schedule or a trigger under, and the slug the hub predicts
// for it. Cut without trimming the dash the cut may leave: folders already on disk were named so.
export function engineSlug(name: string): string {
    return slugify(name).slice(0, ENGINE_SLUG_MAX)
}
