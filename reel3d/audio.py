"""
Soundtrack for CLAUDE — MOTION REEL 3D.

Fully synthesized with numpy/scipy: no samples. 120 BPM in A minor, resolving
to C on the end card. Every effect sits on a visual event in src/scenes
(shockwaves, letter landings, ripples, the cube morph, the particle burst, the
signs in the tunnel), and the mix cuts to silence for the black frames before
the final impact.

    python3 audio.py [out.wav]
"""
import sys
import wave
import numpy as np
from scipy import signal

SR = 48000
DUR = 30.0
N = int(SR * DUR)
rng = np.random.default_rng(3030)

BUS = {k: np.zeros((2, N)) for k in ('drums', 'music', 'fx', 'rev')}


# ----------------------------------------------------------------- utilities
def mtof(m):
    return 440.0 * 2 ** ((np.asarray(m, float) - 69) / 12)


def tt(n):
    return np.arange(n) / SR


def add(bus, sig, t0, gain=1.0, pan=0.0, rev=0.0):
    """Mix a mono (or stereo) signal into a bus at time t0 with equal-power pan."""
    sig = np.asarray(sig, float)
    if sig.ndim == 1:
        a = (np.clip(pan, -1, 1) + 1) * np.pi / 4
        sig = np.vstack([sig * np.cos(a), sig * np.sin(a)]) * np.sqrt(2)
    i0 = int(round(t0 * SR))
    if i0 < 0:
        sig, i0 = sig[:, -i0:], 0
    n = min(sig.shape[1], N - i0)
    if n <= 0:
        return
    BUS[bus][:, i0:i0 + n] += sig[:, :n] * gain
    if rev:
        BUS['rev'][:, i0:i0 + n] += sig[:, :n] * gain * rev


def env(n, a=0.002, d=0.2, hold=0.0):
    t = tt(n)
    e = np.minimum(1, t / max(a, 1e-6))
    return e * np.where(t < a + hold, 1, np.exp(-(t - a - hold) / max(d, 1e-6)))


def fade(n, fi=0.003, fo=0.01):
    e = np.ones(n)
    k = min(int(fi * SR), n)
    e[:k] = np.linspace(0, 1, k)
    k = min(int(fo * SR), n)
    if k:
        e[-k:] *= np.linspace(1, 0, k)
    return e


def biquad(kind, fc, q):
    fc = float(np.clip(fc, 20, SR * 0.45))
    w0 = 2 * np.pi * fc / SR
    c, s = np.cos(w0), np.sin(w0)
    al = s / (2 * q)
    if kind == 'lp':
        b = [(1 - c) / 2, 1 - c, (1 - c) / 2]
    elif kind == 'hp':
        b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]
    else:  # band-pass, 0 dB peak
        b = [al, 0, -al]
    a = [1 + al, -2 * c, 1 - al]
    return np.array(b) / a[0], np.array(a) / a[0]


def filt(x, kind, fc, q=0.707, block=128):
    """Biquad with a cutoff that may vary over time (updated per block)."""
    fc = np.broadcast_to(np.asarray(fc, float), x.shape)
    y = np.empty_like(x)
    zi = np.zeros(2)
    for i in range(0, len(x), block):
        b, a = biquad(kind, fc[i], q)
        y[i:i + block], zi = signal.lfilter(b, a, x[i:i + block], zi=zi)
    return y


def saw(freq, n, phase=None):
    """PolyBLEP band-limited sawtooth; freq may be an array."""
    f = np.broadcast_to(np.asarray(freq, float), (n,))
    dt = f / SR
    ph = (np.cumsum(dt) + (rng.random() if phase is None else phase)) % 1.0
    y = 2 * ph - 1
    m = ph < dt
    x = ph[m] / dt[m]
    y[m] -= x + x - x * x - 1
    m = ph > 1 - dt
    x = (ph[m] - 1) / dt[m]
    y[m] -= x * x + x + x + 1
    return y


def sine(freq, n, phase=0.0):
    f = np.broadcast_to(np.asarray(freq, float), (n,))
    return np.sin(2 * np.pi * np.cumsum(f) / SR + phase)


def noise(n):
    return rng.standard_normal(n)


# ----------------------------------------------------------------- instruments
def kick(dur=0.5, f0=160, f1=46, drive=1.8):
    n = int(dur * SR)
    t = tt(n)
    f = f1 + (f0 - f1) * np.exp(-t * 30)
    body = sine(f, n) * np.exp(-t * 6.5)
    click = filt(noise(n), 'hp', 2500) * np.exp(-t * 380) * 0.5
    return np.tanh((body + click) * drive) * fade(n, 0.0005, 0.02)


def clap(dur=0.4):
    n = int(dur * SR)
    t = tt(n)
    nz = filt(noise(n), 'bp', 1600, 0.9)
    e = sum(np.where(t >= o, np.exp(-(t - o) * 260), 0) for o in (0, 0.009, 0.019)) * 0.6
    e += np.where(t >= 0.025, np.exp(-(t - 0.025) * 16), 0)
    body = sine(185, n) * np.exp(-t * 30) * 0.5
    return (nz * e * 0.35 + body) * fade(n, 0.0005)


def hat(dur=0.07, decay=55):
    n = int(dur * SR)
    t = tt(n)
    return filt(noise(n), 'hp', 7500) * np.exp(-t * decay) * fade(n, 0.0005)


def snare(dur=0.18, pitch=1.0):
    n = int(dur * SR)
    t = tt(n)
    nz = filt(noise(n), 'bp', 3000 * pitch, 0.6) * np.exp(-t * 22)
    tone = sine(200 * pitch, n) * np.exp(-t * 35)
    return (nz * 0.9 + tone * 0.6) * fade(n, 0.0005)


def chord_stab(notes, dur=0.32, bright=6500, dark=700):
    n = int(dur * SR)
    t = tt(n)
    x = sum(saw(mtof(m) * 2 ** (d / 1200), n) for m in notes for d in (-9, 9))
    fc = dark + (bright - dark) * np.exp(-t * 18)
    return filt(x, 'lp', fc, 1.1) * env(n, 0.002, 0.16) * fade(n) / len(notes)


def pluck(note, dur=0.35, bright=5000):
    n = int(dur * SR)
    t = tt(n)
    f = mtof(note)
    x = saw(f, n) * 0.6 + sine(f * 2, n) * 0.3
    return filt(x, 'lp', 300 + bright * np.exp(-t * 30), 1.4) * env(n, 0.001, 0.12) * fade(n)


def bell(note, dur=1.2):
    n = int(dur * SR)
    t = tt(n)
    f = mtof(note)
    x = sine(f, n) + 0.45 * sine(f * 2.76, n) * np.exp(-t * 6) + 0.25 * sine(f * 5.4, n) * np.exp(-t * 11)
    return x * env(n, 0.002, 0.45) * fade(n)


def pad(notes, dur, fc, attack=0.06, release=0.3):
    n = int(dur * SR)
    t = tt(n)
    x = sum(saw(mtof(m) * 2 ** (d / 1200), n) for m in notes for d in (-14, 0, 13))
    x = filt(x, 'lp', fc, 0.9) / (3 * len(notes))
    e = np.minimum(1, t / attack) * np.where(t > dur - release, np.maximum(0, (dur - t) / release), 1)
    return x * e


def epiano(notes, dur=0.9):
    n = int(dur * SR)
    t = tt(n)
    x = sum(sine(mtof(m), n) + 0.3 * sine(mtof(m) * 2, n) * np.exp(-t * 9) for m in notes)
    return x * env(n, 0.003, 0.5) * fade(n) / len(notes)


def riser(dur, f0=300, f1=9000, tone=True, curve=2.5):
    n = int(dur * SR)
    t = tt(n)
    p = t / dur
    fc = f0 * (f1 / f0) ** (p ** 1.4)
    x = filt(noise(n), 'bp', fc, 1.4) * 1.6
    if tone:
        x += 0.25 * saw(120 * 2 ** (p * 3.2), n)
        x = filt(x, 'lp', 400 + 9000 * p ** 2)
    return x * p ** curve


def whoosh(dur=0.35, f0=500, f1=4500):
    n = int(dur * SR)
    t = tt(n)
    p = t / dur
    fc = f0 * (f1 / f0) ** np.sin(np.pi * p)
    return filt(noise(n), 'bp', fc, 1.1) * np.sin(np.pi * p) ** 2


def impact(dur=1.6, f0=70, f1=32, body=1.0):
    n = int(dur * SR)
    t = tt(n)
    boom = sine(f1 + (f0 - f1) * np.exp(-t * 7), n) * np.exp(-t * 2.6) * body
    crunch = filt(noise(n), 'lp', 1800 + 6000 * np.exp(-t * 20)) * np.exp(-t * 9) * 0.5
    return np.tanh((boom + crunch) * 1.5) * fade(n, 0.0005, 0.05)


def crash(dur=2.4):
    n = int(dur * SR)
    t = tt(n)
    x = filt(noise(n), 'hp', 4500) + 0.4 * filt(noise(n), 'bp', 9000, 2)
    return x * np.exp(-t * 2.2) * fade(n, 0.0005, 0.05) * 0.5


def bloop(f0=260, f1=900, dur=0.14):
    n = int(dur * SR)
    t = tt(n)
    f = f0 + (f1 - f0) * (1 - np.exp(-t * 40))
    return sine(f, n) * env(n, 0.002, dur / 3.5) * fade(n)


def click(freq=3200, dur=0.02):
    n = int(dur * SR)
    t = tt(n)
    return (sine(freq, n) * 0.7 + filt(noise(n), 'hp', 5000) * 0.3) * np.exp(-t * 300) * fade(n, 0.0002)


def blip(note, dur=0.05):
    n = int(dur * SR)
    t = tt(n)
    return (sine(mtof(note), n) + 0.2 * saw(mtof(note), n)) * np.exp(-t * 60) * fade(n, 0.0005)


def reverse(x):
    return x[::-1].copy()


# ----------------------------------------------------------------- the score
BEAT = 0.5
CHORDS = {
    'Am9': ([57, 60, 64, 67, 71], 33), 'Fmaj9': ([53, 57, 60, 64, 67], 29),
    'Cmaj9': ([55, 59, 60, 62, 64], 36), 'G6': ([55, 59, 62, 64, 67], 31),
    'Em7': ([52, 55, 59, 62, 67], 28), 'Dm9': ([50, 53, 57, 60, 64], 38),
    'Gsus': ([55, 60, 62, 67, 72], 31),
    'Cadd9': ([48, 55, 60, 62, 64, 67, 72, 76], 24),
}
PROG = [(0, 'Am9'), (6, 'Fmaj9'), (8, 'Cmaj9'), (10, 'G6'), (12, 'Am9'), (14, 'Fmaj9'),
        (16, 'Fmaj9'), (17, 'Em7'), (18, 'Dm9'), (19, 'Gsus'),
        (20, 'Am9'), (21, 'Fmaj9'), (22, 'G6'), (23, 'Gsus'), (24, 'Cadd9')]
PENT = [57, 60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96]


def chord_at(t):
    name = PROG[0][1]
    for t0, c in PROG:
        if t >= t0 - 1e-9:
            name = c
    return CHORDS[name]


KICKS = []


def kick_at(t0, g=0.95):
    add('drums', kick(), t0, g)
    KICKS.append(t0)


def decode(t0, count, gain=0.05, step=0.03, base=84):
    for i in range(count):
        add('fx', blip(base + (0, 2, 4, 7, 9, 12)[i % 6], 0.035), t0 + i * step, gain, -0.6 + 1.2 * i / max(1, count - 1), rev=0.3)


# --- 01 IGNIÇÃO (0 – 4): a dark room, the spark ignites, two shockwaves, the dive
n = int(4.0 * SR)
x = pad(CHORDS['Am9'][0], 4.0, np.geomspace(260, 2200, n), attack=1.6, release=0.05)
add('music', x, 0.0, 0.42, rev=0.5)
add('music', sine(mtof(33), n) * np.minimum(1, tt(n) / 2.5) * 0.9, 0.0, 0.3)
add('fx', impact(1.0, 95, 42, 0.55), 0.1, 0.45, rev=0.3)
add('fx', bloop(1200, 300, 0.2), 0.1, 0.18, 0.0, rev=0.5)
for t0, m, p in ((0.5, 81, -0.4), (0.625, 84, 0.0), (0.75, 88, 0.4)):       # ring births
    add('fx', bell(m, 0.9), t0, 0.07, p, rev=0.6)
for t0 in (1.0, 2.0):                                                          # shockwaves
    add('fx', impact(1.5, 80, 34, 0.9), t0, 0.62, rev=0.35)
    add('fx', crash(1.6), t0, 0.22)
for k in range(12):                                                            # rays, clockwise
    th = np.pi / 2 - k * 2 * np.pi / 12
    add('music', pluck(PENT[k + 2], 0.4, 4000), 1.0 + k * 0.035, 0.11, 0.8 * np.cos(th), rev=0.45)
add('fx', whoosh(1.0, 300, 3000), 2.0, 0.28, 0.0, rev=0.3)                     # tumble
for t0, m in ((2.3, 88), (2.42, 84), (2.55, 81)):                              # rings collapse
    add('fx', reverse(bell(m, 0.5)), t0, 0.06, 0.0, rev=0.4)
decode(2.55, 14, 0.035)                                                         # caption
add('fx', riser(1.0, 250, 12000), 3.0, 0.6, 0.0)
add('fx', reverse(crash(0.7)), 3.3, 0.55)
for k in range(16):                                                            # roll into the drop
    t0 = 3.5 + k * 0.03125
    add('drums', snare(0.12, 1.1 + k * 0.03), t0, 0.08 + k * 0.018, 0.1 * (-1) ** k)

# --- groove (4 – 16): four on the floor, claps on 2 and 4, hats, bass
for k in range(24):
    kick_at(4.0 + k * BEAT, 0.95)
for k in range(12):
    add('drums', clap(), 4.5 + k * 1.0, 0.5, 0.05, rev=0.35)
for k in range(48):
    t0 = 4.0 + k * 0.25
    if k % 2:
        add('drums', hat(0.09, 34), t0, 0.2, 0.25)
    elif t0 >= 6.0:
        add('drums', hat(), t0 + 0.125, 0.07, -0.3)
for k in range(32):                                                            # bass 8ths, 4 – 12
    t0 = 4.0 + k * 0.25
    notes, root = chord_at(t0 + 1e-3)
    m = root + 12 + (12 if k % 4 == 3 else 0)
    n = int(0.23 * SR)
    t = tt(n)
    x = saw(mtof(m), n) * 0.7 + sine(mtof(m), n) * 0.9
    add('music', filt(x, 'lp', 240 + 1600 * np.exp(-t * 22), 1.3) * env(n, 0.003, 0.2) * fade(n), t0, 0.42)

# --- 02 TIPOGRAFIA (4 – 8)
add('fx', impact(1.8, 75, 30, 1.2), 4.0, 0.85, rev=0.3)
add('fx', crash(2.2), 4.0, 0.35)
add('music', chord_stab(CHORDS['Am9'][0], 0.4, 7000, 800), 4.0, 0.6, rev=0.35)
for i in range(6):                                                             # letters land
    p = -0.6 + i * 0.24
    add('fx', kick(0.22, 300 + i * 25, 110 + i * 10, 1.4), 4.5 + i * 0.125, 0.3, p, rev=0.2)
    add('fx', click(2600 + i * 200, 0.015), 4.5 + i * 0.125, 0.1, p)
    add('music', pluck(PENT[5 + i], 0.3, 3500), 4.5 + i * 0.125, 0.08, p, rev=0.3)
for i in range(6):                                                             # flip wave
    p = -0.6 + i * 0.24
    add('fx', whoosh(0.3, 800, 5200), 5.47 + i * 0.07, 0.22, p)
    add('fx', click(3200, 0.012), 5.5 + i * 0.07 + 0.62, 0.08, p)
n = int(0.45 * SR)                                                             # fan out
add('fx', sine(300 * 2 ** (tt(n) / 0.45 * 1.5), n) * fade(n, 0.01, 0.05), 6.45, 0.05, 0.0, rev=0.3)
add('fx', impact(0.7, 100, 50, 0.6), 7.0, 0.4)                                 # snap back
add('music', chord_stab(CHORDS['Fmaj9'][0], 0.3), 7.0, 0.45, rev=0.3)
for t0 in (4.56, 5.02, 5.08, 6.98):                                            # callouts
    add('fx', click(3600), t0, 0.1, 0.5, rev=0.2)
    decode(t0 + 0.1, 6, 0.025, 0.02, 88)
add('fx', whoosh(0.4, 500, 7500), 7.62, 0.55, -0.3, rev=0.2)                   # whip pan
add('fx', reverse(crash(0.5)), 7.55, 0.45)

# --- 03 SISTEMAS (8 – 12): each ripple is a cascade
add('fx', impact(1.3, 80, 36, 0.9), 8.0, 0.6, rev=0.25)
add('fx', crash(1.8), 8.0, 0.25)
for w, t0 in enumerate((8.0, 8.5, 9.0, 9.5, 10.0, 10.5)):
    seq = PENT[3:12] if w % 2 == 0 else PENT[3:12][::-1]
    for i, m in enumerate(seq):
        add('music', pluck(m + (12 if w >= 4 else 0), 0.3), t0 + i * 0.028, 0.12, -0.7 + i * 0.17, rev=0.4)
    add('fx', bloop(200, 520, 0.16), t0, 0.2, 0.0, rev=0.3)
for k in range(32):                                                            # arpeggio bed
    notes, _ = chord_at(8.0 + k * 0.125 + 1e-3)
    add('music', pluck(notes[(0, 2, 4, 1, 3, 2)[k % 6]] + 12, 0.2, 2500), 8.0 + k * 0.125, 0.06, 0.3 * (-1) ** k, rev=0.3)
for k in range(20):                                                            # instance counter
    add('fx', blip(76 + k, 0.025), 8.15 + k * 0.035, 0.03, 0.6, rev=0.2)
add('fx', impact(0.8, 90, 45, 0.6), 10.0, 0.4)
add('fx', riser(1.0, 250, 13000), 11.0, 0.55, 0.0)
add('fx', reverse(crash(0.6)), 11.4, 0.5)

# --- 04 SHADERS (12 – 16): wobble bass under the chrome
add('fx', impact(1.5, 70, 30, 1.0), 12.0, 0.7, rev=0.3)
add('fx', crash(2.0), 12.0, 0.3)
add('fx', bloop(80, 340, 0.45), 12.0, 0.55, 0.0, rev=0.5)                      # blob born
n = int(3.6 * SR)
t = tt(n)
rate = np.where(t < 2.0, 4.0, np.where(t < 3.0, 8.0, 6.0))
lfo = (0.5 + 0.5 * np.sin(2 * np.pi * np.cumsum(rate) / SR - np.pi / 2)) ** 2
root = np.where(t < 2.0, mtof(33), mtof(29))
x = saw(root, n) * 0.8 + saw(root * 2.003, n) * 0.35 + sine(root, n)
add('music', filt(x, 'lp', 120 + 1900 * lfo, 3.2) * fade(n, 0.005, 0.05), 12.0, 0.42)
add('music', pad(CHORDS['Am9'][0], 2.0, 1300, attack=0.3), 12.0, 0.28, rev=0.5)
add('music', pad(CHORDS['Fmaj9'][0], 1.6, 1300, attack=0.2), 14.0, 0.28, rev=0.5)
add('fx', kick(0.4, 140, 45, 2.0), 14.0, 0.45)                                  # becomes a cube
add('fx', bell(57, 1.2), 14.0, 0.12, 0.0, rev=0.5)
add('fx', click(1500, 0.02), 14.0, 0.25)
for t0, p in ((14.5, -0.4), (15.0, 0.4)):                                      # quarter turns
    add('fx', click(1900, 0.02), t0, 0.3, p)
    add('fx', filt(noise(int(0.05 * SR)), 'bp', 900, 1.2) * np.exp(-tt(int(0.05 * SR)) * 80), t0, 0.25, p)
    add('fx', whoosh(0.25, 600, 4000), t0 - 0.05, 0.25, -p)
n = int(0.65 * SR)
add('fx', sine(280 * 2 ** (tt(n) / 0.65 * 1.6), n) * fade(n, 0.02, 0.08), 14.55, 0.05, 0.0, rev=0.4)   # twist
add('fx', reverse(impact(0.5, 90, 40, 0.8)), 15.5, 0.6)                        # implosion
add('fx', reverse(crash(0.5)), 15.5, 0.6)
add('fx', riser(0.45, 400, 14000), 15.55, 0.5)

# --- 05 PARTÍCULAS (16 – 20): breakdown, stars, a knot, a word
add('drums', kick(0.8, 170, 38, 2.2), 16.0, 0.95)
KICKS.append(16.0)
add('fx', impact(2.2, 65, 28, 1.3), 16.0, 0.9, rev=0.4)
add('fx', crash(2.4), 16.0, 0.4, rev=0.2)
n = int(1.2 * SR)
add('fx', filt(noise(n), 'lp', 600 + 9000 * np.exp(-tt(n) * 5)) * np.exp(-tt(n) * 3.5), 16.0, 0.35, 0.0, rev=0.4)
for t0, c in ((16.0, 'Fmaj9'), (17.0, 'Em7'), (18.0, 'Dm9'), (19.0, 'Gsus')):
    add('music', pad(CHORDS[c][0], 1.05, 1800, attack=0.15, release=0.3), t0, 0.5, rev=0.55)
    add('music', sine(mtof(CHORDS[c][1] + 12), int(1.0 * SR)) * env(int(1.0 * SR), 0.01, 0.6), t0, 0.35)
for k in range(30):                                                            # galaxy glitter
    t0 = 16.45 + k * 0.05 + rng.random() * 0.03
    add('music', bell(PENT[int(rng.integers(8, 17))] + 12, 0.5), t0, 0.035, rng.uniform(-0.9, 0.9), rev=0.7)
for k in range(8):                                                             # count-up
    add('fx', blip(80 + k * 2, 0.025), 16.05 + k * 0.08, 0.03, 0.6)
for k in range(16):                                                            # knot arp
    notes, _ = chord_at(17.75 + k * 0.0625 + 1e-3)
    add('music', pluck(notes[k % 5] + 12 + (12 if k >= 8 else 0), 0.25, 3500), 17.75 + k * 0.0625, 0.08, 0.6 * np.sin(k * 0.8), rev=0.4)
for k in range(36):                                                            # the word assembles
    add('fx', blip(int(rng.choice([86, 88, 91, 93, 96, 98])), 0.03), 18.45 + rng.random() * 0.6, 0.03, rng.uniform(-0.8, 0.8), rev=0.5)
add('music', chord_stab(CHORDS['Dm9'][0], 0.6, 5000, 1200), 19.0, 0.35, rev=0.5)
for t0 in (18.0, 19.0):
    kick_at(t0, 0.8)
for k in range(16):
    t0 = 19.0 + k * 0.0625
    add('drums', snare(0.12, 1.0 + k * 0.03), t0, 0.06 + k * 0.012, 0.1 * (-1) ** k)
add('fx', riser(1.0, 300, 12000), 19.0, 0.5)
add('fx', whoosh(0.4, 400, 8000), 19.62, 0.5, 0.0, rev=0.2)                    # stream

# --- 06 CÂMERA (20 – 23.84): the flight accelerates, three signs, then silence
for k in range(8):
    kick_at(20.0 + k * BEAT, 1.0)
for t0 in (20.5, 21.5, 22.5):
    add('drums', clap(), t0, 0.5, 0.05, rev=0.3)
for k in range(30):                                                            # 16ths: ring pulses
    add('drums', hat(0.05, 70), 20.0 + k * 0.125, 0.09 + 0.06 * (k % 2), 0.35 * (-1) ** k)
for k in range(15):
    t0 = 20.0 + k * 0.25
    notes, root = chord_at(t0 + 1e-3)
    m = root + 12 + (12 if k % 2 else 0)
    n = int(0.23 * SR)
    tb = tt(n)
    x = saw(mtof(m), n) * 0.7 + sine(mtof(m), n) * 0.9
    add('music', filt(x, 'lp', 300 + 2200 * np.exp(-tb * 18), 1.3) * env(n, 0.003, 0.2) * fade(n), t0, 0.42)
add('fx', impact(1.0, 85, 40, 0.8), 20.0, 0.45)
for t0, c, p in ((21.0, 'Fmaj9', -0.3), (22.0, 'G6', 0.3), (23.0, 'Gsus', 0.0)):   # signs
    add('fx', impact(1.0, 80, 36, 0.9), t0, 0.6, rev=0.3)
    add('music', chord_stab(CHORDS[c][0], 0.4, 8000, 900), t0, 0.55, rev=0.3)
    add('fx', crash(0.84), t0, 0.25)
    add('fx', whoosh(0.32, 500, 7000), t0 + 0.36, 0.5, p, rev=0.15)           # fly-through
n = int(3.84 * SR)                                                             # engine
sp = 6 + 8 * tt(n) + 4.8 * tt(n) ** 2
x = saw(38 + sp * 1.6, n) * 0.6 + saw(76 + sp * 3.2, n) * 0.25
add('fx', filt(x, 'lp', 300 + sp * 40, 1.6) * np.minimum(1, tt(n) / 0.3), 20.0, 0.07)
add('fx', riser(1.84, 200, 15000, curve=3.0), 22.0, 0.6)
for k in range(27):                                                            # roll
    t0 = 23.0 + k * 0.03125
    add('drums', snare(0.1, 1.1 + k * 0.035), t0, 0.1 + k * 0.016, 0.15 * (-1) ** k)

# --- 07 OLÁ (24 – 30): the resolve
add('drums', kick(0.9, 180, 36, 2.4), 24.0, 1.0)
KICKS.append(24.0)
add('fx', impact(2.6, 62, 26, 1.5), 24.0, 1.0, rev=0.45)
add('fx', crash(3.2), 24.0, 0.45, 0.0, rev=0.25)
n = int(6.0 * SR)
add('music', pad(CHORDS['Cadd9'][0], 6.0, np.geomspace(3200, 900, n), attack=0.01, release=4.5), 24.0, 1.0, rev=0.6)
add('music', sine(mtof(36), n) * env(n, 0.005, 1.6), 24.0, 0.55)
for k in range(12):                                                            # rays lock in
    th = np.pi / 2 - k * 2 * np.pi / 12
    add('fx', blip([72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98][k], 0.05), 24.06 + k * 0.035, 0.06, 0.8 * np.cos(th), rev=0.5)
for i in range(6):                                                             # letters stand up
    p = -0.5 + i * 0.2
    add('fx', kick(0.18, 320, 140, 1.2), 24.6 + i * 0.06, 0.16, p, rev=0.25)
    add('fx', click(3000 + i * 150, 0.012), 24.6 + i * 0.06, 0.05, p)
decode(25.05, 14, 0.035)                                                        # MOTION DESIGN 3D
n = int(1.1 * SR)                                                              # light sweep
t = tt(n)
shing = sum(sine(f, n) * np.exp(-t * d) for f, d in ((3170, 3), (4730, 4), (6290, 5))) / 3
add('fx', shing * np.sin(np.pi * np.minimum(1, t / 1.1)) + filt(noise(n), 'bp', 2000 * 2 ** (t / 1.1 * 2.5), 2) * np.sin(np.pi * t / 1.1) * 0.25, 25.2, 0.12, 0.0, rev=0.5)
for i, m in enumerate((72, 76, 79, 84, 86, 88)):                               # tagline
    add('music', bell(m, 1.4), 25.6 + i * 0.075, 0.07, -0.5 + i * 0.2, rev=0.7)
for k in range(10):                                                            # footer
    add('fx', click(4200, 0.008), 26.32 + k * 0.04, 0.02, -0.5 + k * 0.1)
add('music', pad(CHORDS['Cadd9'][0][2:], 3.8, 1400, attack=1.2, release=2.5), 26.2, 0.25, rev=0.7)

# ----------------------------------------------------------------- mix
t = tt(N)
duck = np.ones(N)
for k0 in KICKS:
    i0 = int(k0 * SR)
    seg = t[i0:] - k0
    duck[i0:] = np.minimum(duck[i0:], 1 - 0.7 * np.exp(-seg / 0.11))
duck = signal.lfilter([0.02], [1, -0.98], duck)

ir_n = int(2.6 * SR)
irt = tt(ir_n)
ir = np.vstack([filt(noise(ir_n), 'lp', 5200) * np.exp(-irt * 2.7) for _ in range(2)])
ir[:, :int(0.018 * SR)] = 0
ir /= np.sqrt((ir ** 2).sum(axis=1, keepdims=True))
rev = np.vstack([signal.fftconvolve(BUS['rev'][c], ir[c])[:N] for c in range(2)]) * 0.55

mix = BUS['drums'] + BUS['music'] * duck + BUS['fx'] + rev
mix = np.vstack([filt(mix[c], 'hp', 28) for c in range(2)])
# the hard cut: white flash at 23.84, then nothing until the impact at 24.0
gate = np.ones(N)
a, b = int(23.84 * SR), int(24.0 * SR)
gate[a:b] = 0
k = int(0.004 * SR)
gate[a - k:a] = np.linspace(1, 0, k)
mix *= gate
mix /= np.max(np.abs(mix)) + 1e-9
mix = np.tanh(mix * 1.6) / np.tanh(1.6)
mix *= 10 ** (-1.0 / 20) / np.max(np.abs(mix))
f0 = int(29.3 * SR)
mix[:, f0:] *= np.linspace(1, 0, N - f0) ** 1.5

out = sys.argv[1] if len(sys.argv) > 1 else 'audio/soundtrack.wav'
pcm = (np.clip(mix.T, -1, 1) * 32767).astype('<i2')
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print(f'wrote {out}  peak -1 dBFS  rms {20 * np.log10(np.sqrt((mix ** 2).mean())):.1f} dBFS')
