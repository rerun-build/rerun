import { nextRunOf, readTiming, writeTiming, type ManualSchedule, type RoutineTiming } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'

import { showActionSheet } from '@/components/ui/system-dialogs'
import { pickedValue, pickerDate } from '@/components/ui/date-time-types'

import { RoutineTimingCard } from './RoutineTimingCard'

jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))
jest.mock('@/components/ui/system-dialogs', () => ({ showActionSheet: jest.fn() }))
jest.mock('@/components/ui/DateTimeField', () => ({
    DateTimeField: ({ mode, text }: { mode: string; text: string }) => {
        const { Text } = jest.requireActual('react-native')
        return <Text testID={`field-${mode}`}>{text}</Text>
    },
}))
jest.mock('@/components/ui/SegmentedControl', () => ({
    SegmentedControl: ({ options, onChange }: { options: { value: string; label: string }[]; onChange: (value: string) => void }) => {
        const { Text } = jest.requireActual('react-native')
        return options.map(option => (
            <Text key={option.value} onPress={() => onChange(option.value)}>
                {option.label}
            </Text>
        ))
    },
}))

const PARIS = 'Europe/Paris'
const NOW = new Date('2026-12-29T14:00:00.000Z')
const cron = (value: string, everyWeeks: number | null = null): RoutineTiming => ({ mode: 'cron', cron: value, everyWeeks })

async function show(timing: RoutineTiming, timezone: string | null = PARIS) {
    const onChange = jest.fn<void, [ManualSchedule]>()
    await render(<RoutineTimingCard manual={readTiming(timing)} timezone={timezone} now={NOW} nextRun={nextRunOf(timing, timezone, NOW)} customLabel="Every hour, on weekdays" onChange={onChange} />)
    return () => writeTiming(onChange.mock.calls.at(-1)![0])
}

describe('when a routine runs, on the phone', () => {
    it('adds a day to the week', async () => {
        const written = await show(cron('30 8 * * 1'))
        await fireEvent.press(screen.getByLabelText('Wednesday'))
        expect(written()).toEqual(cron('30 8 * * 1,3'))
        expect(screen.getByText(/^Next run Mon, Jan 4, 8:30/)).toBeTruthy()
    })

    it('offers every rhythm, every 10 minutes included', async () => {
        const written = await show(cron('30 8 * * 1'))
        await fireEvent.press(screen.getByLabelText('Runs'))
        const [request, pick] = jest.mocked(showActionSheet).mock.calls.at(-1)!
        expect(request.options).toEqual(['Every 10 minutes', 'Every hour', 'Every day', 'Every week', 'Every 2 weeks', 'Every 3 weeks', 'Every 4 weeks', 'Every month', 'Cancel'])
        pick(0)
        expect(written()).toEqual(cron('*/10 * * * *'))
        pick(4)
        expect(written()).toEqual(cron('30 8 * * 1', 2))
    })

    it('runs once from the next run', async () => {
        const written = await show(cron('0 8 * * *'))
        await fireEvent.press(screen.getByText('Once'))
        expect(written()).toEqual({ mode: 'runAt', runAtLocal: '2026-12-30T08:00' })
    })

    it('says a date has passed, and shows a cron it cannot write in words', async () => {
        await show({ mode: 'runAt', runAtLocal: '2026-12-29T09:00' })
        expect(screen.getByText('This time has passed')).toBeTruthy()
        await show(cron('0 9-17 * * 1-5'))
        expect(screen.getByText('Every hour, on weekdays')).toBeTruthy()
    })

    it('never drops the weeks of a rhythm every 10 minutes from its words', async () => {
        await show(cron('*/10 * * * *', 2))
        expect(screen.queryByText('Every 10 minutes')).toBeNull()
        expect(screen.getByText('Every hour, on weekdays')).toBeTruthy()
    })

    it('shows no next run for a cron in the zone of the machine', async () => {
        await show(cron('0 8 * * *'), null)
        expect(screen.queryByText(/Next run/)).toBeNull()
    })
})

it('hands the picker the day and the time as written', () => {
    for (const day of ['2026-12-30', '2027-03-28']) expect(pickedValue('date', pickerDate('date', day))).toBe(day)
    for (const time of ['00:00', '02:30', '23:59']) expect(pickedValue('time', pickerDate('time', time))).toBe(time)
})
