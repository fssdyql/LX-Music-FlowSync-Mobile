    // One real media item. Natural end and tail trimming share the service's queue-ended event.
    public void fsReplaceTrack(android.os.Bundle data, String endId, long position, int ratingType, Promise result) {
        String stage = "FS_TRACK";
        try {
            Track song = new Track(context, data, ratingType);
            stage = "FS_SOURCE";
            MediaSource media = song.toMediaSource(context, this);
            stage = "FS_QUEUE";
            player.pause();
            lastKnownWindow = androidx.media3.common.C.INDEX_UNSET;
            lastKnownPosition = androidx.media3.common.C.INDEX_UNSET;
            queue.clear();
            queue.add(song);
            fsAudio.beginTrack();
            player.setMediaSource(media, position);
            stage = "FS_METADATA";
            manager.getMetadata().updateMetadata(this, song, false);
            stage = "FS_PREPARE";
            prepared = false;
            prepare();
            stage = "FS_PLAY";
            player.play();
            manager.getMetadata().setActive(true);
            manager.getMetadata().updatePlayback(this, player.isPlaying());
            result.resolve(null);
        } catch (Exception failure) {
            result.reject(stage, failure.getClass().getSimpleName());
        }
    }

    void fsSilentEnd() {
        if (player.getPlaybackState() == Player.STATE_ENDED || !player.getPlayWhenReady()) return;
        player.pause();
        manager.onEnd(getCurrentTrackIndex(), getPosition());
    }
