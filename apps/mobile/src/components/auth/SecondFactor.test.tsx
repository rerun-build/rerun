import { fireEvent, render } from '@testing-library/react-native'
import type { Session } from '@supabase/supabase-js'

import type { SecondStepMethods } from '@/auth/second-step'
import { SecondFactor } from '@/components/auth/SecondFactor'

const mockRead = jest.fn<Promise<SecondStepMethods>, [Session]>()
jest.mock('@/auth/second-step', () => ({ readSecondStepMethods: (session: Session) => mockRead(session) }))

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))

const sessionOf = (token: string) => ({ access_token: token }) as Session

// Opened while Supabase was out of reach, the screen only knows the backup codes (RER-2106).
it('asks for the other methods again when the person goes back to them, never on its own', async () => {
    mockRead.mockResolvedValueOnce({ appFactorId: null, hasPasskeys: false }).mockResolvedValue({ appFactorId: 'app', hasPasskeys: false })
    const view = await render(<SecondFactor session={sessionOf('expired')} onSignOut={() => {}} />)
    await view.findByText('Use a backup code')

    await view.rerender(<SecondFactor session={sessionOf('fresh')} onSignOut={() => {}} />)
    expect(mockRead).toHaveBeenCalledTimes(1)

    await fireEvent.press(view.getByText('Back to the other methods'))
    expect(await view.findByText('One more step')).toBeTruthy()
    expect(mockRead).toHaveBeenLastCalledWith(sessionOf('fresh'))
})
