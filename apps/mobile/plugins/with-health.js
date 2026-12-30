// Reads steps, sleep, heart rate and workouts from Health Connect (Android) and Apple Health (iOS), for
// the coworkers the person picks. RERUN_MOBILE_HEALTH=off builds the app without any of it: this plugin
// is left out by app.config.ts, and react-native.config.js leaves HealthKit's code out of the iOS app. On
// Android the library stays in, without a permission, and the app never loads it (reader.android.ts).
//
// react-native-health-connect ships a plugin of its own, which opens the app's home from the privacy link
// of Health Connect's permission screen. Google Play wants the use of the data explained there, so that
// link opens the Health sheet instead (modules/health-rationale).

const { AndroidConfig, withAndroidManifest, withPlugins } = require('expo/config-plugins')

const ANDROID_PERMISSIONS = ['READ_STEPS', 'READ_SLEEP', 'READ_HEART_RATE', 'READ_RESTING_HEART_RATE', 'READ_EXERCISE', 'READ_HEALTH_DATA_IN_BACKGROUND'].map(name => `android.permission.health.${name}`)
const RATIONALE_ACTIVITY = 'expo.modules.healthrationale.HealthRationaleActivity'
const RATIONALE_ALIAS = 'ViewPermissionUsageActivity'
const SHARE_USAGE = 'Rerun reads your steps, sleep, heart rate and workouts so the coworkers you pick can coach you.'

const without = (entries, name) => (entries ?? []).filter(entry => entry.$?.['android:name'] !== name)

function addHealthRationale(manifest) {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest)
    application.activity = [
        ...without(application.activity, RATIONALE_ACTIVITY),
        {
            $: { 'android:name': RATIONALE_ACTIVITY, 'android:exported': 'true', 'android:theme': '@android:style/Theme.NoDisplay' },
            // Through Android 13, where Health Connect is an app of its own.
            'intent-filter': [{ action: [{ $: { 'android:name': 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE' } }] }],
        },
    ]
    application['activity-alias'] = [
        ...without(application['activity-alias'], RATIONALE_ALIAS),
        {
            // From Android 14, where it is part of the system.
            $: { 'android:name': RATIONALE_ALIAS, 'android:exported': 'true', 'android:targetActivity': RATIONALE_ACTIVITY, 'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE' },
            'intent-filter': [{ action: [{ $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } }], category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }] }],
        },
    ]
    return manifest
}

function withHealth(config) {
    return withPlugins(config, [
        [AndroidConfig.Permissions.withPermissions, ANDROID_PERMISSIONS],
        config =>
            withAndroidManifest(config, config => {
                config.modResults = addHealthRationale(config.modResults)
                return config
            }),
        ['@kingstinct/react-native-healthkit', { NSHealthShareUsageDescription: SHARE_USAGE, NSHealthUpdateUsageDescription: false }],
    ])
}

module.exports = withHealth
module.exports.addHealthRationale = addHealthRationale
module.exports.ANDROID_PERMISSIONS = ANDROID_PERMISSIONS
