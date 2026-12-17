import { setBestEffortReporter } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Database } from '@/app/api/database.types'

import { accountEmail } from './account-email'

function authAnswering(answer: { data: { user: { email?: string } | null }; error: { status: number } | null }) {
    const getUserById = vi.fn(async () => answer)
    return { client: { auth: { admin: { getUserById } } } as unknown as SupabaseClient<Database>, getUserById }
}

afterEach(() => setBestEffortReporter(null))

describe('accountEmail', () => {
    it('gives the email the account signs in with, a phone placeholder included', async () => {
        const { client, getUserById } = authAnswering({ data: { user: { email: '33612345678@phone.rerun.build' } }, error: null })
        expect(await accountEmail(client, 'user-1')).toBe('33612345678@phone.rerun.build')
        expect(getUserById).toHaveBeenCalledWith('user-1')
    })

    it('answers null for an account that is gone, without reporting it', async () => {
        const reporter = vi.fn()
        setBestEffortReporter(reporter)
        const { client } = authAnswering({ data: { user: null }, error: { status: 404 } })
        expect(await accountEmail(client, 'gone')).toBeNull()
        expect(reporter).not.toHaveBeenCalled()
    })

    it('reports any other failure of Auth instead of throwing it', async () => {
        const reporter = vi.fn()
        setBestEffortReporter(reporter)
        const failure = { status: 500 }
        const { client } = authAnswering({ data: { user: null }, error: failure })
        expect(await accountEmail(client, 'user-1')).toBeNull()
        expect(reporter).toHaveBeenCalledWith(failure, 'account email not read', { userId: 'user-1' })
    })
})
