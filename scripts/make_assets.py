"""Generates the original app icons (PNG) and synthesised sound effects (MP3).
Run from repo root: python scripts/make_assets.py  (needs Pillow, numpy, ffmpeg)."""
import os, subprocess, wave
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(__file__), '..', 'frontend', 'public')
BG = (17, 24, 39); ACCENT = (124, 92, 255); GOLD = (250, 204, 21); TEAL = (45, 212, 191); CORAL = (251, 113, 133)

def icon(size, maskable=False):
    img = Image.new('RGBA', (size, size), BG + (255,))
    d = ImageDraw.Draw(img)
    pad = size * (0.2 if maskable else 0.12)
    s = size - 2 * pad
    if not maskable:
        img = Image.new('RGBA', (size, size), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=size * 0.22, fill=BG + (255,))
    # four tiles: card, die, sudoku grid, word bubble -> a 2x2 "game grid" mark
    g = s * 0.08; t = (s - g) / 2
    tiles = [(pad, pad, ACCENT), (pad + t + g, pad, GOLD), (pad, pad + t + g, TEAL), (pad + t + g, pad + t + g, CORAL)]
    for x, y, col in tiles:
        d.rounded_rectangle([x, y, x + t, y + t], radius=t * 0.22, fill=col)
    # die pips on gold tile
    x, y = pad + t + g, pad
    for px, py in [(0.3, 0.3), (0.5, 0.5), (0.7, 0.7)]:
        r = t * 0.08; d.ellipse([x + t * px - r, y + t * py - r, x + t * px + r, y + t * py + r], fill=BG)
    # spade-ish card mark on accent tile
    x, y = pad, pad
    d.rounded_rectangle([x + t * 0.28, y + t * 0.18, x + t * 0.72, y + t * 0.82], radius=t * 0.06, fill=(255, 255, 255))
    d.polygon([(x + t * 0.5, y + t * 0.32), (x + t * 0.62, y + t * 0.52), (x + t * 0.5, y + t * 0.66), (x + t * 0.38, y + t * 0.52)], fill=ACCENT)
    # grid on teal tile
    x, y = pad, pad + t + g
    for k in (1, 2):
        d.line([x + t * k / 3, y + t * 0.15, x + t * k / 3, y + t * 0.85], fill=BG, width=max(1, int(t * 0.05)))
        d.line([x + t * 0.15, y + t * k / 3, x + t * 0.85, y + t * k / 3], fill=BG, width=max(1, int(t * 0.05)))
    # speech bubble on coral tile
    x, y = pad + t + g, pad + t + g
    d.rounded_rectangle([x + t * 0.2, y + t * 0.22, x + t * 0.8, y + t * 0.66], radius=t * 0.12, fill=(255, 255, 255))
    d.polygon([(x + t * 0.32, y + t * 0.62), (x + t * 0.3, y + t * 0.82), (x + t * 0.5, y + t * 0.64)], fill=(255, 255, 255))
    return img

for sz in (192, 512):
    icon(sz).save(f'{ROOT}/icons/icon-{sz}.png', optimize=True)
icon(512, maskable=True).save(f'{ROOT}/icons/maskable-512.png', optimize=True)
icon(180, maskable=True).convert('RGB').save(f'{ROOT}/icons/apple-touch-icon.png', optimize=True)
icon(64).save(f'{ROOT}/favicon.png', optimize=True)

SR = 22050
def env(n, a=0.005, r=0.6):
    t = np.arange(n) / SR
    e = np.minimum(1, t / a) * np.exp(-t / max(r, 1e-3) * 3)
    return e

def tone(f, dur, kind='sine', vol=0.5, r=None, sweep=0):
    n = int(SR * dur); t = np.arange(n) / SR
    freq = f + sweep * t / dur
    ph = 2 * np.pi * np.cumsum(freq) / SR
    w = {'sine': np.sin(ph), 'tri': 2 / np.pi * np.arcsin(np.sin(ph)), 'sq': np.sign(np.sin(ph)) * 0.4}[kind]
    return w * env(n, r=r or dur) * vol

def noise(dur, vol=0.4, r=None, lp=0.3):
    n = int(SR * dur); x = np.random.default_rng(1).standard_normal(n)
    y = np.zeros(n); a = lp
    for i in range(1, n): y[i] = y[i - 1] + a * (x[i] - y[i - 1])
    return y / (np.abs(y).max() + 1e-9) * env(n, r=r or dur) * vol

def seq(*parts, gap=0.0):
    out = []
    for p in parts:
        out.append(p); out.append(np.zeros(int(SR * gap)))
    return np.concatenate(out)

def mix(*xs):
    n = max(len(x) for x in xs); out = np.zeros(n)
    for x in xs: out[:len(x)] += x
    return out

S = {
    'click': tone(900, 0.05, 'tri', 0.35),
    'join': seq(tone(660, 0.09), tone(880, 0.14), gap=0.01),
    'start': seq(tone(523, 0.1), tone(659, 0.1), tone(784, 0.2), gap=0.02),
    'turn': seq(tone(784, 0.08, 'tri'), tone(1046, 0.16, 'tri'), gap=0.03),
    'countdown': tone(1200, 0.07, 'sq', 0.25),
    'valid': seq(tone(700, 0.06), tone(1050, 0.1), gap=0.0),
    'invalid': tone(200, 0.22, 'sq', 0.35, sweep=-60),
    'victory': seq(tone(523, 0.12), tone(659, 0.12), tone(784, 0.12), tone(1046, 0.45), gap=0.02),
    'defeat': seq(tone(392, 0.18, 'tri'), tone(330, 0.18, 'tri'), tone(262, 0.4, 'tri'), gap=0.02),
    'reaction': tone(1320, 0.12, 'sine', 0.3, sweep=300),
    'shuffle': seq(*[noise(0.035, 0.35, lp=0.6) for _ in range(10)], gap=0.012),
    'deal': noise(0.06, 0.4, lp=0.5),
    'draw': mix(noise(0.08, 0.3, lp=0.4), tone(500, 0.05, 'tri', 0.1)),
    'discard': mix(noise(0.07, 0.45, lp=0.25), tone(180, 0.06, 'sine', 0.3)),
    'declare': seq(tone(659, 0.1), tone(880, 0.1), tone(1318, 0.35), gap=0.02),
    'place': tone(620, 0.06, 'tri', 0.4),
    'mistake': tone(160, 0.2, 'sq', 0.3),
    'hint': seq(tone(1046, 0.08), tone(1318, 0.15), gap=0.02),
    'complete': seq(tone(784, 0.1), tone(988, 0.1), tone(1175, 0.1), tone(1568, 0.4), gap=0.02),
    'dice': seq(*[noise(0.03, 0.5, lp=0.7) for _ in range(7)], gap=0.03),
    'step': tone(880, 0.04, 'tri', 0.25),
    'capture': mix(tone(300, 0.25, 'sq', 0.3, sweep=-200), noise(0.2, 0.3)),
    'home': seq(tone(880, 0.08), tone(1175, 0.08), tone(1568, 0.2), gap=0.01),
    'ladder': np.concatenate([tone(400 + 90 * i, 0.06, 'tri', 0.3) for i in range(8)]),
    'snake': tone(900, 0.6, 'sine', 0.35, sweep=-700),
    'card_flip': noise(0.09, 0.35, lp=0.15),
    'correct': seq(tone(880, 0.08), tone(1320, 0.16), gap=0.0),
    'skip': tone(440, 0.15, 'tri', 0.3, sweep=-150),
    'tick': tone(1500, 0.03, 'sq', 0.2),
    'round_end': seq(tone(660, 0.15), tone(550, 0.15), tone(440, 0.3), gap=0.03),
}
os.makedirs(f'{ROOT}/sounds', exist_ok=True)
for name, x in S.items():
    x = np.clip(x, -1, 1)
    wav = f'/tmp/{name}.wav'
    with wave.open(wav, 'w') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32000).astype(np.int16).tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '48k', f'{ROOT}/sounds/{name}.mp3'], check=True)
print('assets ok')
