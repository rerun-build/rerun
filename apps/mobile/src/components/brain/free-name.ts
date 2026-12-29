// `IMG_1.jpg` next to an `IMG_1.jpg` becomes `IMG_1 2.jpg`.
export function freeName(name: string, taken: ReadonlySet<string>): string {
    const dot = name.lastIndexOf('.')
    const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
    let free = name
    for (let count = 2; taken.has(free); count++) free = `${stem} ${count}${extension}`
    return free
}
