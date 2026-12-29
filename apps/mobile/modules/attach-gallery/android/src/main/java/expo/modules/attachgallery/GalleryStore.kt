package expo.modules.attachgallery

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import expo.modules.kotlin.exception.CodedException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.coroutineContext
import kotlin.math.ceil
import kotlin.math.sqrt

class UnreadablePhotoException(cause: Throwable? = null) : CodedException("The photo could not be read", cause)

// What was picked, read as soon as it is: the right to read it ends when the gallery closes.
internal object GalleryStore {
  // `folder` holds all that its reading writes, for a read cut short to leave nothing behind.
  private class Entry(val video: Boolean, val folder: File, val file: Deferred<Map<String, Any>>)

  private const val JPEG_QUALITY = 80
  private const val POSTER_SIZE = 400
  private const val MAX_PIXELS = 50_000_000.0

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val entries = ConcurrentHashMap<String, Entry>()

  // One photo decoded at a time: five of 50 megapixels at once would not fit in memory.
  private val decoding = Mutex()

  fun keep(resolver: ContentResolver, cacheDir: File, uri: Uri) {
    if (entries.containsKey(uri.toString())) return
    val type = resolver.getType(uri) ?: "image/jpeg"
    val video = type.startsWith("video/")
    val folder = File(cacheDir, "attach-gallery/${UUID.randomUUID()}")
    val file = scope.async {
      // Opened before anything else, for the bytes to stay readable once the gallery is closed.
      val bytes = resolver.openInputStream(uri) ?: throw UnreadablePhotoException()
      val name = nameOf(resolver, uri)
      val copy = copyOf(bytes, folder, type)
      if (video) videoOf(copy, name, type) else photoOf(copy, name, type)
    }
    entries[uri.toString()] = Entry(video, folder, file)
  }

  fun isVideo(id: String) = entries[id]?.video ?: false

  suspend fun read(id: String): Map<String, Any> {
    val entry = entries[id] ?: throw UnreadablePhotoException()
    try {
      return entry.file.await()
    } catch (error: Exception) {
      // Picked again, it is read again.
      if (entries.remove(id, entry)) discard(entry)
      throw UnreadablePhotoException(error)
    }
  }

  fun release(ids: List<String>) {
    ids.mapNotNull { entries.remove(it) }.forEach(::discard)
  }

  private fun discard(entry: Entry) {
    entry.file.cancel()
    scope.launch {
      entry.file.join()
      entry.folder.deleteRecursively()
    }
  }

  fun clear() = release(entries.keys.toList())

  private suspend fun copyOf(bytes: InputStream, folder: File, type: String): File {
    folder.mkdirs()
    val copy = File(folder, "${folder.name}.${extensionOf(type)}")
    bytes.use { input ->
      copy.outputStream().use { output ->
        val buffer = ByteArray(256 * 1024)
        while (true) {
          coroutineContext.ensureActive()
          val read = input.read(buffer)
          if (read < 0) break
          output.write(buffer, 0, read)
        }
      }
    }
    return copy
  }

  // A JPEG whatever the phone took, HEIC included, which the models do not all read. Written again, a
  // photo also loses where it was taken.
  private suspend fun photoOf(copy: File, name: String?, type: String): Map<String, Any> {
    if (type == "image/gif" || type == "image/webp") return fields(copy, name, type)
    val png = type == "image/png"
    val target = File(copy.parentFile, "${copy.nameWithoutExtension}.out.${if (png) "png" else "jpg"}")
    decoding.withLock {
      val bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(copy)) { decoder, info, _ ->
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val pixels = info.size.width.toDouble() * info.size.height
        if (pixels > MAX_PIXELS) decoder.setTargetSampleSize(ceil(sqrt(pixels / MAX_PIXELS)).toInt())
      }
      target.outputStream().use { bitmap.compress(if (png) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, JPEG_QUALITY, it) }
      bitmap.recycle()
    }
    copy.delete()
    return fields(target, name, if (png) "image/png" else "image/jpeg")
  }

  private fun videoOf(copy: File, name: String?, type: String): Map<String, Any> {
    val video = fields(copy, name, type).toMutableMap()
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(copy.path)
      retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?.let { video["durationSeconds"] = it / 1000.0 }
      retriever.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, POSTER_SIZE, POSTER_SIZE)?.let { frame ->
        val poster = File(copy.parentFile, "${copy.nameWithoutExtension}.poster.jpg")
        poster.outputStream().use { frame.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, it) }
        video["previewUri"] = Uri.fromFile(poster).toString()
      }
    } catch (_: RuntimeException) {
      // A video the phone cannot open is still attached, without its picture.
    } finally {
      retriever.release()
    }
    return video
  }

  private fun fields(file: File, name: String?, type: String): Map<String, Any> {
    val named = name?.substringBeforeLast('.')?.takeIf { it.isNotBlank() }
    return mapOf("uri" to Uri.fromFile(file).toString(), "name" to (named?.let { "$it.${file.extension}" } ?: file.name), "mimeType" to type, "size" to file.length())
  }

  private fun extensionOf(type: String) = MimeTypeMap.getSingleton().getExtensionFromMimeType(type) ?: type.substringAfter('/')

  private fun nameOf(resolver: ContentResolver, uri: Uri): String? =
    resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor -> if (cursor.moveToFirst()) cursor.getString(0) else null }
}
