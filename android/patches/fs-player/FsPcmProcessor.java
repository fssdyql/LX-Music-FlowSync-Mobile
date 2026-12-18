package com.guichaguri.trackplayer.service.player;

import androidx.media3.common.C;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import org.json.JSONObject;

/** The renderer thread owns DSP history. The application looper reads only completed PCM runs. */
@UnstableApi
final class FsPcmProcessor extends BaseAudioProcessor {
    final FsRenderers.OutputTracks tracks = new FsRenderers.OutputTracks();
    private volatile JSONObject settings;
    private JSONObject applied;
    private FsDsp[] processors;
    private volatile boolean analyse;
    private volatile int generation;
    private int appliedGeneration;
    private long quietFrames;
    private volatile long quietMillis;
    private volatile int completedGeneration;

    void options(JSONObject next, boolean measure) {
        settings = next;
        analyse = measure;
        generation++;
    }
    boolean requiresPcm() { return settings != null || analyse; }
    void newTrack() { generation++; }
    long silenceMs() { return completedGeneration == generation ? quietMillis : 0; }

    @Override protected AudioFormat onConfigure(AudioFormat format) {
        return format.encoding == C.ENCODING_PCM_16BIT && format.channelCount > 0 && format.sampleRate > 0
            ? format : AudioFormat.NOT_SET;
    }
    @Override protected void onFlush() {
        applied = null;
        processors = null;
        quietFrames = quietMillis = 0;
    }
    @Override protected void onReset() { onFlush(); }

    @Override public void queueInput(ByteBuffer input) {
        if (!input.hasRemaining()) return;
        final int channels = inputAudioFormat.channelCount;
        final int rate = inputAudioFormat.sampleRate;
        final int epoch = generation;
        final boolean detect = analyse;
        final JSONObject target = settings;
        if (target != applied || appliedGeneration != epoch) {
            // Each channel pair needs independent filter and delay history. Never bypass a
            // whole surround mix just because the decoder produced more than two channels.
            processors = target != null && channels > 0 && rate > 0 ? new FsDsp[(channels + 1) / 2] : null;
            if (processors != null) {
                for (int i = 0; i < processors.length; i++) {
                    processors[i] = new FsDsp(target, rate, Math.min(2, channels - i * 2));
                }
            }
            applied = target;
            appliedGeneration = epoch;
            quietFrames = 0;
        }
        int bytes = input.remaining();
        ByteBuffer output = replaceOutputBuffer(bytes).order(ByteOrder.nativeOrder());
        if (channels <= 0 || rate <= 0 || (!detect && processors == null)) {
            output.put(input);
            output.flip();
            return;
        }
        input.order(ByteOrder.nativeOrder());
        int end = input.limit() - 2 * channels;
        long frames = quietFrames;
        while (input.position() <= end) {
            boolean silent = true;
            for (int ch = 0; ch < channels; ch += 2) {
                boolean paired = ch + 1 < channels;
                short a = input.getShort();
                short b = paired ? input.getShort() : a;
                // Always measure the dry signal, even while applying gain or reverb.
                silent &= a >= -52 && a <= 52 && b >= -52 && b <= 52;
                if (processors == null) {
                    output.putShort(a);
                    if (paired) output.putShort(b);
                } else {
                    FsDsp dsp = processors[ch / 2];
                    dsp.sample(a, b);
                    output.putShort(clip(dsp.l));
                    if (paired) output.putShort(clip(dsp.r));
                }
            }
            frames = silent ? frames + 1 : 0;
        }
        if (input.hasRemaining()) output.put(input);
        output.flip();
        quietFrames = frames;
        quietMillis = detect ? frames * 1000L / rate : 0;
        completedGeneration = epoch;
    }
    private static short clip(float value) { return (short)Math.max(-32768,Math.min(32767,Math.round(value))); }
}
