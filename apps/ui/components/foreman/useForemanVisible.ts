'use client'

import { selectForemanVisible, useForemanStore } from '@/stores/foreman.store'

import { useHasChiefOfStaff } from './useHasChiefOfStaff'

// The store knows whether the workspace's machine has a Chief of Staff, useHasChiefOfStaff whether the
// workspace has one at all. That one is known from the first paint, so the column and the orb never
// flash in before the machine was asked.
export function useForemanVisible(): boolean {
    const chiefOfStaff = useHasChiefOfStaff()
    const visible = useForemanStore(selectForemanVisible)
    return chiefOfStaff && visible
}
