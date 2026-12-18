package com.guichaguri.trackplayer.service.player;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.Credentials;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/** A separate, memory-only HTTP client for each active DAV installation. */
public final class FsDav {
    private static final Map<String, FsDav> sessions = new ConcurrentHashMap<>();
    private final Map<String, Call> pending = new ConcurrentHashMap<>();
    private final OkHttpClient client = new OkHttpClient.Builder()
            .followRedirects(false).followSslRedirects(false)
            .connectTimeout(10, TimeUnit.SECONDS).readTimeout(45, TimeUnit.SECONDS).build();
    private final HttpUrl root;
    private final List<List<String>> folders = new ArrayList<>();
    private final String auth;
    private boolean closed;

    private FsDav(String url, String username, String password, String paths) {
        root = HttpUrl.get(url.trim());
        if (!plain(root) || username.isEmpty() || username.contains(":") || password.isEmpty()) {
            throw new IllegalArgumentException("Invalid DAV configuration");
        }
        auth = Credentials.basic(username, password, StandardCharsets.UTF_8);
        for (String path : paths.split(",", -1)) {
            List<String> folder = segments(root);
            for (String piece : path.trim().split("/")) {
                if (piece.isEmpty()) continue;
                if (!safe(piece)) throw new IllegalArgumentException("Invalid DAV directory");
                folder.add(piece);
            }
            folders.add(folder);
        }
    }

    private static boolean safe(String part) {
        return !part.equals(".") && !part.equals("..") && part.indexOf('/') == -1 && part.indexOf('\\') == -1
                && part.indexOf('\0') == -1 && part.indexOf('\r') == -1 && part.indexOf('\n') == -1;
    }

    private static boolean plain(HttpUrl url) {
        return url.username().isEmpty() && url.password().isEmpty() && url.query() == null && url.fragment() == null;
    }

    private static List<String> segments(HttpUrl url) {
        List<String> result = new ArrayList<>();
        for (String part : url.pathSegments()) {
            if (!safe(part)) throw new IllegalArgumentException("Invalid DAV path");
            if (!part.isEmpty()) result.add(part);
        }
        return result;
    }

    public static boolean register(String id, String url, String username, String password, String paths) {
        try {
            FsDav value = new FsDav(url, username, password, paths);
            return sessions.putIfAbsent(id, value) == null;
        } catch (RuntimeException ignored) { return false; }
    }

    public static FsDav require(String id) throws IOException {
        FsDav session = sessions.get(id);
        if (session == null) throw new IOException("DAV source unavailable");
        return session;
    }

    public static void revoke(String id) {
        FsDav session = sessions.remove(id);
        if (session == null) return;
        synchronized (session) {
            session.closed = true;
            for (Call call : session.pending.values()) call.cancel();
            session.pending.clear();
            session.client.connectionPool().evictAll();
        }
    }

    public static void cancel(String id, String key) {
        FsDav session = sessions.get(id);
        if (session == null) return;
        Call call = session.pending.remove(key);
        if (call != null) call.cancel();
    }

    private HttpUrl checked(String raw, boolean directory) throws IOException {
        HttpUrl url = HttpUrl.parse(raw);
        if (url == null || !plain(url) || !root.scheme().equals(url.scheme()) || !root.host().equals(url.host())
                || url.port() != root.port() || raw.indexOf('\\') >= 0 || raw.contains("/../")
                || url.encodedPath().endsWith("/") != directory) throw new IOException("Unexpected DAV server");
        List<String> path;
        try { path = segments(url); } catch (RuntimeException ignored) { throw new IOException("Invalid DAV path"); }
        if (!directory && !path.isEmpty()) path.remove(path.size() - 1);
        if (!folders.contains(path)) throw new IOException("Unexpected DAV folder");
        return url;
    }

    private synchronized Call start(String key, Request request) throws IOException {
        if (closed || pending.containsKey(key)) throw new IOException("DAV request unavailable");
        Call call = client.newCall(request);
        pending.put(key, call);
        return call;
    }

    public void done(String key) { pending.remove(key); }

    public String list(String key, String url, String xml) throws IOException {
        Request request = new Request.Builder().url(checked(url, true)).header("Authorization", auth)
                .header("Depth", "1").header("Accept", "application/xml, text/xml")
                .method("PROPFIND", RequestBody.create(MediaType.parse("application/xml; charset=utf-8"), xml)).build();
        Call call = start(key, request);
        call.timeout().timeout(10, TimeUnit.SECONDS);
        try (Response response = call.execute()) {
            if (!response.isSuccessful() || response.body() == null) throw new IOException("DAV directory failed");
            if (response.body().source().request(8388609L)) throw new IOException("DAV directory too large");
            return response.body().string();
        } finally { done(key); }
    }

    public interface Progress { void update(long count, long size); }

    public long download(String key, String url, java.io.File target, Progress listener) throws IOException {
        long count = 0, last = 0;
        boolean complete = false;
        try (Response response = open(key, url, 0, -1)) {
            long size = response.body().contentLength();
            if (response.code() == 206 && !response.header("Content-Range", "").equals("bytes 0-" + (size - 1) + "/" + size)) {
                throw new IOException("Incomplete DAV file");
            }
            try (java.io.FileOutputStream output = new java.io.FileOutputStream(target)) {
                byte[] buffer = new byte[65536];
                java.io.InputStream input = response.body().byteStream();
                int n;
                while ((n = input.read(buffer)) != -1) {
                    output.write(buffer, 0, n);
                    count += n;
                    long now = System.nanoTime();
                    if (now - last >= 350000000L) { listener.update(count, size); last = now; }
                }
                if (count == 0 || (size >= 0 && count != size)) throw new IOException("Incomplete DAV file");
            }
            complete = true;
            return count;
        } finally {
            done(key);
            if (!complete) target.delete();
        }
    }

    /** The caller owns the response until close and then calls done(key). */
    public Response open(String key, String url, long offset, long length) throws IOException {
        Request.Builder request = new Request.Builder().url(checked(url, false)).header("Authorization", auth)
                .header("Accept-Encoding", "identity");
        if (offset > 0 || length > 0) request.header("Range", "bytes=" + offset + "-" + (length > 0 ? Long.toString(offset + length - 1) : ""));
        Call call = start(key, request.build());
        try {
            Response response = call.execute();
            if ((response.code() != 200 && response.code() != 206) || response.body() == null ||
                    (response.code() == 206 && !response.header("Content-Range", "").startsWith("bytes " + offset + "-"))) {
                response.close();
                throw new IOException("DAV media failed");
            }
            return response;
        } catch (IOException | RuntimeException e) {
            done(key);
            throw e;
        }
    }
}
