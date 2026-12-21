import { fireEvent, render, screen } from '@testing-library/react-native'
import { router } from 'expo-router'

import { MachineBannerView, MachineRecapView } from '@/components/home/MachineBanner'

jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({}) }))
jest.mock('@/api/machine', () => ({ fetchMachineHealth: jest.fn(), fetchMachineSaturation: jest.fn() }))
jest.mock('@/store/useStoreBilling', () => ({ usePurchaseSheet: () => null }))

const alert = { kind: 'disk' as const, diskLevel: 'warn' as const, diskUsedGib: 16.4, diskGib: 20, memoryLimitGb: null }

describe('MachineBannerView', () => {
    it('says how full the disk is and what to delete, without anything to buy', async () => {
        await render(<MachineBannerView alert={alert} />)
        expect(screen.getByText('Your machine’s disk is 82% full')).toBeTruthy()
        expect(screen.getByText('17 of 20 GB used. Delete the files the coworkers no longer need.')).toBeTruthy()
        expect(screen.queryByText(/storage|larger|\$/i)).toBeNull()
    })

    it('opens what fills the disk when tapped', async () => {
        await render(<MachineBannerView alert={alert} />)
        await fireEvent.press(screen.getByTestId('machine-disk-banner'))
        expect(router.push).toHaveBeenCalledWith('/settings/storage')
    })

    it('names a full memory with what the coworkers share, and a saturated machine', async () => {
        const { rerender } = await render(<MachineBannerView alert={{ ...alert, kind: 'memory', diskLevel: null, diskUsedGib: null, diskGib: null, memoryLimitGb: 6.8 }} />)
        expect(screen.getByText('Your machine’s memory is full')).toBeTruthy()
        expect(screen.getByText(/the 6\.8 GB the coworkers share/)).toBeTruthy()
        await rerender(<MachineBannerView alert={{ ...alert, kind: 'saturated', diskLevel: null }} />)
        expect(screen.getByText('Your machine is saturated')).toBeTruthy()
    })

    it('offers a bigger machine where the store sells it, and nothing to buy elsewhere', async () => {
        const onBiggerMachine = jest.fn()
        const memory = { ...alert, kind: 'memory' as const, diskLevel: null, diskUsedGib: null, diskGib: null, memoryLimitGb: 6.8 }
        const { rerender } = await render(<MachineBannerView alert={memory} />)
        expect(screen.queryByTestId('machine-bigger')).toBeNull()
        await rerender(<MachineBannerView alert={memory} onBiggerMachine={onBiggerMachine} />)
        await fireEvent.press(screen.getByText('Bigger machine'))
        expect(onBiggerMachine).toHaveBeenCalled()
    })
})

describe('MachineRecapView', () => {
    const recap = { hours: [...Array(6).fill(0), 15, 60, 60, 60, 60, 36, ...Array(12).fill(0)], failedTasks: 6, size: 'small' as const, lastSaturatedAt: '2026-12-04T20:35:00.000Z' }

    it('says how long the machine was full and what failed, without anything to buy', async () => {
        const onDismiss = jest.fn()
        await render(<MachineRecapView recap={recap} onDismiss={onDismiss} />)
        expect(screen.getByText('Machine full 4h 51m')).toBeTruthy()
        expect(screen.getByText('in the last 24 h · 6 tasks failed')).toBeTruthy()
        expect(screen.queryByText(/medium|larger|switch|\$/i)).toBeNull()
        await fireEvent.press(screen.getByLabelText('Dismiss'))
        expect(onDismiss).toHaveBeenCalled()
    })

    it('offers a bigger machine after a saturation where the store sells it', async () => {
        const onBiggerMachine = jest.fn()
        await render(<MachineRecapView recap={recap} onDismiss={() => {}} onBiggerMachine={onBiggerMachine} />)
        await fireEvent.press(screen.getByTestId('machine-bigger'))
        expect(onBiggerMachine).toHaveBeenCalled()
    })

    it('leaves the failures out when none failed', async () => {
        await render(<MachineRecapView recap={{ ...recap, failedTasks: 0 }} onDismiss={() => {}} />)
        expect(screen.getByText('in the last 24 h')).toBeTruthy()
    })
})
