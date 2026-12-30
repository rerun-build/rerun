package expo.modules.healthrationale

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle

// Health Connect opens this from the privacy link of its permission screen: the app's own Health sheet
// says what leaves the phone and links the Privacy Policy. Declared by plugins/with-health.js.
class HealthRationaleActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("rerun://connectors/health")).setPackage(packageName))
    finish()
  }
}
