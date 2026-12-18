package com.guichaguri.trackplayer.service.player;

import android.content.Context;
import android.os.Handler;
import android.os.PowerManager;
import android.os.SystemClock;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.analytics.AnalyticsListener;
import androidx.media3.exoplayer.audio.AudioSink;
import com.facebook.react.bridge.Promise;
import com.guichaguri.trackplayer.service.models.Track;
import java.util.ArrayList;
import org.json.JSONException;
import org.json.JSONObject;

/** Media3 application-looper envelope; no activity, JavaScript timers or volume polling in React. */
@UnstableApi
public final class FsAudio implements Player.Listener, Runnable {
    private AudioSink.AudioTrackConfig output;
    private Boolean requestedOffload;
    private boolean pcmRequired;
    private long routeChangeAt;
    private void reconfigureOutput(boolean offload, TrackSelectionParameters.AudioOffloadPreferences prefs) {
        boolean requirePcm = pcm.requiresPcm();
        if (requestedOffload != null && requestedOffload == offload && pcmRequired == requirePcm) return;
        // The first options update may arrive after playback has started. A passthrough
        // renderer also needs re-selection when offload was already switched off.
        boolean changed = requestedOffload != null || requirePcm;
        pcmRequired = requirePcm;
        requestedOffload = offload;
        pcm.tracks.setPermitted(offload);
        // Recreate the renderer only when the effective output path changes. Retain
        // the existing media source, timeline, queue ID, rate and playWhenReady.
        int state = player.getPlaybackState();
        boolean restart = changed && playable() && (state == Player.STATE_READY || state == Player.STATE_BUFFERING)
            && !player.isCurrentMediaItemLive() && player.isCurrentMediaItemSeekable() && pending.isEmpty();
        if (restart) {
            output = null;
            routeChangeAt = SystemClock.elapsedRealtime();
            player.stop();
        }
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon().setAudioOffloadPreferences(prefs).build());
        if (restart) player.prepare();
    }
    private final AnalyticsListener monitor = new AnalyticsListener() {
        @Override public void onAudioTrackInitialized(EventTime event, AudioSink.AudioTrackConfig config) { output = config; routeChangeAt = 0; }
        @Override public void onAudioTrackReleased(EventTime event, AudioSink.AudioTrackConfig config) {
            if (output == config) output = null;
        }
    };
    public String audioRoute() {
        int state = player.getPlaybackState();
        if (state == Player.STATE_IDLE || state == Player.STATE_ENDED) return "idle";
        if (output == null) return routeChangeAt != 0 && SystemClock.elapsedRealtime()-routeChangeAt < 5000L ? "switching" : "idle";
        String route = pcm.tracks.route(output.offload);
        if (route.startsWith("pcm_") && !"pcm_offload".equals(route)) {
            androidx.media3.common.Format input = player.getAudioFormat();
            if (input != null && "audio/flac".equals(input.sampleMimeType) && "pcm_unsupported".equals(route)) return "flac_unsupported";
        }
        return route;
    }
    private final LocalPlayback playback;
    private final ExoPlayer player;
    private final Handler handler;
    private final FsPcmProcessor pcm;
    private final PowerManager.WakeLock handoff;
    private final ArrayList<Promise> pending = new ArrayList<>();
    private long fadeMs, tailMs, manualStart, fadeFrom = -1;
    private float baseVolume, manualGain, envelope = 1f;
    private boolean advanced, startFade;

    FsAudio(Context context, LocalPlayback playback, ExoPlayer player, FsPcmProcessor pcm) {

        this.playback = playback;
        this.player = player;
        this.pcm = pcm;
        handler = new Handler(player.getApplicationLooper());
        baseVolume = player.getVolume();
        PowerManager power = (PowerManager)context.getSystemService(Context.POWER_SERVICE);
        handoff = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, context.getPackageName()+":handoff");
        handoff.setReferenceCounted(false);
        player.addListener(this);
        player.addAnalyticsListener(monitor);
        onPlaybackParametersChanged(player.getPlaybackParameters());
    }

    @Override public void onPlaybackParametersChanged(androidx.media3.common.PlaybackParameters params) {
        pcm.tracks.setSpeed(params.speed, params.pitch);
    }

    public void options(String json) {
        try {
            JSONObject data = new JSONObject(json);
            fadeMs = (long)(FsDsp.number(data,"fade",0,0,5)*1000);
            tailMs = (long)(FsDsp.number(data,"tail",0,0,5)*1000);
            JSONObject fx = data.optJSONObject("effects");
            if (fx != null && !fx.optBoolean("eq") && !fx.optBoolean("advanced") && !fx.optBoolean("pan") && fx.optInt("room") == 0) fx = null;
            pcm.options(fx,tailMs > 0);
            boolean offload = data.optBoolean("offload") && fx == null && tailMs == 0;
            TrackSelectionParameters.AudioOffloadPreferences prefs = new TrackSelectionParameters.AudioOffloadPreferences.Builder()
                .setAudioOffloadMode(offload ? TrackSelectionParameters.AudioOffloadPreferences.AUDIO_OFFLOAD_MODE_ENABLED
                        : TrackSelectionParameters.AudioOffloadPreferences.AUDIO_OFFLOAD_MODE_DISABLED).build();
            reconfigureOutput(offload, prefs);

            if (fadeMs == 0) { finishManual(); setEnvelope(1); }
            schedule();
        } catch (JSONException ignored) { /* Keep the last validated configuration. */ }
    }
    void beginTrack() {
        handler.removeCallbacks(this);
        finishManual();
        advanced = false;
        startFade = fadeMs > 0;
        fadeFrom = -1;
        pcm.newTrack();
        setEnvelope(startFade ? 0f : 1f);
    }
    private boolean playable() {
        Track track = playback.getCurrentTrack();
        return track != null && !track.originalItem.getString("id", "").endsWith("__//default");
    }
    private void hold() { handoff.acquire(45000L); }
    private void release() { if (handoff.isHeld()) handoff.release(); }
    public float volume() { return baseVolume; }
    public void volume(float value) {
        baseVolume = Math.max(0f,Math.min(1f,value));
        setEnvelope(envelope);
    }
    private void setEnvelope(float value) {
        envelope = Math.max(0f,Math.min(1f,value));
        float target = baseVolume*envelope;
        if (Math.abs(player.getVolume() - target) > 0.00001f) player.setVolume(target);
    }
    /** Keep all pending stop requests moving when focus changes, playback stalls or the service exits. */
    public void beforeStop(Promise callback) {
        if (fadeMs <= 0 || !playable() || !player.isPlaying() || envelope <= 0) {
            callback.resolve(null);
            return;
        }
        if (pending.isEmpty()) {
            hold();
            handler.removeCallbacks(fadeDeadline);
            handler.postDelayed(fadeDeadline, fadeMs + 400L);
            manualStart = SystemClock.elapsedRealtime();
            manualGain = envelope;
        }
        pending.add(callback);
        schedule();
    }
    // End the pending handoff even if the renderer stops delivering callbacks.
    private final Runnable fadeDeadline = this::finishManual;
    private void finishManual() {
        handler.removeCallbacks(fadeDeadline);
        for (Promise callback : pending) callback.resolve(null);
        pending.clear();
    }
    private void schedule() {
        handler.removeCallbacks(this);
        if (player.isPlaying() && (fadeMs > 0 || tailMs > 0 || !pending.isEmpty())) handler.post(this);
    }
    @Override public void onMediaItemTransition(MediaItem mediaItem, int reason) {
        if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO && player.getPlayWhenReady()) hold();
        finishManual();
        pcm.newTrack();
        advanced = false;
        fadeFrom = -1;
        startFade = playable() && fadeMs > 0;
        setEnvelope(startFade ? 0f : 1f);
        if (player.isPlaying()) onIsPlayingChanged(true);
    }
    @Override public void onPositionDiscontinuity(Player.PositionInfo oldPosition, Player.PositionInfo newPosition, int reason) {
        if (reason == Player.DISCONTINUITY_REASON_SEEK) {
            pcm.newTrack();
            advanced = false;
            if (player.isPlaying() && oldPosition.mediaItemIndex == newPosition.mediaItemIndex) {
                fadeFrom = -1;
                startFade = false;
                setEnvelope(1f);
            }
        }
    }
    @Override public void onIsPlayingChanged(boolean playing) {
        handler.removeCallbacks(this);
        if (!playing) { finishManual(); return; }
        if (!playable()) return;
        release();
        if (startFade) {
            startFade = false;
            fadeFrom = player.getCurrentPosition();
        }
        schedule();
    }
    @Override public void onPlaybackStateChanged(int state) {
        if (state == Player.STATE_ENDED && player.getPlayWhenReady()) hold();
    }
    @Override public void onPlayerError(PlaybackException error) { finishManual(); release(); }
    @Override public void run() {
        if (!player.isPlaying() || !playable()) { finishManual(); return; }
        long position = player.getCurrentPosition();
        long duration = player.getDuration();
        long left = duration == C.TIME_UNSET || duration <= 0 ? Long.MAX_VALUE : Math.max(0,duration-position);
        float gain = 1f;
        boolean fading = false;
        if (fadeMs > 0) {
            if (fadeFrom >= 0 && position - fadeFrom < fadeMs) {
                gain = Math.max(0,position-fadeFrom)/(float)fadeMs;
                fading = true;
            } else fadeFrom = -1;
            if (left < fadeMs) {
                gain = Math.min(gain,left/(float)fadeMs);
                fading = true;
            }
            if (!pending.isEmpty()) {
                float fraction = (SystemClock.elapsedRealtime()-manualStart)/(float)fadeMs;
                gain = Math.min(gain,manualGain*(1f-fraction));
                fading = true;
                if (gain <= 0) {
                    setEnvelope(0f);
                    finishManual();
                    return;
                }
            }
        }
        setEnvelope(gain);
        if (!advanced && pending.isEmpty() && tailMs > 0 && position > 5000 && left <= 10000 &&
                pcm.silenceMs() >= tailMs) {
            advanced = true;
            hold();
            playback.fsSilentEnd();
            return;
        }
        handler.postDelayed(this,fading ? 20L : left < 11000 ? 80L : 400L);
    }
    void destroy() {
        pcm.tracks.clear();
        player.removeAnalyticsListener(monitor);
        handler.removeCallbacks(this);
        player.removeListener(this);
        finishManual();
        release();
    }
}
