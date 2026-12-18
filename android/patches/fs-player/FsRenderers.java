package com.guichaguri.trackplayer.service.player;

import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Build;
import androidx.media3.common.Format;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.exoplayer.audio.AudioOffloadSupport;
import androidx.media3.exoplayer.audio.ForwardingAudioSink;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;

@UnstableApi
public final class FsRenderers extends DefaultRenderersFactory {
    final FsPcmProcessor pcm = new FsPcmProcessor();
    public FsRenderers(Context context) { super(context); }
    @Override protected AudioSink buildAudioSink(Context context, boolean enableFloatOutput,
            boolean enableAudioTrackPlaybackParams) {
        // Float output skips custom audio processors in Media3. Normalize high-resolution sources
        // through the standard PCM converter before the stereo effects and silence detector.
        AudioSink sink = new DefaultAudioSink.Builder(context)
            .setAudioTrackProvider(pcm.tracks)
            .setAudioProcessors(new AudioProcessor[] {pcm})
            .setEnableFloatOutput(false)
            .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
            .build();
        // Disabling offload alone still permits encoded passthrough. Advertise only raw
        // PCM while the software chain is required, so Media3 selects a real decoder.
        return new ForwardingAudioSink(sink) {
            private boolean bypassesPcm(Format format) {
                return pcm.requiresPcm() && !MimeTypes.AUDIO_RAW.equals(format.sampleMimeType);
            }
            @Override public boolean supportsFormat(Format format) {
                return !bypassesPcm(format) && super.supportsFormat(format);
            }
            @Override public int getFormatSupport(Format format) {
                return bypassesPcm(format) ? SINK_FORMAT_UNSUPPORTED : super.getFormatSupport(format);
            }
            @Override public AudioOffloadSupport getFormatOffloadSupport(Format format) {
                return pcm.requiresPcm() ? AudioOffloadSupport.DEFAULT_UNSUPPORTED : super.getFormatOffloadSupport(format);
            }
        };
    }
    /** The renderer has already decoded formats such as FLAC. Only request an
     * offloaded AudioTrack if Android accepts the exact PCM output parameters.
     * Media3 remains responsible for compressed passthrough and its fallback. */
    static final class OutputTracks implements DefaultAudioSink.AudioTrackProvider {
        private static final DefaultAudioSink.AudioTrackProvider PLATFORM = DefaultAudioSink.AudioTrackProvider.DEFAULT;
        private volatile boolean permitted;
        private volatile boolean normalSpeed = true;
        private volatile AudioTrack latest;
        private volatile String refusal = "";

        void setPermitted(boolean value) { permitted = value; }
        void setSpeed(float speed, float pitch) { normalSpeed = speed == 1f && pitch == 1f; }
        void clear() { latest = null; refusal = ""; }

        String route(boolean encoded) {
            AudioTrack track = latest;
            if (track == null || track.getState() != AudioTrack.STATE_INITIALIZED) return "switching";
            if (Build.VERSION.SDK_INT >= 29 && track.isOffloadedPlayback()) return encoded ? "offload" : "pcm_offload";
            return permitted && !refusal.isEmpty() ? refusal : "pcm";
        }

        @Override public AudioTrack getAudioTrack(AudioSink.AudioTrackConfig config,
                androidx.media3.common.AudioAttributes attributes, int sessionId, Context context) {
            String reason = "";
            AudioTrack result = null;
            if (permitted && !config.offload && !config.tunneling && isPcm(config.encoding)) {
                if (!normalSpeed) reason = "pcm_speed";
                else if (Build.VERSION.SDK_INT < 29) reason = "pcm_api";
                else {
                    AudioTrack candidate = null;
                    try {
                        if (supports(config, attributes)) {
                            AudioSink.AudioTrackConfig requested = new AudioSink.AudioTrackConfig(config.encoding,
                                config.sampleRate, config.channelConfig, false, true, config.bufferSize);
                            candidate = PLATFORM.getAudioTrack(requested, attributes, sessionId, context);
                            if (candidate.getState() == AudioTrack.STATE_INITIALIZED && candidate.isOffloadedPlayback()
                                    && permitted && normalSpeed) {
                                result = candidate;
                                candidate = null;
                            } else reason = "pcm_rejected";
                        } else reason = "pcm_unsupported";
                    } catch (RuntimeException unavailable) {
                        reason = "pcm_rejected";
                    } finally {
                        if (candidate != null) candidate.release();
                    }
                }
            }
            if (result == null) result = PLATFORM.getAudioTrack(config, attributes, sessionId, context);
            refusal = reason;
            latest = result;
            return result;
        }

        private static boolean isPcm(int encoding) {
            return encoding == AudioFormat.ENCODING_PCM_16BIT || encoding == AudioFormat.ENCODING_PCM_FLOAT
                || (Build.VERSION.SDK_INT >= 31 && (encoding == AudioFormat.ENCODING_PCM_24BIT_PACKED
                || encoding == AudioFormat.ENCODING_PCM_32BIT));
        }

        @android.annotation.TargetApi(29)
        private static boolean supports(AudioSink.AudioTrackConfig config, androidx.media3.common.AudioAttributes attributes) {
            AudioFormat format = new AudioFormat.Builder().setEncoding(config.encoding).setSampleRate(config.sampleRate)
                .setChannelMask(config.channelConfig).build();
            android.media.AudioAttributes attrs = attributes.getAudioAttributesV21().audioAttributes;
            if (Build.VERSION.SDK_INT >= 33) {
                int flags = AudioManager.getDirectPlaybackSupport(format, attrs);
                return (flags & AudioManager.DIRECT_PLAYBACK_OFFLOAD_SUPPORTED) != 0;
            }
            if (Build.VERSION.SDK_INT >= 31) {
                return AudioManager.getPlaybackOffloadSupport(format, attrs) != AudioManager.PLAYBACK_OFFLOAD_NOT_SUPPORTED;
            }
            return AudioManager.isOffloadedPlaybackSupported(format, attrs);
        }
    }
}
