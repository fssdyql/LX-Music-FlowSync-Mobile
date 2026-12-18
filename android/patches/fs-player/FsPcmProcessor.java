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
    private FsDsp dsp;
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
    void newTrack() { generation++; }
    long silenceMs() { return completedGeneration == generation ? quietMillis : 0; }

    @Override protected AudioFormat onConfigure(AudioFormat format) {
        return format.encoding == C.ENCODING_PCM_16BIT && format.channelCount > 0 && format.sampleRate > 0
            ? format : AudioFormat.NOT_SET;
    }
    @Override protected void onFlush() {
        applied = null;
        dsp = null;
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
            dsp = target != null && channels <= 2 ? new FsDsp(target,rate,channels) : null;
            applied = target;
            appliedGeneration = epoch;
            quietFrames = 0;
        }
        int bytes = input.remaining();
        ByteBuffer output = replaceOutputBuffer(bytes).order(ByteOrder.nativeOrder());
        if (channels <= 0 || rate <= 0 || (!detect && dsp == null)) {
            output.put(input);
            output.flip();
            return;
        }
        input.order(ByteOrder.nativeOrder());
        int end = input.limit() - 2 * channels;
        long frames = quietFrames;
        while (input.position() <= end) {
            short a = input.getShort();
            short b = channels > 1 ? input.getShort() : a;
            // Detect on the dry input, so gain, reverb and volume never trigger/defeat tail trimming.
            boolean silent = a >= -52 && a <= 52 && b >= -52 && b <= 52;
            if (dsp == null) {
                output.putShort(a);
                if (channels > 1) output.putShort(b);
            } else {
                dsp.sample(a, b);
                output.putShort(clip(dsp.l));
                if (channels == 2) output.putShort(clip(dsp.r));
            }
            for (int ch = 2; ch < channels; ch++) {
                short sample = input.getShort();
                silent &= sample >= -52 && sample <= 52;
                output.putShort(sample);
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
