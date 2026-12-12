import { describe, expect, it } from 'vitest'

import { isDailyQuotaError, quotaUsedUpMessage } from './daily-quota'

// What YouTube answered a channel connected a minute earlier, through Composio's shared Google app (RER-1064).
const GOOGLE_QUOTA_BODY = '{\n  "error": {\n    "code": 403,\n    "message": "The request cannot be completed because you have exceeded your \\u003ca href=\\"/youtube/data/getting-started#quota\\"\\u003equota\\u003c/a\\u003e.",\n    "errors": [\n      {\n        "message": "The request cannot be completed because you have exceeded your \\u003ca href=\\"/youtube/data/getting-started#quota\\"\\u003equota\\u003c/a\\u003e.",\n        "domain": "youtube.quota",\n        "reason": "quotaExceeded"\n      }\n    ]\n  }\n}\n'

describe('a daily Google quota that is used up', () => {
    it('is told from the reason Google gives', () => {
        expect(isDailyQuotaError(GOOGLE_QUOTA_BODY)).toBe(true)
        expect(isDailyQuotaError('{"error":{"errors":[{"reason":"dailyLimitExceeded"}]}}')).toBe(true)
    })

    it.each([
        "Quota exceeded for quota metric 'Search Queries' and limit 'Search Queries per day' of service 'youtube.googleapis.com' for consumer 'project_number:1068312718386'.",
        "YouTube API did not provide upload URL. Status: 429. Response: Quota exceeded for quota metric 'Video Uploads' and limit 'Video Uploads per day' of service 'youtube.googleapis.com'",
    ])('is a per-day limit of the project, even sent as a 429: %s', text => {
        expect(isDailyQuotaError(text)).toBe(true)
    })

    it.each([
        "Quota exceeded for quota metric 'Queries' and limit 'Queries per minute per user' of service 'calendar-json.googleapis.com'",
        '{"error":{"code":403,"errors":[{"domain":"usageLimits","reason":"quotaExceeded","message":"Calendar usage limits exceeded."}]}}',
        "Access forbidden when fetching channel information for authenticated user 'me'.",
    ])('is not a per-minute limit, a per-user Calendar limit nor a refused access: %s', text => {
        expect(isDailyQuotaError(text)).toBe(false)
    })

    it('says when the quota comes back, in winter', () => {
        expect(quotaUsedUpMessage('YouTube', new Date('2026-12-11T18:39:14Z'))).toBe(
            "YouTube's daily API quota is used up. It resets at midnight Pacific time, in about 13 h. Do not call YouTube again before then: tell the user, and offer to do it after the reset.",
        )
    })

    it('counts the hours to midnight in Los Angeles on summer time too', () => {
        expect(quotaUsedUpMessage('YouTube', new Date('2026-07-01T20:00:00Z'))).toContain('in about 11 h.')
    })

    it('never promises less than an hour', () => {
        expect(quotaUsedUpMessage('YouTube', new Date('2026-12-12T07:55:00Z'))).toContain('in about 1 h.')
    })
})
