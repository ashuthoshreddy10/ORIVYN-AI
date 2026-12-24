package app.orivyn.nativekit

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

private const val RATE = 16000

/** Streams the decode, so an hour of audio needs no more memory than a second. */
internal fun decodeToWav(context: Context, uri: Uri, out: File) {
  val extractor = MediaExtractor()
  extractor.setDataSource(context, uri, null)
  val track = (0 until extractor.trackCount).firstOrNull { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true }
    ?: throw IllegalArgumentException("no audio track")
  extractor.selectTrack(track)
  val format = extractor.getTrackFormat(track)
  val codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
  var resampler = Resampler(format.getInteger(MediaFormat.KEY_SAMPLE_RATE), format.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
  RandomAccessFile(out, "rw").use { file ->
    file.setLength(0)
    file.write(ByteArray(44))
    try {
      codec.configure(format, null, null, 0)
      codec.start()
      val info = MediaCodec.BufferInfo()
      var inputDone = false
      while (true) {
        if (!inputDone) {
          val i = codec.dequeueInputBuffer(10_000)
          if (i >= 0) {
            val n = extractor.readSampleData(codec.getInputBuffer(i)!!, 0)
            if (n < 0) {
              codec.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              codec.queueInputBuffer(i, 0, n, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }
        val o = codec.dequeueOutputBuffer(info, 10_000)
        if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          val f = codec.outputFormat
          require(!f.containsKey(MediaFormat.KEY_PCM_ENCODING) || f.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_16BIT) { "unsupported sample format" }
          resampler = Resampler(f.getInteger(MediaFormat.KEY_SAMPLE_RATE), f.getInteger(MediaFormat.KEY_CHANNEL_COUNT))
        } else if (o >= 0) {
          val pcm = codec.getOutputBuffer(o)!!
          pcm.position(info.offset).limit(info.offset + info.size)
          file.write(resampler.feed(pcm.order(ByteOrder.LITTLE_ENDIAN)))
          codec.releaseOutputBuffer(o, false)
          if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
        }
      }
    } finally {
      codec.release()
      extractor.release()
    }
    val data = (file.length() - 44).toInt()
    val head = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
    head.put("RIFF".toByteArray()).putInt(36 + data).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(1)
      .putInt(RATE).putInt(RATE * 2).putShort(2).putShort(16).put("data".toByteArray()).putInt(data)
    file.seek(0)
    file.write(head.array())
  }
}

/** Mixes to mono and averages the source samples that fall into each output sample, which also filters what 16 kHz cannot hold. */
private class Resampler(private val rate: Int, private val channels: Int) {
  private var sum = 0.0
  private var count = 0
  private var phase = 0L
  private var last = 0.0

  fun feed(pcm: ByteBuffer): ByteArray {
    val samples = pcm.asShortBuffer()
    val frames = samples.remaining() / channels
    val out = ByteBuffer.allocate(((frames.toLong() * RATE / rate + 2) * 2).toInt()).order(ByteOrder.LITTLE_ENDIAN)
    repeat(frames) {
      var v = 0.0
      repeat(channels) { v += samples.get() }
      v /= channels
      sum += v
      count++
      phase += RATE
      while (phase >= rate) {
        phase -= rate
        if (count > 0) last = sum / count
        out.putShort(last.toInt().coerceIn(-32768, 32767).toShort())
        sum = 0.0
        count = 0
      }
    }
    return out.array().copyOf(out.position())
  }
}
