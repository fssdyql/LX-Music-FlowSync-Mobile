package com.guichaguri.trackplayer.service.player;

import org.json.JSONArray;
import org.json.JSONObject;

/** Per-stream, sample-rate aware stereo effects. All allocations are outside the sample loop. */
final class FsDsp {
    static final int[] HZ = {31,62,125,250,500,1000,2000,4000,8000,16000};
    private final Filter[] filters;
    private final Room left, right;
    private final float dry, wet, separation, trim;
    private final double step;
    private double phase;
    private final boolean stereo;
    float l, r;

    FsDsp(JSONObject options, int rate, int channels) {
        stereo = channels == 2;
        boolean eq = options.optBoolean("eq");
        boolean advanced = options.optBoolean("advanced");
        JSONArray extra = options.optJSONArray("bands");
        int n = advanced && extra != null ? Math.min(12, extra.length()) : 0;
        filters = new Filter[(eq ? 10 : 0) + n];
        if (eq) for (int i = 0; i < HZ.length; i++) {
            filters[i] = new Filter(rate, HZ[i], 1.414, number(options, "hz"+HZ[i], 0, -12, 12), "peaking");
        }
        for (int i = 0; i < n; i++) {
            JSONObject b = extra.optJSONObject(i);
            if (b == null) b = new JSONObject();
            filters[filters.length - n + i] = new Filter(rate, number(b,"frequency",1000,20,20000),
                number(b,"Q",1,0.2f,16), number(b,"gain",0,-18,18), b.optString("type","peaking"));
        }
        trim = (eq || advanced) ? (float)Math.pow(10, number(options,"preamp",0,-18,6)/20.0) : 1;
        int room = Math.max(0, Math.min(4, options.optInt("room",0)));
        wet = room == 0 ? 0 : number(options,"sendGain",0.25f,0,1);
        dry = room == 0 ? 1 : number(options,"mainGain",1,0,1);
        left = wet > 0 ? new Room(rate, room, 0) : null;
        right = wet > 0 && stereo ? new Room(rate, room, 23) : null;
        boolean surround = stereo && options.optBoolean("pan");
        separation = surround ? number(options,"width",0.5f,0,1) : 0;
        step = surround ? 2*Math.PI*number(options,"speed",0.12f,0,1)/rate : 0;
    }

    static float number(JSONObject obj, String key, float def, float lo, float hi) {
        double n = obj.optDouble(key, def);
        return Double.isNaN(n) || Double.isInfinite(n) ? def : (float)Math.max(lo,Math.min(hi,n));
    }

    void sample(float inputL, float inputR) {
        l = inputL * trim;
        r = inputR * trim;
        for (Filter f : filters) {
            l = f.apply(l,0);
            if (stereo) r = f.apply(r,1);
        }
        if (separation != 0) {
            float side = (l-r) * separation * 0.32f;
            float pan = (float)Math.sin(phase)*separation;
            phase += step;
            if (phase > 2*Math.PI) phase -= 2*Math.PI;
            l = (l+side)*(1-0.65f*Math.max(0,pan));
            r = (r-side)*(1+0.65f*Math.min(0,pan));
        }
        if (left != null) {
            float mono = stereo ? 0.5f*(l+r) : l;
            l = dry*l + wet*left.apply(mono);
            if (right != null) r = dry*r + wet*right.apply(mono);
        }
    }

    /** Audio EQ Cookbook biquads. Keep filter histories private to each channel. */
    private static final class Filter {
        private final double[] z1 = new double[2], z2 = new double[2];
        private double b0 = 1, b1, b2, a1, a2;
        Filter(int rate, double frequency, double q, double gain, String type) {
            if (frequency >= rate * 0.49) return;
            // A pass filter exposes cutoff only. Ignore resonance retained from another type.
            if ("lowpass".equals(type) || "highpass".equals(type)) q = Math.sqrt(0.5);
            double omega = 2*Math.PI*frequency/rate;
            double c = Math.cos(omega), s = Math.sin(omega), alpha = s/(2*q);
            double a = Math.pow(10,gain/40), ap = a+1, am = a-1, k = Math.sqrt(2*a)*s;
            double a0 = 1+alpha;
            a1 = -2*c;
            a2 = 1-alpha;
            switch (type) {
                case "lowpass": b0 = b2 = (1-c)/2; b1 = 1-c; break;
                case "highpass": b0 = b2 = (1+c)/2; b1 = -1-c; break;
                case "bandpass": b0 = alpha; b1 = 0; b2 = -alpha; break;
                case "notch": b0 = b2 = 1; b1 = -2*c; break;
                case "lowshelf":
                    b0 = a*(ap-am*c+k); b1 = 2*a*(am-ap*c); b2 = a*(ap-am*c-k);
                    a0 = ap+am*c+k; a1 = -2*(am+ap*c); a2 = ap+am*c-k; break;
                case "highshelf":
                    b0 = a*(ap+am*c+k); b1 = -2*a*(am+ap*c); b2 = a*(ap+am*c-k);
                    a0 = ap-am*c+k; a1 = 2*(am-ap*c); a2 = ap-am*c-k; break;
                default:
                    b0 = 1+alpha*a; b1 = -2*c; b2 = 1-alpha*a;
                    a0 = 1+alpha/a; a2 = 1-alpha/a;
            }
            b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
        }
        float apply(float x, int ch) {
            double y = b0*x + z1[ch];
            z1[ch] = b1*x - a1*y + z2[ch];
            z2[ch] = b2*x - a2*y;
            return (float)y;
        }
    }

    /** Parallel damped combs followed by diffusion; decorrelated delays for L/R. */
    private static final class Room {
        private final float[][] taps = new float[5][];
        private final float[] low = new float[4];
        private final int[] pos = new int[5];
        private final float decay;
        Room(int rate, int size, int spread) {
            int[] delay = {1116,1277,1422,1557,556};
            for (int i=0; i<delay.length; i++) {
                int frames = (int)((delay[i]+spread)*(rate/44100.0)*(0.4+size*0.22));
                taps[i] = new float[Math.max(1,frames)];
            }
            decay = 0.56f + size*0.08f;
        }
        float apply(float x) {
            float sum = 0;
            for (int i=0; i<4; i++) {
                float v = taps[i][pos[i]];
                low[i] += (v-low[i])*0.68f;
                taps[i][pos[i]] = x + decay*low[i];
                if (++pos[i] == taps[i].length) pos[i] = 0;
                sum += 0.22f*v;
            }
            float echo = taps[4][pos[4]];
            float y = echo - 0.5f*sum;
            taps[4][pos[4]] = sum + y*0.5f;
            if (++pos[4] == taps[4].length) pos[4] = 0;
            return y;
        }
    }
}
