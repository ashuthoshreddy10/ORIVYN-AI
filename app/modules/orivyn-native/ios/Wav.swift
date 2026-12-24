import AVFoundation

private let rate = 16_000

/// Decodes any audio the phone can play to 16 kHz mono WAV. Streams, so an hour needs no more memory than a second.
func decodeToWav(_ source: URL, to out: URL) async throws {
  let asset = AVURLAsset(url: source)
  guard let track = try await asset.loadTracks(withMediaType: .audio).first else { throw ReadingError.audio }
  let reader = try AVAssetReader(asset: asset)
  let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
    AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: rate, AVNumberOfChannelsKey: 1,
    AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
  ])
  guard reader.canAdd(output) else { throw ReadingError.audio }
  reader.add(output)
  guard reader.startReading() else { throw ReadingError.audio }
  try Data(count: 44).write(to: out)
  let file = try FileHandle(forWritingTo: out)
  defer { try? file.close() }
  try file.seekToEnd()
  var bytes = 0
  while let sample = output.copyNextSampleBuffer() {
    guard let block = CMSampleBufferGetDataBuffer(sample) else { continue }
    var data = Data(count: CMBlockBufferGetDataLength(block))
    let status = data.withUnsafeMutableBytes { p in
      p.baseAddress.map { CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: p.count, destination: $0) } ?? noErr
    }
    guard status == noErr else { throw ReadingError.audio }
    try file.write(contentsOf: data)
    bytes += data.count
  }
  guard reader.status == .completed else { throw ReadingError.audio }
  try file.seek(toOffset: 0)
  try file.write(contentsOf: wavHeader(bytes: bytes))
}

private func wavHeader(bytes: Int) -> Data {
  var head = Data("RIFF".utf8)
  func add<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { head.append(contentsOf: $0) } }
  add(UInt32(36 + bytes))
  head.append(contentsOf: "WAVEfmt ".utf8)
  add(UInt32(16)); add(UInt16(1)); add(UInt16(1)); add(UInt32(rate)); add(UInt32(rate * 2)); add(UInt16(2)); add(UInt16(16))
  head.append(contentsOf: "data".utf8)
  add(UInt32(bytes))
  return head
}
