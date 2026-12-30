const withoutHealth = process.env.RERUN_MOBILE_HEALTH === 'off'
const HEALTHKIT = ['@kingstinct/react-native-healthkit', '@react-native-healthkit/core']

module.exports = {
    dependencies: {
        // Only HealthKit's library needs it: Android never loads it.
        'react-native-nitro-modules': { platforms: withoutHealth ? { android: null, ios: null } : { android: null } },
        // Apple reads the frameworks an app links, whether it asks for them or not.
        ...(withoutHealth ? Object.fromEntries(HEALTHKIT.map(name => [name, { platforms: { ios: null } }])) : {}),
    },
}
