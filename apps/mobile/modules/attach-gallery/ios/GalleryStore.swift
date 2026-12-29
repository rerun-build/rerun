import AVFoundation
import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

struct GalleryFile {
  let url: URL
  let name: String
  let mimeType: String
  let size: Int
  var durationSeconds: Double?
  var preview: URL?

  var dictionary: [String: Any] {
    var fields: [String: Any] = ["uri": url.absoluteString, "name": name, "mimeType": mimeType, "size": size]
    if let durationSeconds { fields["durationSeconds"] = durationSeconds }
    if let preview { fields["previewUri"] = preview.absoluteString }
    return fields
  }
}

final class UnreadablePhotoException: Exception, @unchecked Sendable {
  override var reason: String { "The photo could not be read" }
}

// What was picked, kept by its identifier: a gallery opened on a selection already made (the strip
// that grows into the grid) hands those photos back empty. Each one is read as soon as it is picked,
// so it is there by the time it is attached.
final class GalleryStore: @unchecked Sendable {
  static let shared = GalleryStore()

  private struct Entry {
    let video: Bool
    // All that its reading writes, for a read cut short to leave nothing behind.
    let folder: URL
    let start: @Sendable () -> Task<GalleryFile, Error>
    var file: Task<GalleryFile, Error>
  }

  private let lock = NSLock()
  private var entries: [String: Entry] = [:]
  private let encoder = PhotoEncoder()

  // Whether the item is a video.
  func keep(_ id: String, provider: NSItemProvider) -> Bool {
    lock.withLock {
      if let entry = entries[id] { return entry.video }
      let video = !provider.hasItemConformingToTypeIdentifier(UTType.image.identifier)
      let encoder = encoder
      let folder = Self.root.appendingPathComponent(UUID().uuidString.lowercased(), isDirectory: true)
      let start = { @Sendable in Task { video ? try await Self.readVideo(provider, into: folder) : try await Self.readPhoto(provider, into: folder, encoder: encoder) } }
      entries[id] = Entry(video: video, folder: folder, start: start, file: start())
      return video
    }
  }

  func read(_ id: String) async throws -> GalleryFile {
    guard let file = lock.withLock({ entries[id]?.file }) else { throw UnreadablePhotoException() }
    do {
      return try await file.value
    } catch {
      // Lost on the way from iCloud, say: the next call reads it again.
      lock.withLock { if let start = entries[id]?.start { entries[id]?.file = start() } }
      throw UnreadablePhotoException().causedBy(error)
    }
  }

  func release(_ ids: [String]) {
    let released = lock.withLock { ids.compactMap { entries.removeValue(forKey: $0) } }
    released.forEach { entry in
      entry.file.cancel()
      Task {
        _ = await entry.file.result
        try? FileManager.default.removeItem(at: entry.folder)
      }
    }
  }

  private static func readPhoto(_ provider: NSItemProvider, into folder: URL, encoder: PhotoEncoder) async throws -> GalleryFile {
    let source = try await copy(provider, type: .image, into: folder)
    let file = try await encoder.encode(source)
    return GalleryFile(url: file, name: name(of: provider, file: file), mimeType: mimeType(of: file), size: size(of: file))
  }

  private static func readVideo(_ provider: NSItemProvider, into folder: URL) async throws -> GalleryFile {
    let url = try await copy(provider, type: .movie, into: folder)
    let asset = AVURLAsset(url: url)
    var file = GalleryFile(url: url, name: name(of: provider, file: url), mimeType: mimeType(of: url), size: size(of: url))
    file.durationSeconds = try? await asset.load(.duration).seconds
    file.preview = await poster(of: asset, beside: url)
    return file
  }

  // The file handed over goes away with the callback. Dropped by the person, its download stops.
  private static func copy(_ provider: NSItemProvider, type: UTType, into folder: URL) async throws -> URL {
    let identifier = provider.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: type) == true } ?? type.identifier
    let download = Download()
    return try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        download.start(provider.loadFileRepresentation(forTypeIdentifier: identifier) { source, error in
          guard let source else { return continuation.resume(throwing: error ?? UnreadablePhotoException()) }
          continuation.resume(with: Result {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let target = folder.appendingPathComponent("\(UUID().uuidString.lowercased()).\(source.pathExtension.lowercased())")
            try FileManager.default.copyItem(at: source, to: target)
            return target
          })
        })
      }
    } onCancel: {
      download.cancel()
    }
  }

  private static func poster(of asset: AVAsset, beside url: URL) async -> URL? {
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: 400, height: 400)
    guard let frame = try? await generator.image(at: .zero).image, let data = UIImage(cgImage: frame).jpegData(compressionQuality: 0.8) else { return nil }
    let file = url.deletingPathExtension().appendingPathExtension("poster.jpg")
    return (try? data.write(to: file)) == nil ? nil : file
  }

  // The caches iOS may empty: the upload reads the file once.
  private static let root = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("attach-gallery", isDirectory: true)

  private static func name(of provider: NSItemProvider, file: URL) -> String {
    guard let suggested = provider.suggestedName, !suggested.isEmpty else { return file.lastPathComponent }
    let stem = UTType(filenameExtension: (suggested as NSString).pathExtension) == nil ? suggested : (suggested as NSString).deletingPathExtension
    return "\(stem).\(file.pathExtension)"
  }

  private static func mimeType(of url: URL) -> String {
    UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
  }

  private static func size(of url: URL) -> Int {
    (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
  }
}

private final class Download: @unchecked Sendable {
  private let lock = NSLock()
  private var progress: Progress?
  private var cancelled = false

  func start(_ progress: Progress) {
    lock.withLock {
      self.progress = progress
      if cancelled { progress.cancel() }
    }
  }

  func cancel() {
    lock.withLock {
      cancelled = true
      progress?.cancel()
    }
  }
}

// One photo decoded at a time: five of 48 megapixels at once would not fit in memory. Written again, a
// photo also loses where it was taken.
private actor PhotoEncoder {
  func encode(_ source: URL) throws -> URL {
    try Task.checkCancellation()
    let type = UTType(filenameExtension: source.pathExtension)
    if type == .gif || type == .webP { return source }
    return try autoreleasepool {
      guard let image = UIImage(contentsOfFile: source.path) else { throw UnreadablePhotoException() }
      let png = type == .png
      guard let data = png ? image.pngData() : image.jpegData(compressionQuality: 0.8) else { throw UnreadablePhotoException() }
      let target = source.deletingPathExtension().appendingPathExtension(png ? "out.png" : "out.jpg")
      try data.write(to: target)
      try? FileManager.default.removeItem(at: source)
      return target
    }
  }
}
