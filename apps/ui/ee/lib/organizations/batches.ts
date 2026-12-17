// Keeps each IN list under PostgREST's URL limit.
const ID_BATCH_SIZE = 200

export function batchesOf<T>(ids: T[]): T[][] {
    const batches: T[][] = []
    for (let start = 0; start < ids.length; start += ID_BATCH_SIZE) batches.push(ids.slice(start, start + ID_BATCH_SIZE))
    return batches
}
