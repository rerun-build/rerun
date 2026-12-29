import type { IconName } from '@/components/ui/icon-names'

// A day (YYYY-MM-DD) or a time (HH:mm) with no zone: what the picker shows is what is written.
export type DateTimeFieldProps = {
    mode: 'date' | 'time'
    label: string
    icon: IconName
    value: string
    // The value as Android's row reads it; iOS draws its own.
    text: string
    // The first day that can be picked.
    minimum?: string
    disabled?: boolean
    onChange: (value: string) => void
}

const pad = (value: number) => String(value).padStart(2, '0')

// A picker works on an instant in the device's zone. Noon, and a day in January for a time: no zone
// changes its clock then.
export function pickerDate(mode: DateTimeFieldProps['mode'], value: string): Date {
    if (mode === 'time') {
        const [hour, minute] = value.split(':').map(Number)
        return new Date(2026, 0, 15, hour, minute)
    }
    const [year, month, day] = value.split('-').map(Number)
    return new Date(year, month - 1, day, 12)
}

export function pickedValue(mode: DateTimeFieldProps['mode'], date: Date): string {
    if (mode === 'time') return `${pad(date.getHours())}:${pad(date.getMinutes())}`
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
