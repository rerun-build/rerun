// The days the app dresses up for the holidays, every year, by the date where the person is: from the
// 1st of December to Epiphany, the 6th of January, both included.
export function isHolidaySeason(date: Date): boolean {
    const month = date.getMonth()
    const day = date.getDate()
    return month === 11 || (month === 0 && day <= 6)
}
