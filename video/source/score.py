# The film's sound, made from nothing: music at 96 beats a minute, every effect at the moment the picture does it, and the voice on top.
import numpy as np, json, sys, wave, subprocess
F = sys.argv[1]; SR = 48000; T = 25.0; N = int(SR * (T + 5)); B = 0.625; S16 = B / 4
rng = np.random.default_rng(11); ev = json.load(open(F + '/events.json'))
bus = {k: np.zeros((N, 2)) for k in ('music', 'msend', 'fx', 'fsend')}
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
NAMES = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
def nt(s): b = s[1:-1]; return 12 * (int(s[-1]) + 1) + NAMES[s[0]] + (-1 if b == 'b' else 1 if b == '#' else 0)
ch = lambda s: [nt(x) for x in s.split()]
def tt(d): return np.arange(int(d * SR)) / SR
def put(b, x, t, g=1.0, pan=0.0, send=0.0):
    """x mono or stereo, at t seconds. pan -1..1, a number or a curve."""
    i = int(round(t * SR)); x = np.asarray(x)
    if x.ndim == 1: p = (np.asarray(pan) + 1) * np.pi / 4; x = np.stack([x * np.cos(p), x * np.sin(p)], 1) * 1.2
    if i < 0: x = x[-i:]; i = 0
    n = min(len(x), N - i)
    if n <= 0: return
    bus[b][i:i + n] += x[:n] * g
    if send: bus['msend' if b == 'music' else 'fsend'][i:i + n] += x[:n] * g * send
def filt(x, f):  # f(freqs) -> gain, zero phase
    n = 1 << int(np.ceil(np.log2(len(x) + 4096))); X = np.fft.rfft(x, n, axis=0); w = f(np.fft.rfftfreq(n, 1 / SR)); return np.fft.irfft(X * (w if x.ndim == 1 else w[:, None]), n, axis=0)[:len(x)]
lp = lambda x, c, o=4: filt(x, lambda f: 1 / np.sqrt(1 + (f / c) ** (2 * o)))
hp = lambda x, c, o=4: filt(x, lambda f: 1 / np.sqrt(1 + (c / np.maximum(f, 1e-3)) ** (2 * o)))
bp = lambda x, c, w: filt(x, lambda f: np.exp(-0.5 * (np.log2(np.maximum(f, 1) / c) / w) ** 2))
noise = lambda d, st=False: rng.standard_normal((int(d * SR), 2) if st else int(d * SR))
def curve(d, pts): p = np.array(pts, float); return np.interp(tt(d), p[:, 0], p[:, 1])
def ec(d, pts): p = np.array(pts, float); return np.exp(np.interp(tt(d), p[:, 0], np.log(np.maximum(p[:, 1], 1e-4))))
def sweep(d, fc, width, amp):
    """Noise through a band that moves: fc (Hz) and amp are (time, value) points, width in octaves."""
    n = int(d * SR); w = 2048; h = 512; x = rng.standard_normal((n + 2 * w, 2)); y = np.zeros_like(x); win = np.hanning(w + 1)[:-1]; f = np.maximum(np.fft.rfftfreq(w, 1 / SR), 1); p = np.array(fc, float)
    for i in range(0, n + w, h):
        c = np.exp(np.interp((i - w / 2) / SR, p[:, 0], np.log(p[:, 1]))); g = np.exp(-0.5 * (np.log2(f / c) / width) ** 2) / np.sqrt(c / 1000)
        y[i:i + w] += np.fft.irfft(np.fft.rfft(x[i:i + w] * win[:, None], axis=0) * g[:, None], axis=0) * win[:, None]
    return y[w:w + n] * ec(d, amp)[:, None] * 0.75
def tone(f, d): f = np.broadcast_to(f, int(d * SR)); return 2 * np.pi * np.cumsum(f) / SR
def saw(f, d, ph):  # band-limited enough
    dt = f / SR; p = (ph + np.arange(int(d * SR)) * dt) % 1; y = 2 * p - 1; a = p < dt; y[a] -= 2 * p[a] / dt - (p[a] / dt) ** 2 - 1; a = p > 1 - dt; q = (p[a] - 1) / dt; y[a] -= q * q + 2 * q + 1; return y
def pad(notes, t, d, bright, g=1.0, att=0.5, rel=0.7, voices=7, det=0.0032, send=0.35, vow=0.0):
    """Wide strings of saws; `bright` moves between five openings of the filter (0..4)."""
    L = d + rel; X = np.zeros((int(L * SR), 2))
    for m in notes:
        for v in range(voices):
            k = (v / (voices - 1) - 0.5) * 2; y = saw(hz(m) * (1 + k * det) * (1 + rng.uniform(-3e-4, 3e-4)), L, rng.random()); p = (k * 0.85 * (1 if v % 2 else -1) + 1) * np.pi / 4; X[:, 0] += y * np.cos(p); X[:, 1] += y * np.sin(p)
    X /= voices ** 0.5 * len(notes) ** 0.6 * 2.2
    b = np.clip(curve(L, bright), 0, 4); Y = sum(lp(X, c, 2) * np.clip(1 - np.abs(b - i), 0, 1)[:, None] for i, c in enumerate((320, 760, 1700, 3800, 8500)))
    if vow: Y = Y * (1 - vow) + vow * 2.6 * filt(X, lambda f: sum(a * np.exp(-0.5 * ((f - c) / w) ** 2) for c, w, a in ((620, 110, 1), (1060, 130, .7), (2600, 260, .28), (3400, 300, .16))))
    e = np.minimum(1, tt(L) / att) ** 1.5 * np.clip((L - tt(L)) / rel, 0, 1) ** 1.6
    put('music', Y * e[:, None], t, g, send=send)
def glass(m, d=1.6, i=2.4):
    f = hz(m); t = tt(d); return np.sin(2 * np.pi * f * t + i * np.exp(-t * 9) * np.sin(2 * np.pi * f * 3.007 * t)) * np.exp(-t * 3.2) * np.minimum(1, t / .003) + 0.28 * np.sin(2 * np.pi * f * 2.001 * t) * np.exp(-t * 5.5)
def pluck(m, d=.5, b=9, dec=1.0):
    f = hz(m); t = tt(d); return sum(np.sin(2 * np.pi * f * k * t * (1 + 2e-4 * k * k)) * np.exp(-t * dec * (5 + 2.4 * k)) / k ** 1.15 for k in range(1, b) if f * k < 15000) * np.minimum(1, t / .002) * np.clip((d - t) / .03, 0, 1)
def echo(x, t, g, pan=.35, n=4, fb=.42, step=3 * S16, send=.3):
    for k in range(n): put('music', x if k == 0 else lp(x, 5200 / k ** .7, 1), t + k * step, g * fb ** k, pan * (1 if k % 2 else -1), send)
def boom(t, g=1., f0=78, f1=31, d=2.0, dirt=.5):
    x = np.sin(tone(f1 + (f0 - f1) * np.exp(-tt(d) * 9), d)) * np.exp(-tt(d) * 2.1); x = np.tanh(x * 1.7) * .8; put('fx', x * np.minimum(1, tt(d) / .002), t, g); y = lp(noise(d, True), 900, 1) * np.exp(-tt(d) * 7)[:, None]; put('fx', y, t, g * dirt * .5, send=.5)
def crash(t, g=1., d=2.6, c=5200): put('fx', filt(noise(d, True), lambda f: 1 / np.sqrt(1 + (f / c) ** 2) * (f / (f + 500))) * (np.exp(-tt(d) * 2.6) * np.minimum(1, tt(d) / .004))[:, None], t, g * .42, send=.4)
def metal(t, f=196., g=1., d=3.0):
    x = np.zeros((int(d * SR), 2))
    for k, (r, a) in enumerate(((1, 1), (1.503, .7), (2.0, .6), (2.76, .5), (3.76, .32), (5.4, .28), (7.1, .18), (9.3, .1))):
        for s in (0, 1): x[:, s] += a * np.sin(2 * np.pi * f * r * (1 + (.0011 if s else -.0011)) * tt(d) + k) * np.exp(-tt(d) * (1.3 + .75 * k))
    put('fx', x * np.minimum(1, tt(d) / .002)[:, None], t, g * .16, send=.6)
def kick(t, g=1.): d = .42; x = np.tanh(1.6 * np.sin(tone(46 + 105 * np.exp(-tt(d) * 32), d)) * np.exp(-tt(d) * 8.5)); x[:240] += hp(noise(.005), 1500) * .35; put('music', x * np.minimum(1, tt(d) / .001), t, g * .62)
def tom(t, g=1., f=62, pan=0.): d = .9; x = np.sin(tone(f + f * .9 * np.exp(-tt(d) * 26), d)) * np.exp(-tt(d) * 5.5) + .35 * lp(noise(d), 700, 1) * np.exp(-tt(d) * 24); put('music', x, t, g * .5, pan, .45)
def hat(t, g=1., pan=.2, d=.05): put('music', hp(noise(d + .02), 7200, 2) * np.exp(-tt(d + .02) * 3.2 / d), t, g * .075, pan, .08)
def clap(t, g=1.): d = .3; e = sum(np.where(tt(d) >= o, np.exp(-(tt(d) - o) * r), 0) for o, r in ((0, 190), (.011, 190), (.023, 24))); put('music', bp(noise(d, True), 1700, .75) * e[:, None], t, g * .30, send=.35)
def tick(t, f=2100, g=1., pan=0., d=.045): put('fx', (np.sin(2 * np.pi * f * tt(d)) * .6 + np.sin(2 * np.pi * f * 1.51 * tt(d)) * .3) * np.exp(-tt(d) * 95) + hp(noise(d), 3000) * np.exp(-tt(d) * 420) * .5, t, g * .16, pan, .22)
def whoosh(t0, tp, t1, f, g=1., w=.75, pan=(-.6, .6), send=.25):
    d = t1 - t0; p = tp - t0; x = sweep(d, [(0, f[0]), (p, f[1]), (d, f[2])], w, [(0, .002), (p * .6, .16), (p, 1), (min(d, p + (d - p) * .45), .25), (d, .002)]); q = (np.linspace(pan[0], pan[1], len(x)) + 1) * np.pi / 4; put('fx', x * np.stack([np.cos(q), np.sin(q)], 1) * 1.3, t0, g * .5, send=send)

# ---------------------------------------------------------------- the music
C = [  # start, end, bass, chord
 (0, 2.5, 'D2', 'A2 D3 E3 A3'), (2.5, 5, 'Bb1', 'F2 D3 F3 A3 C4 F4'), (5, 6.25, 'G1', 'D2 Bb2 F3 A3 D4'), (6.25, 7.5, 'C2', 'G2 C3 F3 G3 D4 G4'),
 (7.5, 10, 'F1', 'C3 F3 A3 C4 G4 C5'), (10, 11.25, 'D2', 'A2 F3 A3 C4 E4'), (11.25, 12.7, 'Bb1', 'F2 D3 F3 C4'), (13.25, 15, 'Bb1', 'F3 C4 D4 F4 C5'),
 (15, 17.5, 'D2', 'A2 F3 A3 C4 D4'), (17.5, 18.75, 'Bb1', 'F2 D3 F3 A3 D4'), (18.75, 20, 'C2', 'G2 E3 G3 C4 D4'), (20, 21.25, 'F1', 'C3 F3 A3 C4 G4'), (21.25, 22.5, 'C2', 'G2 F3 G3 Bb3 D4'), (22.5, 25.0, 'F1', 'C3 F3 A3 C4 F4 G4 C5')]
LOOK = {0: ([(0, .1), (2.5, .9)], .34, 1.2), 2.5: ([(0, 1.7), (.6, 1.3), (2.5, 1.6)], .62, .05), 5: ([(0, 1.2), (1.25, 1.9)], .50, .12), 6.25: ([(0, 1.7), (1.25, 3.1)], .56, .10), 7.5: ([(0, 3.4), (.5, 2.2), (2.5, 1.5)], .80, .012), 10: ([(0, 2.0), (1.25, 1.2)], .48, .02),
 11.25: ([(0, .8), (1.45, 2.4)], .36, .15), 13.25: ([(0, .7), (.5, 1.5), (1.75, 1.9)], .62, .25), 15: ([(0, 1.6), (2.5, 2.2)], .42, .02), 17.5: ([(0, 2.2), (1.25, 2.4)], .52, .05), 18.75: ([(0, 2.0), (1.25, 2.6)], .52, .08), 20: ([(0, 2.7), (1.25, 1.9)], .60, .03), 21.25: ([(0, 1.2), (1.25, 1.6)], .40, .15), 22.5: ([(0, 3.8), (.6, 2.5), (2.5, 1.2)], .86, .012)}
for a, b, bass, c in C:
    br, g, att = LOOK[a]; big = a in (7.5, 22.5); pad(ch(c), a, b - a, br, g, att, 1.6 if a == 22.5 else .55, vow=.34 if big or a in (2.5, 20) else .16)
    d = b - a + .15; f = hz(nt(bass)); x = np.sin(tone(f, d)) + .55 * np.sin(tone(2 * f, d)) + .22 * np.sin(tone(3 * f, d)) + .3 * lp(saw(f, d, 0), 380, 2); e = np.minimum(1, tt(d) / (.5 if a in (0, 13.25) else .02)) * np.clip((d - tt(d)) / .18, 0, 1)
    if not 15 <= a < 20: put('music', np.tanh(x * .9) * e, a, .30 if a not in (0, 13.25) else .17)
# pulsing bass under the route
for a, b, bass, _ in C:
    if 15 <= a < 20:
        f = hz(nt(bass))
        for k in range(int(round((b - a) / (B / 2)))):
            d = B / 2 * .9; x = np.tanh(1.5 * (np.sin(tone(f, d)) + .5 * lp(saw(f * 2, d, 0), 500 + 260 * (k % 4 == 0), 2))) * np.exp(-tt(d) * 3.2) * np.minimum(1, tt(d) / .004) * np.clip((d - tt(d)) / .02, 0, 1); put('music', x, a + k * B / 2, .34)
# the question, and at the end the question again
for t, m, g in ((.625, 'A4', .5), (.9375, 'D5', .6), (1.25, 'E5', .6), (1.875, 'A5', .8), (21.25, 'G4', .5), (21.5625, 'C5', .55), (21.875, 'D5', .42), (22.1875, 'G5', .8)): echo(glass(nt(m)), t, g * .20, n=5)
# ice, while nobody speaks
for t, m, g in ((13.75, 'F6', .5), (13.90625, 'C6', .38), (14.21875, 'D6', .5), (14.375, 'A6', .42), (14.6875, 'G6', .55)): echo(glass(nt(m), 1.8, 3.4), t, g * .17, .5, 4, .4)
# its answer: the name's four notes
for t0, up, g in ((7.5, 0, 1.), (22.5, 0, 1.), (22.5 + 6 * S16, 12, .34)):
    for k, m in enumerate(('C5', 'F5', 'G5', 'C6')): echo(glass(nt(m) + up, 2.4, 3.0), t0 + k * S16, .23 * g * (1 + .15 * (k == 3)), .45, 4, .38)
def arp(t0, t1, g0, g1, br0, br1, octs=(0, 12)):
    n = int(round((t1 - t0) / S16))
    for k in range(n):
        t = t0 + k * S16; c = next(ch(x[3]) for x in C if x[0] <= t + 1e-6 < x[1]); c = [m + 12 for m in c if m > 47]; seq = c + [m + octs[1] for m in c[:3]]; m = seq[(k * 5 + (k // 8)) % len(seq)]; u = k / max(1, n - 1)
        x = pluck(m, .42, int(3 + br0 + (br1 - br0) * u), 1.1); put('music', x, t, (g0 + (g1 - g0) * u) * (1.25 if k % 4 == 0 else .85), .55 * np.sin(k * 1.9), .22); put('music', lp(x, 3000, 1), t + 3 * S16, (g0 + (g1 - g0) * u) * .33, -.55 * np.sin(k * 1.9), .3)
arp(5, 7.5, .03, .15, 1, 9); arp(7.5, 10, .12, .10, 8, 5); arp(10, 11.25, .09, .05, 5, 3); arp(15, 17.5, .13, .17, 5, 9); arp(17.5, 20, .18, .16, 9, 9); arp(20, 21.25, .14, .06, 8, 3); arp(22.5, 24.0, .11, .02, 8, 2)
# drums
for t, g, f in ((2.5, .9, 52), (5, .7, 55), (5.625, .4, 55), (6.25, .7, 60), (6.5625, .4, 60), (6.875, .6, 66), (7.03125, .5, 66), (7.1875, .7, 74), (7.34375, .8, 82), (8.75, .55, 55), (9.375, .5, 60), (9.6875, .5, 66), (10, .8, 52), (11.25, .35, 52), (11.875, .45, 58), (12.1875, .5, 64)): tom(t, g, f, .25 * np.sin(t * 9))
for bar in (15, 17.5):
    for b, g in ((0, 1), (1.5, .6), (2.5, .85), (3.5, .45)): kick(bar + b * B, g)
    for b in (1, 3): clap(bar + b * B, .8)
    for k in range(16): hat(bar + k * S16, (.9 if k % 4 == 2 else .45) * (.6 if bar == 15 and k < 8 else 1), .3 * (-1) ** k)
for t, g in ((20, .9), (20.9375, .5)): kick(t, g)
clap(20.625, .6)
for k in range(8): hat(20 + k * S16, .5 * (1 - k / 10), .3 * (-1) ** k)
for k in range(8): tom(17.1875 + k * S16 / 2 if k < 2 else 17.1875 + k * S16 / 2, .25 + .07 * k, 60 + 5 * k, .5 * np.sin(k)) if k < 4 else None
for k in range(8): hat(8.75 + k * S16, .4, .3 * (-1) ** k)

# ---------------------------------------------------------------- what the picture does
# through the o's, into the light of two suns
whoosh(0.0, .34, 1.5, (120, 430, 170), .40, .9, (-.4, .4))  # the camera lifts off the galaxy
whoosh(1.70, 2.36, 2.72, (220, 1500, 420), .85, .8, (-.2, .2)); boom(2.5, .62, 66, 31, 2.0, .2); put('fx', sweep(2.6, [(0, 5200), (2.6, 3200)], .5, [(0, .001), (.35, 1), (1.4, .4), (2.6, .001)]), 2.36, .05, send=.6)
tick(2.95, 1500, .8, .1); tick(3.51, 1900, .6, .3)
# up and out over the whole galaxy
whoosh(4.30, 5.35, 6.8, (140, 720, 260), 1.05, .95, (.5, -.2)); 
for i in range(15): tick(5.62 + .024 * i, 1700 + 90 * (i * 7 % 15), .30, .7 * np.sin(i * 2.4))
# the name
whoosh(6.85, 7.44, 7.58, (240, 2400, 900), .95, .7, (-.7, 0)); boom(7.5, 1.05, 84, 31, 2.4, .8); crash(7.5, .75); metal(7.5, 174.6, 1.0); whoosh(7.46, 7.7, 8.7, (900, 500, 160), .5, .9, (-.8, .8), .5); whoosh(8.50, 8.92, 9.2, (400, 2100, 1500), .55, .7, (0, .5))
# fourteen hundred worlds, each with its own small sound as it lands
scale = [nt(x) for x in 'F6 G6 A6 C7 D7 F7 G7 A7 C8'.split()]
L = sorted(ev['landings']); grain = {m: (np.sin(2 * np.pi * hz(m) * tt(.14)) * np.exp(-tt(.14) * 42) * np.minimum(1, tt(.14) / .0015)) for m in scale}
for i, (t, x) in enumerate(L):
    if i % 2 == 0 or i < 60 or i > 1350: put('fx', grain[scale[int(rng.integers(0, 3) + 6 * (t - L[0][0]) / (L[-1][0] - L[0][0]))]], t, .017 * rng.uniform(.5, 1.3), float(np.clip(x, -1, 1)) * .85, .35)
put('fx', sweep(1.7, [(0, 500), (1.2, 2600), (1.7, 3800)], .8, [(0, .002), (.5, .35), (1.25, 1), (1.45, .2), (1.7, .001)]), 8.62, .20, send=.3)
boom(10.0, .55, 70, 34, 1.4, .4); crash(10.0, .28, 1.6, 7000); boom(10.35, .32, 90, 48, .7, .3); tick(10.35, 1300, .8)
whoosh(10.62, 11.24, 11.85, (170, 900, 300), 1.0, .85, (-.5, .5))
# typing
for t, f, p in zip((11.62, 11.77, 11.92, 12.07), (1650, 1850, 2080, 2470), (-.05, .05, 0, .1)): tick(t, f, 1.5, p, .06); put('fx', lp(noise(.03), 1800) * np.exp(-tt(.03) * 160), t, .30, p, .1)
tick(11.77, 900, .7, .1, .09); tick(12.36, 1240, 1.9, 0, .09); tick(12.385, 2480, 1.3, 0, .12); boom(12.36, .30, 110, 58, .35, .3)
# the jump
d = .36; e = ec(d, [(0, .02), (d * .85, 1), (d, .9)]); put('fx', np.tanh(1.4 * (np.sin(tone(ec(d, [(0, 120), (d, 1050)]), d)) + .5 * np.sin(tone(ec(d, [(0, 181), (d, 1580)]), d)))) * e, 12.40, .17, send=.3); whoosh(12.36, 12.73, 12.80, (500, 5200, 6000), 1.1, 1.0, (0, 0), .2)
boom(12.74, .95, 96, 29, 1.1, .7); crash(12.74, .42, .8, 4200)
d = .56; u = tt(d); x = lp(noise(d, True), 210, 2) * 3.2 * (1 + .45 * np.sin(2 * np.pi * 21 * u))[:, None] + sweep(d, [(0, 700), (.2, 1500), (.36, 800), (.56, 2600)], .45, [(0, .5), (.4, .6), (.56, 1.2)]) * 1.1; put('fx', x * np.minimum(1, u / .02)[:, None] * np.clip((d - u) / .03, 0, 1)[:, None], 12.72, .26, send=.12)
boom(13.25, .85, 88, 32, 2.0, .45); d = .8; put('fx', np.sin(tone(ec(d, [(0, 980), (.18, 260), (d, 60)]), d)) * np.exp(-tt(d) * 6), 13.25, .09, send=.4); whoosh(13.22, 13.27, 14.1, (3200, 2400, 300), .45, .9, (0, 0), .5)
# an ice world's thin wind, and two panels sliding in
put('fx', sweep(2.0, [(0, 900), (.6, 1500), (1.1, 1050), (2.0, 1900)], .28, [(0, .01), (.6, 1), (1.4, .7), (2.0, .01)]), 13.2, .085, send=.5)
for t, p in ((13.5, -.7), (13.62, .7)): whoosh(t - .02, t + .12, t + .55, (900, 2600, 700), .42, .6, (p, p * .6)); tick(t + .34, 1500 if p < 0 else 1900, .9, p * .7)
for i in range(9): tick(13.98 + .05 * i, 2300 + 130 * (i % 4), .22, .55)
whoosh(14.55, 14.84, 15.12, (300, 2700, 420), 1.15, .8, (-.9, .9)); boom(15.0, .75, 74, 33, 1.5, .5); crash(15.0, .32, 1.6)
# freighters: a low pair of engines, passing
d = 4.2; u = tt(d); f = 55 * ec(d, [(0, 1.06), (1.2, 1), (2.0, 1.0), (2.6, 1.588), (3.1, 1.588), (3.3, 1.06), (d, 1.0)]); x = np.stack([lp(np.tanh(2 * np.sin(tone(f * q, d)) + 1.2 * np.sin(tone(f * q * 1.498, d)) + .8 * noise(d) * .3), 420, 2) for q in (1, 1.006)], 1); put('fx', x * ec(d, [(0, .02), (.3, 1), (1.8, .7), (2.6, 1.2), (3.2, .7), (d, .02)])[:, None], 14.9, .10, send=.2)
tick(15.32, 1400, .7, -.5); whoosh(15.40, 15.52, 15.95, (800, 2300, 600), .38, .6, (.9, .5)); tick(15.78, 1800, .8, .5); boom(17.2, .22, 100, 60, .4, .2); tick(17.2, 1560, 1.0, -.4)
whoosh(16.95, 17.75, 18.35, (180, 1900, 340), .95, 1.0, (-.4, .4))
last = 0
for t, v in ev['counter'][1:]:
    if t - last > .021: last = t; tick(t, 1000 + 1500 * (v - 7100) / 38800, .42, -.45, .022)
boom(18.06, .85, 80, 32, 1.7, .6); crash(18.06, .34, 1.7); tick(18.06, 2600, 1.3, -.4, .12)
# out through the glass, into the evening
whoosh(18.66, 19.38, 20.2, (260, 1100, 240), .95, .9, (.1, .5)); 
for i, t in enumerate((19.42, 19.52, 19.58, 19.66, 19.72, 19.47)): tick(t + .16, (1500, 1700, 1900, 2150, 2400, 1300)[i], .75, .3 + .1 * i, .05)
echo(glass(nt('C6'), 1.4, 2.2), 20.16, .10, .3, 3); put('fx', sweep(6.2, [(0, 380), (1.5, 620), (3, 420), (4.6, 700), (6.2, 360)], .55, [(0, .01), (.8, 1), (3.2, .7), (5.2, .5), (6.2, .01)]), 19.0, .055, send=.2)
whoosh(21.10, 21.52, 22.0, (900, 520, 170), .75, .8, (.3, .8))
whoosh(21.98, 22.45, 22.56, (260, 2600, 900), 1.0, .7, (-.5, 0)); boom(22.5, 1.1, 84, 29, 2.6, .8); crash(22.5, .80, 3.0); metal(22.5, 174.6, 1.05, 3.4)
whoosh(22.94, 23.08, 23.5, (700, 1900, 500), .26, .6, (0, 0)); tick(23.2, 1760, 1.0, 0, .1); tick(23.26, 2640, .8, 0, .14)

# ---------------------------------------------------------------- room, voice, balance
def room(x, d, dark, pre=.018, seed=3):
    r = np.random.default_rng(seed); n = int(d * 1.3 * SR); ir = r.standard_normal((n, 2)) * np.exp(-6.9 * tt(d * 1.3) / d)[:, None]; k = np.linspace(0, 1, 6); a = np.zeros_like(ir)
    for i, c in enumerate(np.geomspace(9000, dark, 6)): a += lp(ir, c, 1) * np.clip(1 - np.abs(np.linspace(0, 1, n) - k[i]) * 5, 0, 1)[:, None]
    a = hp(a, 160, 2); a /= np.sqrt((a ** 2).sum(0)); a = np.concatenate([np.zeros((int(pre * SR), 2)), a]); m = 1 << 22; return np.fft.irfft(np.fft.rfft(x, m, axis=0) * np.fft.rfft(a, m, axis=0), m, axis=0)[:len(x)]
music = bus['music'] + .85 * room(bus['msend'], 2.8, 1500); fx = bus['fx'] + .8 * room(bus['fsend'], 2.2, 1800, .012, 5)
# Dead air in hyperspace: the music stops at the jump and comes back on arrival.
g = np.interp(np.arange(N) / SR, [0, 12.70, 12.745, 13.22, 13.25, 40], [1, 1, .05, .05, 1, 1]); music *= g[:, None]
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', F + '/vo/vo_cut.wav', '-af', 'highpass=f=75,equalizer=f=240:t=q:w=1:g=-2,equalizer=f=3400:t=q:w=.9:g=2.4,equalizer=f=9500:t=q:w=.8:g=1.8,acompressor=threshold=-22dB:ratio=3:attack=6:release=120:makeup=5dB,aresample=48000:resampler=soxr', '-ac', '1', '-c:a', 'pcm_s16le', F + '/vo/vo48.wav'], check=True)
w = wave.open(F + '/vo/vo48.wav'); v = np.frombuffer(w.readframes(w.getnframes()), '<i2') / 32768; v = np.pad(v, (0, max(0, N - len(v))))[:N]
r = lambda x: np.sqrt(np.convolve(x ** 2, np.ones(960) / 960, 'same')); lev = r(v); speech = lev > 10 ** (-38 / 20); v *= 10 ** (-16.0 / 20) / np.sqrt((v[speech] ** 2).mean())
vv = np.stack([v, v], 1); vv = vv + .085 * room(vv, .9, 3500, .02, 9)
# Under the voice the music steps back, most of all where words live.
a = np.roll(np.clip(r(v) / 10 ** (-30 / 20), 0, 1), -int(.05 * SR)); e = np.zeros(N); s = 0.; step = 48; A = a[::step]; E = np.zeros(len(A))
for i, q in enumerate(A): s += (q - s) * (.035 if q > s else .0045); E[i] = s
e = np.interp(np.arange(N), np.arange(len(A)) * step, E); mid = bp(music, 1700, 1.25); TILT = lambda f: 10 ** (np.interp(np.log2(np.maximum(f, 10)), np.log2([10, 24, 33, 45, 60, 90, 130, 200, 300, 500, 1000, 4000, 8000, 12000, 16000, 24000]), [-60, -24, -9, -2.5, 0, 2.5, 4, 3.5, 2.2, 1, 0, -.6, 0, -1, -3, -8]) / 20)
fmid = bp(fx, 1700, 1.35); music = filt(music * (1 - .60 * e)[:, None] - mid * (.28 * e)[:, None], TILT); fx = filt(fx * (1 - .46 * e)[:, None] - fmid * (.40 * e)[:, None], TILT)
MG, FG = float(sys.argv[2]) if len(sys.argv) > 2 else .62, float(sys.argv[3]) if len(sys.argv) > 3 else .62
mix = MG * music + FG * fx + vv; n = int(T * SR); fade = np.interp(np.arange(n) / SR, [0, .03, 24.35, 25], [0, 1, 1, 0])[:, None]
def save(name, x): x = (np.clip(x, -1, 1) * 2147483000).astype('<i4'); o = wave.open(f'{F}/out/{name}.wav', 'wb'); o.setnchannels(2); o.setsampwidth(4); o.setframerate(SR); o.writeframes(x.tobytes()); o.close()
mix = mix[:n] * fade; back = (MG * music + FG * fx)[:n] * fade; save('mix', mix * .5); save('voice', vv[:n] * fade * .5); save('back', back * .5); np.save(F + '/out/parts.npy', np.stack([(MG * music)[:n], (FG * fx)[:n], vv[:n]]).astype('f4'))
db = lambda x: 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)
print('peak', round(float(np.abs(mix).max()), 2)); print('sec   music   fx   voice'); 
for q in range(0, 25): i = slice(q * SR, (q + 1) * SR); print(f'{q:3d} {db(MG * music[i]):7.1f} {db(FG * fx[i]):6.1f} {db(vv[i]):6.1f}')
X = np.abs(np.fft.rfft(back.mean(1))) ** 2; f = np.fft.rfftfreq(n, 1 / SR); ref = None
print('bands', ' '.join(f'{c}:{10 * np.log10(X[(f > c / 1.414) & (f <= c * 1.414)].sum() + 1e-9) - 60:.0f}' for c in (31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000)))

# Loudness as an ear weighs it: how far the voice stands above everything else, and which notes sound in each chord.
K = lambda x: filt(x, lambda f: 10 ** ((4 / (1 + (1500 / np.maximum(f, 1)) ** 4)) / 20) / np.sqrt(1 + (45 / np.maximum(f, 1)) ** 4))
kv, kb = K(vv[:n]), K(back); h = SR // 4; lines = []
for i in range(0, n, h):
    if speech[i:i + h].mean() > .6: lines.append((i / SR, db(kv[i:i + h]) - db(kb[i:i + h])))
print('voice over the rest, dB:', ' '.join(f'{t:.2f}:{x:.0f}' for t, x in lines)); print('worst', sorted((round(float(x), 1), t) for t, x in lines)[:6])
m1 = MG * music[:n].mean(1)
for a, b, bass, c in C:
    x = m1[int(a * SR):int(min(b, 25) * SR)]; X = np.abs(np.fft.rfft(x * np.hanning(len(x)))) ** 2; f = np.fft.rfftfreq(len(x), 1 / SR); k = (f > 55) & (f < 1400); pc = np.zeros(12); np.add.at(pc, np.round(12 * np.log2(f[k] / 440) + 69).astype(int) % 12, X[k]); print(f'{a:6.2f}', bass, c, '|', ' '.join('C Db D Eb E F Gb G Ab A Bb B'.split()[i] for i in np.argsort(-pc)[:5]))
