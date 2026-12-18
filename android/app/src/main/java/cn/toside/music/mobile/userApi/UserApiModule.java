package cn.toside.music.mobile.userApi;

import com.guichaguri.trackplayer.service.player.FsDav;
import com.facebook.react.bridge.Promise;

import android.os.Bundle;
import android.os.Handler;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableMap;
import java.lang.Thread;

public class UserApiModule extends ReactContextBaseJavaModule {
  private final java.util.Map<String, JavaScriptThread> runtimes = new java.util.HashMap<>();
  private final ReactApplicationContext reactContext;
  private UtilsEvent utilsEvent;

  private int listenerCount = 0;

  UserApiModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.utilsEvent = null;
    this.reactContext = reactContext;
  }

  @Override
  public String getName() {
    return "UserApiModule";
  }

  @ReactMethod
  public void addListener(String eventName) {
    if (listenerCount == 0) {
      // Set up any upstream listeners or background tasks as necessary
    }

    listenerCount += 1;
  }

  @ReactMethod
  public void removeListeners(Integer count) {
    listenerCount -= count;
    if (listenerCount == 0) {
      // Remove upstream listeners, stop unnecessary background tasks
    }
  }

  @ReactMethod
  public synchronized void loadScript(String runtimeId, ReadableMap data) {
    if (utilsEvent == null) utilsEvent = new UtilsEvent(reactContext);
    Bundle info = Arguments.toBundle(data);
    if (info == null || runtimes.containsKey(runtimeId)) return;
    Bundle dav = info.getBundle("fsDav");
    info.remove("fsDav");
    if (dav != null) FsDav.register(runtimeId, dav.getString("url", ""), dav.getString("username", ""), dav.getString("password", ""), dav.getString("searchPath", "/"));
    JavaScriptThread worker = new JavaScriptThread(reactContext, info);
    JsHandler events = new JsHandler(reactContext.getMainLooper(), utilsEvent, runtimeId);
    worker.setUncaughtExceptionHandler((thread, error) -> {
      events.sendMessage(events.obtainMessage(HandlerWhat.INIT_FAILED, "Script execution failed"));
      synchronized (UserApiModule.this) {
        if (runtimes.get(runtimeId) == thread) { runtimes.remove(runtimeId); FsDav.revoke(runtimeId); }
      }
    });
    worker.prepareHandler(events);
    runtimes.put(runtimeId, worker);
    worker.getHandler().sendEmptyMessage(HandlerWhat.INIT);
  }

  @ReactMethod
  public synchronized void sendAction(String runtimeId, String action, String info) {
    JavaScriptThread worker = runtimes.get(runtimeId);
    if (worker == null) return;
    Handler handler = worker.getHandler();
    handler.sendMessage(handler.obtainMessage(HandlerWhat.ACTION, new Object[]{action, info}));
  }

  @ReactMethod
  public synchronized void destroyRuntime(String runtimeId) {
    FsDav.revoke(runtimeId);
    JavaScriptThread worker = runtimes.remove(runtimeId);
    if (worker != null) worker.stopThread();
  }

  @ReactMethod
  public synchronized void destroy() {
    for (JavaScriptThread worker : runtimes.values()) worker.stopThread();
    for (String id : runtimes.keySet()) FsDav.revoke(id);
    runtimes.clear();
  }

  @ReactMethod
  public void davList(String id, String key, String url, String body, Promise result) {
    android.os.AsyncTask.THREAD_POOL_EXECUTOR.execute(() -> {
      try { result.resolve(FsDav.require(id).list("list:" + key, url, body)); }
      catch (Exception ignored) { result.reject("FS_DAV_DIRECTORY", "WebDAV directory unavailable"); }
    });
  }

  @ReactMethod
  public void davDownload(String id, String job, String path, Promise result) {
    android.os.AsyncTask.THREAD_POOL_EXECUTOR.execute(() -> {
      String key = "download:" + job;
      try {
        if (!job.matches("[a-z0-9]+-[a-z0-9]+")) throw new java.io.IOException();
        java.io.File target = new java.io.File(reactContext.getCacheDir(), "fsdl-" + job + ".part");
        FsDav session = FsDav.require(id);
        long count = session.download(key, path, target, (done, size) -> {
          com.facebook.react.bridge.WritableMap event = Arguments.createMap();
          event.putString("job", job);
          event.putDouble("bytesWritten", done);
          event.putDouble("contentLength", size);
          reactContext.getJSModule(com.facebook.react.modules.core.DeviceEventManagerModule.RCTDeviceEventEmitter.class)
              .emit("fsDavProgress", event);
        });
        result.resolve((double)count);
      } catch (Exception ignored) { result.reject("FS_DAV_DOWNLOAD", "WebDAV download failed"); }
    });
  }

  @ReactMethod
  public void davCancel(String id, String key) { FsDav.cancel(id, key); }

  @Override
  public void invalidate() {
    destroy();
    super.invalidate();
  }
}
