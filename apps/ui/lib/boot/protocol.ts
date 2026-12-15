// What the browser and `/api/bootstrap` agree on. A longer list of parts is split by the browser and
// refused by the route; an id of another shape is refused by both, so one bad id never fails a batch.
export const MAX_BOOT_PARTS = 24

export const BOOT_PART_ID = /^[A-Za-z0-9_-]{1,64}$/
