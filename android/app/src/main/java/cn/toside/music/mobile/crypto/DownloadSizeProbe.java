package cn.toside.music.mobile.crypto;

import java.io.IOException;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.CookieJar;
import okhttp3.Dispatcher;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/** Read only response headers. A server may ignore Range and return the whole track. */
final class DownloadSizeProbe {
  private static final Pattern RANGE = Pattern.compile("bytes\\s+0-\\d+/(\\d+)", Pattern.CASE_INSENSITIVE);
  private static final String USER_AGENT = "Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 "
      + "(KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36";
  private final Dispatcher dispatcher = new Dispatcher();
  private final OkHttpClient client;

  interface Result { void complete(long bytes); }

  DownloadSizeProbe() {
    dispatcher.setMaxRequests(3);
    client = new OkHttpClient.Builder().dispatcher(dispatcher).cookieJar(CookieJar.NO_COOKIES)
        .retryOnConnectionFailure(false).callTimeout(4, TimeUnit.SECONDS).build();
  }

  void request(String group, String url, Result result) {
    try {
      Request request = new Request.Builder().url(url).tag(group).head()
          .header("User-Agent", USER_AGENT).header("Accept-Encoding", "identity").build();
      if (!request.url().username().isEmpty() || !request.url().password().isEmpty()) {
        result.complete(0);
        return;
      }
      enqueue(request, result);
    } catch (IllegalArgumentException invalidUrl) {
      result.complete(0);
    }
  }

  private void enqueue(Request request, Result result) {
    client.newCall(request).enqueue(new Callback() {
      @Override public void onFailure(Call call, IOException error) {
        result.complete(0);
      }

      @Override public void onResponse(Call call, Response response) {
        boolean head = request.method().equals("HEAD");
        long bytes;
        int status = response.code();
        try (Response headers = response) {
          bytes = length(headers);
          if (!head) call.cancel(); // Never drain an ignored or unbounded range into memory.
        }
        if (head && bytes == 0 && (status == 200 || status == 403 || status == 405 || status == 501)) {
          synchronized (DownloadSizeProbe.this) {
            if (!call.isCanceled()) {
              enqueue(request.newBuilder().get().header("Range", "bytes=0-0").build(), result);
              return;
            }
          }
        }
        result.complete(bytes);
      }
    });
  }

  private static long length(Response response) {
    String mime = response.header("Content-Type", "").toLowerCase(Locale.ROOT);
    if (mime.startsWith("text/") || mime.contains("json") || mime.contains("xml") || mime.contains("mpegurl")
        || !"identity".equalsIgnoreCase(response.header("Content-Encoding", "identity"))) return 0;
    String value;
    if (response.code() == 206) {
      Matcher range = RANGE.matcher(response.header("Content-Range", "").trim());
      if (!range.matches()) return 0;
      value = range.group(1);
    } else if (response.code() == 200 && response.header("Content-Range") == null) {
      value = response.header("Content-Length", "");
    } else return 0;
    try {
      long size = Long.parseLong(value);
      return size > 1 ? size : 0;
    } catch (NumberFormatException ignored) {
      return 0;
    }
  }

  synchronized void cancel(String group) {
    for (Call call : dispatcher.queuedCalls()) if (group.equals(call.request().tag())) call.cancel();
    for (Call call : dispatcher.runningCalls()) if (group.equals(call.request().tag())) call.cancel();
  }
}
