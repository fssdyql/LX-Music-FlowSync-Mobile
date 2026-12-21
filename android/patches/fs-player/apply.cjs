'use strict'
const fs = require('node:fs')
const path = require('node:path')
const root = path.join(__dirname, '../../../node_modules/react-native-track-player/android/src/main/java/com/guichaguri/trackplayer')
const marker = '// FS Music: Media3 audio and session integration v1'
const apply = () => {
  // Use the Android plugin already supplied by the root build, not a second AGP 7.x classpath.
  const libraryBuild = path.resolve(__dirname, '../../../node_modules/react-native-track-player/android/build.gradle')
  const buildText = fs.readFileSync(libraryBuild, 'utf8')
  const duplicate = "classpath 'com.android.tools.build:gradle:7.0.4'"
  const inherited = '// Android Gradle plugin supplied by the host project.'
  if (buildText.includes(duplicate)) fs.writeFileSync(libraryBuild, buildText.replace(duplicate, inherited))
  else if (!buildText.includes(inherited)) throw Error('Unexpected player build plugin declaration')
  const updates = new Map()
  const patch = (file, edit) => {
    const dest = path.join(root, file)
    const original = fs.readFileSync(dest, 'utf8')
    if (original.includes(marker)) return
    let data = original.replace(/\r\n/g, '\n')
    const replace = (before, after) => {
      if (data.split(before).length !== 2) throw Error('TrackPlayer source mismatch in ' + file + ': ' + before)
      data = data.replace(before, () => after)
    }
    edit(replace, () => data)
    updates.set(dest, marker + '\n' + data)
  }
  patch('service/metadata/MetadataManager.java', (replace, source) => {
    const artwork = 'public void onResourceReady(@NonNull Bitmap resource, Transition<? super Bitmap> transition) {'
    replace(artwork,artwork + '\n                        if (metadata != prevMetadata) return;')
  })
  patch('module/MusicModule.java', replace => {
    const play = 'public void play(final Promise callback) {'
    replace(play,`public void fsAudioOptions(final String json) {
        waitForConnection(() -> {
            if (binder.getPlayback() instanceof com.guichaguri.trackplayer.service.player.LocalPlayback)
                ((com.guichaguri.trackplayer.service.player.LocalPlayback)binder.getPlayback()).fsAudio.options(json);
        });
    }

    @ReactMethod
    public void fsFadeBeforeStop(final Promise callback) {
        waitForConnection(() -> {
            if (binder.getPlayback() instanceof com.guichaguri.trackplayer.service.player.LocalPlayback)
                ((com.guichaguri.trackplayer.service.player.LocalPlayback)binder.getPlayback()).fsAudio.beforeStop(callback);
            else callback.resolve(null);
        });
    }

    @ReactMethod
    ` + play)
  })
  patch('service/player/LocalPlayback.java', replace => {
    const name = 'public class LocalPlayback extends ExoPlayback<ExoPlayer> {'
    const init = 'super(context, manager, player, autoUpdateMetadata);'
    replace(name, name + '\n    public final FsAudio fsAudio;')
    replace(init,init + '\n        fsAudio = new FsAudio(context, this, player, fsRenderers.pcm);')
    replace('return player.getVolume();','return fsAudio.volume();')
    replace('player.setVolume(volume);','fsAudio.volume(volume);')
    replace('super.destroy();','fsAudio.destroy();\n        super.destroy();')
    replace('LocalPlayback(Context context, MusicManager manager, ExoPlayer player,', 'LocalPlayback(Context context, MusicManager manager, ExoPlayer player, FsRenderers fsRenderers,')
  })
  patch('service/MusicManager.java', replace => {
    const factory = 'com.guichaguri.trackplayer.service.player.FsRenderers'
    replace('DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(service);', factory+' renderersFactory = new '+factory+'(service);')
    replace('new LocalPlayback(service, this, player, cacheMaxSize, autoUpdateMetadata);','new LocalPlayback(service, this, player, renderersFactory, cacheMaxSize, autoUpdateMetadata);')
    replace('.setWakeMode(WAKE_MODE_NONE)', '.setWakeMode(C.WAKE_MODE_LOCAL)')
  })
  for (const file of ['FsAudio.java', 'FsPcmProcessor.java', 'FsDsp.java', 'FsRenderers.java']) {
    const folder = 'player'
    updates.set(path.join(root, 'service', folder, file), fs.readFileSync(path.join(__dirname, file), 'utf8'))
  }
  // Apply separately so an existing player with the first audio patch upgrades in place.
  function inject(file, signature, code) {
    const target = path.join(root, file)
    let source = (updates.get(target) || fs.readFileSync(target, 'utf8')).replace(/\r\n/g, '\n')
    const start = '    // FS_REPLACE_START'
    const end = '    // FS_REPLACE_END'
    const old = source.indexOf('public void fsReplaceTrack(')
    if (source.includes(start)) {
      const stop = source.indexOf(end, source.indexOf(start))
      if (stop < 0) throw Error('Incomplete native patch ' + file)
      source = source.slice(0, source.indexOf(start)) + source.slice(stop + end.length).replace(/^\s*\n/, '')
    } else if (old >= 0) {
      const from = file.includes('MusicModule') ? source.lastIndexOf('    @ReactMethod', old) : source.lastIndexOf('    // Build the media sources', old)
      const to = source.indexOf(signature, old)
      if (from < 0 || to < old) throw Error('Unexpected old player patch ' + file)
      source = source.slice(0, from) + source.slice(to)
    }
    if (source.split(signature).length !== 2) throw Error('Player method not found in ' + file)
    updates.set(target, source.replace(signature, () => [start, code.trimEnd(), end, signature].join('\n')))
  }
  inject('module/MusicModule.java', '    @ReactMethod\n    public void fsAudioOptions', fs.readFileSync(path.join(__dirname, 'replace-bridge.java.inc'), 'utf8'))
  inject('service/player/LocalPlayback.java', '    @Override\n    public void play()', fs.readFileSync(path.join(__dirname, 'replace-local.java.inc'), 'utf8'))
  // Include the queue identity in the native end event; an old event cannot advance a new selection.
  const musicPath = path.join(root, 'service/MusicManager.java')
  const manager = (updates.get(musicPath) || fs.readFileSync(musicPath, 'utf8')).replace(/\r\n/g, '\n')
  if (!manager.includes('bundle.putString("fsTrackId"')) {
    const point = 'service.emit(MusicEvents.PLAYBACK_QUEUE_ENDED, bundle);'
    if (!manager.includes(point)) throw Error('No queue-ended hook')
    updates.set(musicPath, manager.replace(point, 'Track ended = playback.getCurrentTrack();\n        if (ended != null) bundle.putString("fsTrackId", ended.originalItem.getString("id", ""));\n        ' + point))
  }
  // Apply refinements to both a fresh install and an already patched player.
  function refine(file, before, after) {
    const dest = path.join(root, file)
    const data = (updates.get(dest) || fs.readFileSync(dest, 'utf8')).replace(/\r\n/g, '\n')
    if (data.includes(after)) return
    if (data.split(before).length !== 2) throw Error('Unexpected player code: ' + file + ' ' + before.slice(0, 52))
    updates.set(dest, data.replace(before, () => after))
  }
  const playbackFile = 'service/player/ExoPlayback.java'
  const metadataFile = 'service/metadata/MetadataManager.java'
  refine(playbackFile, 'if(state == PlaybackStateCompat.STATE_STOPPED) {',
    'if(state == PlaybackStateCompat.STATE_STOPPED && player.getPlaybackState() == Player.STATE_ENDED) {')
  // Natural end hands off to the next item. Release playback locks without dropping the session.
  refine(playbackFile, "} else if(Utils.isStopped(state) && !Utils.isStopped(previousState)) {\n                manager.onStop();\n            }",
    "} else if(state == PlaybackStateCompat.STATE_STOPPED) {\n                manager.onPause();\n            } else if (state == PlaybackStateCompat.STATE_NONE) {\n                manager.onStop();\n            }")
  refine(metadataFile, 'session.setPlaybackState(pb.build());',
    'if (playback.getState() == PlaybackStateCompat.STATE_STOPPED && playback.getCurrentTrack() != null) {\n            pb.setState(PlaybackStateCompat.STATE_PAUSED, playback.getPosition(), 0f);\n        }\n        session.setPlaybackState(pb.build());')
  refine(metadataFile, "builder.setContentTitle(track.title);", "metadata.putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_TITLE, track.title);\n        metadata.putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_SUBTITLE, track.artist);\n        metadata.putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_DESCRIPTION, track.album);\n        builder.setContentTitle(track.title);")
  refine(metadataFile, "prevMetadata.putString(METADATA_KEY_TITLE, data.getString(\"title\"));", "prevMetadata.putString(METADATA_KEY_TITLE, data.getString(\"title\"));\n            prevMetadata.putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_TITLE, data.getString(\"title\"));\n            builder.setContentTitle(data.getString(\"title\"));")
  refine(metadataFile, "prevMetadata.putString(METADATA_KEY_ARTIST, data.getString(\"artist\"));", "prevMetadata.putString(METADATA_KEY_ARTIST, data.getString(\"artist\"));\n            prevMetadata.putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_SUBTITLE, data.getString(\"artist\"));\n            builder.setContentText(data.getString(\"artist\"));")
  refine(metadataFile, "prevMetadata.putString(METADATA_KEY_ALBUM, data.getString(\"album\"));", "prevMetadata.putString(METADATA_KEY_ALBUM, data.getString(\"album\"));\n            prevMetadata.putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_DESCRIPTION, data.getString(\"album\"));\n            builder.setSubText(data.getString(\"album\"));")
  refine(metadataFile, "prevArtwork = track.artwork;", "builder.setLargeIcon((Bitmap) null);\n            prevArtwork = track.artwork;")
  refine(metadataFile, "session.setMetadata(prevMetadata.build());\n      updatePlaybackState(manager.getPlayback());", "session.setMetadata(prevMetadata.build());\n      updatePlaybackState(manager.getPlayback());\n        if (session.isActive()) updateNotification();")
  refine(metadataFile, "private void updatePlaybackState(ExoPlayback playback) {", "private void fsSyncDuration(ExoPlayback playback) {\n        if (prevMetadata == null || playback == null) return;\n        long durationMs = playback.getDuration();\n        if (durationMs <= 0) return;\n        if (prevMetadata.build().getLong(METADATA_KEY_DURATION) == durationMs) return;\n        prevMetadata.putLong(METADATA_KEY_DURATION, durationMs);\n        session.setMetadata(prevMetadata.build());\n    }\n\n    private void updatePlaybackState(ExoPlayback playback) {\n        fsSyncDuration(playback);")
  refine(metadataFile, "pb.setActions(actions);", "long systemActions = actions;\n        if (playback.getDuration() > 0) systemActions |= PlaybackStateCompat.ACTION_SEEK_TO;\n        pb.setActions(systemActions);")
  // DAV is private progressive media: do not redirect or reuse cached audio across installations.
  // Keep the initial, queue-less media session paused until the user requests real audio.
  refine(metadataFile, 'private MediaMetadataCompat.Builder prevMetadata = null;',
    'private MediaMetadataCompat.Builder prevMetadata = null;\n    private long fsPausedPositionMs = -1;')
  refine(metadataFile, 'prevMetadata = metadata;', `prevMetadata = metadata;
        if (!isPlaying && track instanceof com.guichaguri.trackplayer.service.models.NowPlayingMetadata && playback.getCurrentTrack() == null) {
            double elapsed = ((com.guichaguri.trackplayer.service.models.NowPlayingMetadata) track).elapsedTime;
            fsPausedPositionMs = Math.max(0L, Math.round(elapsed * 1000d));
        } else {
            fsPausedPositionMs = -1;
        }`)
  refine(metadataFile, 'pb.setState(playback.getState(), playback.getPosition(), playback.getRate());',
`if (fsPausedPositionMs >= 0 && playback.getCurrentTrack() == null) {
            pb.setActions((actions | PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PLAY_PAUSE)
                & ~(PlaybackStateCompat.ACTION_PAUSE | PlaybackStateCompat.ACTION_SEEK_TO));
            pb.setState(PlaybackStateCompat.STATE_PAUSED, fsPausedPositionMs, 0f);
        } else {
            fsPausedPositionMs = -1;
            pb.setState(playback.getState(), playback.getPosition(), playback.getRate());
        }`)
  for (const file of ['FsDav.java', 'FsDavSource.java']) {
    updates.set(path.join(root, 'service', 'player', file), fs.readFileSync(path.join(__dirname, file), 'utf8'))
  }
  const trackFile = 'service/models/Track.java'
  refine(trackFile, 'public Uri uri;', 'public Uri uri;\n    private final String fsDavId;')
  refine(trackFile, 'resourceId = Utils.getRawResourceId(context, bundle, "url");', 'fsDavId = bundle.getString("fsDavId");\n        bundle.remove("fsDavId");\n        resourceId = Utils.getRawResourceId(context, bundle, "url");')
  refine(trackFile, '} else if(Utils.isLocal(uri)) {', '} else if(fsDavId != null) {\n            ds = () -> new com.guichaguri.trackplayer.service.player.FsDavSource(fsDavId, uri);\n        } else if(Utils.isLocal(uri)) {')
  const okHttp = 'api "com.squareup.okhttp3:okhttp:4.9.2"'
  const gradle = fs.readFileSync(libraryBuild, 'utf8')
  if (!gradle.includes(okHttp)) {
    const media = 'implementation "androidx.media3:media3-exoplayer:1.8.0"'
    if (!gradle.includes(media)) throw Error('Unexpected Media3 dependencies')
    fs.writeFileSync(libraryBuild, gradle.replace(media, okHttp + '\n    ' + media))
  }
  for (const [dest, content] of updates) {
    if (!fs.existsSync(dest) || fs.readFileSync(dest, 'utf8') !== content) fs.writeFileSync(dest, content)
  }
  console.log('FS Music: Media3 player integration ready')
}
if (require.main === module) apply()
module.exports = apply
