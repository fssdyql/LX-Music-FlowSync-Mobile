    @ReactMethod
    public void fsReplaceTrack(final String json, final double seconds, final Promise result) {
        waitForConnection(() -> {
            try {
                if (!(binder.getPlayback() instanceof com.guichaguri.trackplayer.service.player.LocalPlayback)) {
                    result.reject("FS_NO_LOCAL_PLAYER", "Media3 playback unavailable");
                    return;
                }
                org.json.JSONObject input = new org.json.JSONObject(json);
                Bundle data = new Bundle();
                for (String key : new String[]{"id", "musicId", "url", "title", "artist", "album", "artwork", "userAgent", "lyric", "fsDavId"}) {
                    if (!input.isNull(key) && !input.optString(key).isEmpty()) data.putString(key, input.getString(key));
                }
                if (!data.containsKey("url") || !data.containsKey("id")) {
                    result.reject("FS_INVALID_MEDIA", "Missing audio URI or id");
                    return;
                }
                ((com.guichaguri.trackplayer.service.player.LocalPlayback)binder.getPlayback())
                    .fsReplaceTrack(data, input.getString("endId"), Math.max(0L, Math.round(seconds * 1000d)), binder.getRatingType(), result);
            } catch (Exception failure) {
                result.reject("FS_INPUT", failure.getClass().getSimpleName());
            }
        });
    }

    @ReactMethod
    public void fsAudioRoute(final Promise promise) {
        waitForConnection(() -> {
            if (binder.getPlayback() instanceof com.guichaguri.trackplayer.service.player.LocalPlayback) {
                promise.resolve(((com.guichaguri.trackplayer.service.player.LocalPlayback)binder.getPlayback()).fsAudio.audioRoute());
            } else promise.resolve("idle");
        });
    }

