type Entry = { $: Record<string, string>; 'intent-filter'?: { action: { $: Record<string, string> }[] }[] }
type Manifest = { manifest: { application: { $: Record<string, string>; activity?: Entry[]; 'activity-alias'?: Entry[] }[] } }

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { addHealthRationale, ANDROID_PERMISSIONS } = require('./with-health') as { addHealthRationale: (manifest: Manifest) => Manifest; ANDROID_PERMISSIONS: string[] }

const template = (): Manifest => ({ manifest: { application: [{ $: { 'android:name': '.MainApplication' }, activity: [{ $: { 'android:name': '.MainActivity' } }] }] } })
const namesOf = (entries?: Entry[]) => entries?.map(entry => entry.$['android:name'])

describe('with-health', () => {
    it('explains the use of the data from the privacy link of Health Connect, on every Android', () => {
        const [application] = addHealthRationale(template()).manifest.application
        expect(namesOf(application?.activity)).toEqual(['.MainActivity', 'expo.modules.healthrationale.HealthRationaleActivity'])
        expect(application?.['activity-alias']?.[0]?.$).toMatchObject({ 'android:targetActivity': 'expo.modules.healthrationale.HealthRationaleActivity', 'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE' })
    })

    it('gives the same manifest run twice', () => {
        expect(addHealthRationale(addHealthRationale(template()))).toEqual(addHealthRationale(template()))
    })

    // Google Play refuses a permission the declaration does not name.
    it('only ever reads', () => {
        expect(ANDROID_PERMISSIONS.every(name => name.startsWith('android.permission.health.READ_'))).toBe(true)
    })
})
