package expo.modules.pushportrait

import android.content.Context
import android.net.Uri
import android.util.Log

// Whether the phone is showing on a car's screen through Android Auto. The same question
// `androidx.car.app.connection.CarConnection` asks, read once and on the spot instead of observed: a
// push is drawn on a background thread, at one moment.
internal object CarProjection {
  private val PROVIDER = Uri.parse("content://androidx.car.app.connection")
  private const val STATE_COLUMN = "CarConnectionState"
  private const val PROJECTION = 2

  fun isProjecting(context: Context): Boolean = try {
    context.contentResolver.query(PROVIDER, arrayOf(STATE_COLUMN), null, null, null)?.use { cursor ->
      cursor.moveToFirst() && cursor.getInt(cursor.getColumnIndexOrThrow(STATE_COLUMN)) == PROJECTION
    } ?: false
  } catch (error: Exception) {
    // No Android Auto on this phone.
    Log.d("PushPortrait", "No car connection to read", error)
    false
  }
}
