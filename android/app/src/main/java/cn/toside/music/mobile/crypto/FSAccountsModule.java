package cn.toside.music.mobile.crypto;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.WindowManager;

import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableMapKeySetIterator;

import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import okhttp3.CookieJar;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/** Account secrets are not part of the general settings or JS HTTP cookie jar. */
public final class FSAccountsModule extends ReactContextBaseJavaModule {
    private static final String ALIAS = "fs.music.account.v1";
    private static final String[] SOURCES = {"wy", "tx", "kg", "kw", "mg"};
    private final SharedPreferences vault;
    private final ExecutorService serial = Executors.newSingleThreadExecutor();
    private final ExecutorService network = Executors.newFixedThreadPool(3);
    private boolean shieldOwned;
    private final OkHttpClient http = new OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false).callTimeout(12, TimeUnit.SECONDS).build();

    FSAccountsModule(ReactApplicationContext context) {
        super(context);
        vault = context.getSharedPreferences(ALIAS, Context.MODE_PRIVATE);
    }

    @Override public String getName() { return "FSAccounts"; }

    private SecretKey key() throws Exception {
        if (Build.VERSION.SDK_INT < 23) throw new IllegalStateException();
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }

    private static void checkSource(String source) {
        if (!Arrays.asList(SOURCES).contains(source)) throw new IllegalArgumentException();
    }

    private void put(SharedPreferences.Editor edit, String source, String value) throws Exception {
        checkSource(source);
        if (value == null || value.isEmpty()) { edit.remove(source); return; }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(source.getBytes(StandardCharsets.UTF_8));
        String iv = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP);
        String data = Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        edit.putString(source, iv + "." + data);
    }

    @ReactMethod public void read(String source, Promise result) {
        serial.execute(() -> {
            try {
                checkSource(source);
                String stored = vault.getString(source, "");
                if (stored == null || stored.isEmpty()) { result.resolve(""); return; }
                String[] parts = stored.split("[.]");
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
                cipher.updateAAD(source.getBytes(StandardCharsets.UTF_8));
                result.resolve(new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
            } catch (Exception ignored) { result.reject("E_VAULT", "Account unavailable"); }
        });
    }

    @ReactMethod public void status(Promise result) {
        serial.execute(() -> {
            try {
                JSONObject state = new JSONObject();
                for (String source : SOURCES) state.put(source, vault.contains(source));
                state.put("enabled", vault.getBoolean("enabled", false));
                result.resolve(state.toString());
            } catch (Exception ignored) { result.reject("E_VAULT", "Account unavailable"); }
        });
    }

    // One commit per operation, including a validated, all-or-nothing backup restore.
    @ReactMethod public void save(String data, Promise result) {
        serial.execute(() -> {
            try {
                JSONObject patch = new JSONObject(data);
                SharedPreferences.Editor edit = vault.edit();
                for (String source : SOURCES) if (patch.has(source)) put(edit, source, patch.getString(source));
                if (patch.has("enabled")) edit.putBoolean("enabled", patch.getBoolean("enabled"));
                if (!edit.commit()) throw new IllegalStateException();
                result.resolve(null);
            } catch (Exception ignored) { result.reject("E_VAULT", "Cannot store account"); }
        });
    }

    @ReactMethod public void shield(boolean on) {
        getReactApplicationContext().runOnUiQueueThread(() -> {
            android.app.Activity activity = getCurrentActivity();
            if (activity == null) return;
            int flag = WindowManager.LayoutParams.FLAG_SECURE;
            if (on && (activity.getWindow().getAttributes().flags & flag) == 0) {
                activity.getWindow().addFlags(flag);
                shieldOwned = true;
            } else if (!on && shieldOwned) {
                activity.getWindow().clearFlags(flag);
                shieldOwned = false;
            }
        });
    }

    private static boolean allowed(String source, String host) {
        switch (source) {
            case "wy": return host.equals("music.163.com");
            case "tx": return host.equals("u.y.qq.com") || host.equals("c.y.qq.com");
            case "kw": return host.equals("www.kuwo.cn") || host.equals("nplserver.kuwo.cn");
            case "kg": return host.equals("gateway.kugou.com") || host.equals("wwwapi.kugou.com");
            case "mg": return host.equals("app.c.nf.migu.cn") || host.equals("music.migu.cn");
            default: return false;
        }
    }

    @ReactMethod public void request(String source, String url, ReadableMap headers, String data, String contentType, Promise result) {
        network.execute(() -> {
            try {
                Request.Builder builder = new Request.Builder().url(url);
                ReadableMapKeySetIterator it = headers.keySetIterator();
                while (it.hasNextKey()) {
                    String name = it.nextKey();
                    String key = name.toLowerCase(Locale.ROOT);
                    if (key.equals("host") || key.equals("connection") || key.equals("content-length") || key.equals("transfer-encoding")) throw new IllegalArgumentException();
                    builder.header(name, headers.getString(name));
                }
                if (data != null) builder.post(RequestBody.create(MediaType.parse(contentType), data));
                Request request = builder.build();
                if (!request.isHttps() || request.url().port() != 443 || !allowed(source, request.url().host())) throw new IllegalArgumentException();
                try (Response response = http.newCall(request).execute()) {
                    if (!response.isSuccessful() || response.body() == null) throw new IllegalStateException();
                    if (source.equals("mg") && request.url().encodedPath().equals("/strategy/pc/listen/v2.0")) {
                        result.resolve(Base64.encodeToString(response.body().bytes(), Base64.NO_WRAP));
                    } else {
                        result.resolve(response.body().string());
                    }
                }
            } catch (Exception ignored) {
                // Do not include request headers, query strings or server responses in diagnostics.
                result.reject("E_ACCOUNT_HTTP", "Account request failed");
            }
        });
    }

    private String optionsKey(String id) throws Exception {
        if (id == null || id.isEmpty() || id.length() > 512) throw new IllegalArgumentException();
        byte[] digest = java.security.MessageDigest.getInstance("SHA-256").digest(id.getBytes(StandardCharsets.UTF_8));
        return "plugin." + Base64.encodeToString(digest, Base64.URL_SAFE | Base64.NO_WRAP);
    }
    @ReactMethod public void readPluginOptions(String id, Promise result) {
        serial.execute(() -> {
            try {
                String slot = optionsKey(id);
                SharedPreferences prefs = getReactApplicationContext().getSharedPreferences("fs.music.mf.options", Context.MODE_PRIVATE);
                String saved = prefs.getString(slot, "");
                if (saved == null || saved.isEmpty()) { result.resolve("{}"); return; }
                String[] parts = saved.split("[.]");
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
                cipher.updateAAD(slot.getBytes(StandardCharsets.UTF_8));
                result.resolve(new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
            } catch (Exception ignored) { result.reject("E_MF_OPTIONS", "Cannot read plugin options"); }
        });
    }
    @ReactMethod public void savePluginOptions(String id, String json, Promise result) {
        serial.execute(() -> {
            try {
                String slot = optionsKey(id);
                SharedPreferences.Editor editor = getReactApplicationContext().getSharedPreferences("fs.music.mf.options", Context.MODE_PRIVATE).edit();
                if (json == null || json.isEmpty() || "{}".equals(json)) editor.remove(slot);
                else {
                    if (json.length() > 65536) throw new IllegalArgumentException();
                    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                    cipher.init(Cipher.ENCRYPT_MODE, key());
                    cipher.updateAAD(slot.getBytes(StandardCharsets.UTF_8));
                    String iv = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP);
                    String data = Base64.encodeToString(cipher.doFinal(json.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
                    editor.putString(slot, iv + "." + data);
                }
                if (!editor.commit()) throw new java.io.IOException();
                result.resolve(null);
            } catch (Exception ignored) { result.reject("E_MF_OPTIONS", "Cannot save plugin options"); }
        });
    }
}
