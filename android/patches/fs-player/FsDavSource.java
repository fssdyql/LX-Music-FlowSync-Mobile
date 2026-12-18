package com.guichaguri.trackplayer.service.player;

import android.net.Uri;
import androidx.media3.common.C;
import androidx.media3.datasource.BaseDataSource;
import androidx.media3.datasource.DataSpec;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.util.UUID;
import okhttp3.Response;

/** Progressive media only. Keep private audio out of the shared, URL-keyed player cache. */
public final class FsDavSource extends BaseDataSource {
    private final String id;
    private final Uri target;
    private final String key = "play:" + UUID.randomUUID();
    private FsDav session;
    private Response response;
    private InputStream stream;
    private long remaining;
    private boolean started;

    public FsDavSource(String id, Uri target) {
        super(true);
        this.id = id;
        this.target = target;
    }

    @Override public long open(DataSpec spec) throws IOException {
        if (!target.equals(spec.uri)) throw new IOException("Unexpected DAV file");
        transferInitializing(spec);
        session = FsDav.require(id);
        try {
            response = session.open(key, target.toString(), spec.position, spec.length);
            stream = response.body().byteStream();
            long skip = response.code() == 200 ? spec.position : 0;
            remaining = spec.length;
            if (remaining == C.LENGTH_UNSET && response.body().contentLength() >= 0) {
                remaining = response.body().contentLength() - skip;
                if (remaining < 0) throw new EOFException();
            }
            while (skip > 0) {
                long n = stream.skip(skip);
                if (n == 0) {
                    if (stream.read() < 0) throw new EOFException();
                    n = 1;
                }
                skip -= n;
            }
            started = true;
            transferStarted(spec);
            return remaining;
        } catch (IOException | RuntimeException e) { close(); throw e; }
    }

    @Override public int read(byte[] buffer, int offset, int length) throws IOException {
        if (length == 0) return 0;
        if (remaining == 0) return C.RESULT_END_OF_INPUT;
        int read = stream.read(buffer, offset, remaining == C.LENGTH_UNSET ? length : (int)Math.min(remaining, length));
        if (read < 0) return C.RESULT_END_OF_INPUT;
        if (remaining != C.LENGTH_UNSET) remaining -= read;
        bytesTransferred(read);
        return read;
    }

    @Override public Uri getUri() { return started ? target : null; }

    @Override public void close() {
        if (response != null) response.close();
        if (session != null) session.done(key);
        response = null;
        session = null;
        stream = null;
        if (started) { started = false; transferEnded(); }
    }
}
