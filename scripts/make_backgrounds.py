"""Generate the original background artwork (SVG) used by the game screens.

Run from the project root:  python scripts/make_backgrounds.py
Writes frontend/static/img/bg/*.svg. Everything is procedural, so the images
are small, sharp at any size and free to use.
"""
import math
import os
import random

OUT = os.path.join(os.path.dirname(__file__), '..', 'frontend', 'static', 'img', 'bg')
W, H = 1600, 1000


def svg(body, w=W, h=H, extra_defs=''):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" preserveAspectRatio="xMidYMid slice">'
            f'<defs>{extra_defs}</defs>{body}</svg>')


def save(name, data):
    with open(os.path.join(OUT, name), 'w', encoding='utf-8') as f:
        f.write(data)
    print(name, len(data) // 1024, 'KB')


def star_path(cx, cy, r1, r2, n=5, rot=-90):
    pts = []
    for i in range(n * 2):
        a = math.radians(rot + i * 180 / n)
        r = r1 if i % 2 == 0 else r2
        pts.append(f'{cx + math.cos(a) * r:.1f},{cy + math.sin(a) * r:.1f}')
    return 'M' + ' L'.join(pts) + 'Z'


# --------------------------------------------------------------------------- ludo
def ludo():
    """Blue tiles of mini Ludo boards and dice, tilted, like a game box lid."""
    tile = 220
    t = []
    # tile content: a rounded square (die) with pips + a mini cross board
    t.append(f'<rect x="14" y="14" width="86" height="86" rx="18" fill="#2f6be0" stroke="#1b4fb8" stroke-width="4"/>')
    for cx, cy in ((36, 36), (78, 78), (57, 57)):
        t.append(f'<circle cx="{cx}" cy="{cy}" r="8" fill="#1b4fb8"/>')
    t.append('<g transform="translate(120 120)" fill="none" stroke="#1b4fb8" stroke-width="4">'
             '<rect x="0" y="0" width="86" height="86" rx="10" fill="#2a63d6"/>'
             '<path d="M33 0V86M53 0V86M0 33H86M0 53H86"/>'
             '<path d="M43 43m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0" fill="#1b4fb8"/></g>')
    t.append(f'<path d="{star_path(170, 52, 16, 7)}" fill="none" stroke="#3f7cf0" stroke-width="3"/>')
    t.append('<path d="M40 150l18 18m0-18l-18 18" stroke="#3f7cf0" stroke-width="4" stroke-linecap="round"/>')
    pattern = (f'<pattern id="p" width="{tile}" height="{tile}" patternUnits="userSpaceOnUse" patternTransform="rotate(-22)">'
               f'{"".join(t)}</pattern>'
               '<radialGradient id="g" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#2d6ae3"/>'
               '<stop offset="1" stop-color="#123a9c"/></radialGradient>'
               '<radialGradient id="v" cx="50%" cy="50%" r="70%"><stop offset=".55" stop-color="#000" stop-opacity="0"/>'
               '<stop offset="1" stop-color="#000814" stop-opacity=".55"/></radialGradient>')
    body = (f'<rect width="{W}" height="{H}" fill="url(#g)"/>'
            f'<rect width="{W}" height="{H}" fill="url(#p)" opacity=".75"/>'
            f'<rect width="{W}" height="{H}" fill="url(#v)"/>')
    save('ludo.svg', svg(body, extra_defs=pattern))


# --------------------------------------------------------------------------- rummy
def rummy():
    """Deep red casino wallpaper with a damask-style suit ornament."""
    tile = 160
    orn = []
    # central diamond ornament made of curls and the four suits
    orn.append('<g fill="none" stroke="#c0283b" stroke-width="3" opacity=".9">'
               '<path d="M80 18C98 40 98 58 80 80C62 58 62 40 80 18Z"/>'
               '<path d="M80 142C98 120 98 102 80 80C62 102 62 120 80 142Z"/>'
               '<path d="M18 80C40 62 58 62 80 80C58 98 40 98 18 80Z"/>'
               '<path d="M142 80C120 62 102 62 80 80C102 98 120 98 142 80Z"/>'
               '<path d="M80 30C70 10 40 12 42 34M80 30C90 10 120 12 118 34"/>'
               '<path d="M80 130C70 150 40 148 42 126M80 130C90 150 120 148 118 126"/>'
               '<circle cx="80" cy="80" r="6"/></g>')
    suits = [('♠', 0, 0), ('♥', 160, 0), ('♦', 0, 160), ('♣', 160, 160)]
    for ch, x, y in suits:
        orn.append(f'<text x="{x}" y="{y + 9}" font-size="26" text-anchor="middle" fill="#b01f33" '
                   f'font-family="Georgia, serif">{ch}</text>')
    defs = (f'<pattern id="d" width="{tile}" height="{tile}" patternUnits="userSpaceOnUse">{"".join(orn)}</pattern>'
            '<radialGradient id="g" cx="50%" cy="38%" r="80%"><stop offset="0" stop-color="#9d1426"/>'
            '<stop offset=".6" stop-color="#6b0b18"/><stop offset="1" stop-color="#3a040c"/></radialGradient>'
            '<linearGradient id="l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".35"/>'
            '<stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient>')
    body = (f'<rect width="{W}" height="{H}" fill="url(#g)"/>'
            f'<rect width="{W}" height="{H}" fill="url(#d)" opacity=".55"/>'
            f'<rect width="{W}" height="{H}" fill="url(#l)"/>')
    save('rummy.svg', svg(body, extra_defs=defs))


def felt():
    """Seamless felt grain (used on top of the table colour)."""
    data = ('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">'
            '<filter id="n" x="0" y="0"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" stitchTiles="stitch"/>'
            '<feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .55 0"/></filter>'
            '<rect width="240" height="240" filter="url(#n)" opacity=".5"/></svg>')
    save('felt.svg', data)


# --------------------------------------------------------------------------- snakes
def snakes():
    rnd = random.Random(7)
    leaves = []
    for _ in range(70):
        x, y = rnd.uniform(-50, W + 50), rnd.uniform(-50, H + 50)
        s = rnd.uniform(.6, 1.8)
        r = rnd.uniform(0, 360)
        c = rnd.choice(['#1f7a3a', '#2a8f45', '#16692f', '#38a356'])
        leaves.append(f'<path transform="translate({x:.0f} {y:.0f}) rotate({r:.0f}) scale({s:.2f})" '
                      f'd="M0 0C30-28 80-28 110 0C80 28 30 28 0 0Z" fill="{c}" opacity=".55"/>'
                      f'<path transform="translate({x:.0f} {y:.0f}) rotate({r:.0f}) scale({s:.2f})" d="M4 0H104" '
                      f'stroke="#0f4f22" stroke-width="2" opacity=".5"/>')
    defs = ('<radialGradient id="g" cx="50%" cy="40%" r="80%"><stop offset="0" stop-color="#3fae5a"/>'
            '<stop offset="1" stop-color="#0d4a22"/></radialGradient>')
    body = f'<rect width="{W}" height="{H}" fill="url(#g)"/>{"".join(leaves)}'
    save('snakes.svg', svg(body, extra_defs=defs))


# --------------------------------------------------------------------------- chess
def chess():
    """Dark walnut with a faint diagonal checker and a soft spotlight."""
    rnd = random.Random(3)
    grain = []
    for i in range(140):
        y = rnd.uniform(0, H)
        amp = rnd.uniform(4, 18)
        c = rnd.choice(['#3b2414', '#4a2e1a', '#2b190d', '#55361f'])
        grain.append(f'<path d="M0 {y:.0f} C{W * .3:.0f} {y + amp:.0f} {W * .6:.0f} {y - amp:.0f} {W} {y + amp / 2:.0f}" '
                     f'stroke="{c}" stroke-width="{rnd.uniform(1, 5):.1f}" fill="none" opacity=".6"/>')
    defs = ('<pattern id="c" width="120" height="120" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
            '<rect width="60" height="60" fill="#fff" opacity=".035"/><rect x="60" y="60" width="60" height="60" fill="#fff" opacity=".035"/></pattern>'
            '<radialGradient id="s" cx="50%" cy="42%" r="70%"><stop offset="0" stop-color="#fff3d6" stop-opacity=".16"/>'
            '<stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>')
    body = (f'<rect width="{W}" height="{H}" fill="#3a2314"/>{"".join(grain)}'
            f'<rect width="{W}" height="{H}" fill="url(#c)"/><rect width="{W}" height="{H}" fill="url(#s)"/>')
    save('chess.svg', svg(body, extra_defs=defs))


# --------------------------------------------------------------------------- taboo
def taboo():
    rnd = random.Random(11)
    bits = []
    colors = ['#ffd23f', '#ff5d8f', '#3be8b0', '#58c4ff', '#ffffff', '#ff8a3d']
    for _ in range(120):
        x, y = rnd.uniform(0, W), rnd.uniform(0, H)
        c = rnd.choice(colors)
        k = rnd.random()
        r = rnd.uniform(0, 360)
        if k < .4:
            bits.append(f'<rect x="{x:.0f}" y="{y:.0f}" width="{rnd.uniform(8, 18):.0f}" height="{rnd.uniform(4, 8):.0f}" rx="2" '
                        f'fill="{c}" opacity=".35" transform="rotate({r:.0f} {x:.0f} {y:.0f})"/>')
        elif k < .7:
            bits.append(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{rnd.uniform(3, 7):.1f}" fill="{c}" opacity=".3"/>')
        elif k < .85:
            bits.append(f'<path d="{star_path(x, y, 10, 4)}" fill="{c}" opacity=".3"/>')
        else:   # speech bubble
            s = rnd.uniform(.8, 1.6)
            bits.append(f'<g transform="translate({x:.0f} {y:.0f}) rotate({r / 8 - 20:.0f}) scale({s:.2f})" opacity=".14">'
                        f'<path d="M0 0h60a12 12 0 0 1 12 12v24a12 12 0 0 1-12 12H24l-14 12v-12H0a12 12 0 0 1-12-12V12A12 12 0 0 1 0 0Z" fill="#fff"/>'
                        f'<path d="M14 24h44" stroke="#7b2cbf" stroke-width="5" stroke-linecap="round"/></g>')
    defs = ('<radialGradient id="g" cx="50%" cy="30%" r="85%"><stop offset="0" stop-color="#9d2ccf"/>'
            '<stop offset=".55" stop-color="#7b1fa2"/><stop offset="1" stop-color="#3c0d63"/></radialGradient>')
    body = f'<rect width="{W}" height="{H}" fill="url(#g)"/>{"".join(bits)}'
    save('taboo.svg', svg(body, extra_defs=defs))


# --------------------------------------------------------------------------- home / lobby hero
def hero():
    """A loose spread of game pieces for the home hero and lobby banners."""
    rnd = random.Random(5)
    items = []
    for _ in range(46):
        x, y = rnd.uniform(0, W), rnd.uniform(0, H)
        r = rnd.uniform(-40, 40)
        s = rnd.uniform(.6, 1.4)
        kind = rnd.choice(['die', 'card', 'pawn', 'star', 'grid', 'bubble'])
        c = rnd.choice(['#8b74ff', '#22d3ee', '#f59e0b', '#ef4444', '#10b981', '#ec4899'])
        g = f'<g transform="translate({x:.0f} {y:.0f}) rotate({r:.0f}) scale({s:.2f})" opacity=".18">'
        if kind == 'die':
            g += f'<rect x="-28" y="-28" width="56" height="56" rx="12" fill="{c}"/>' + ''.join(
                f'<circle cx="{a}" cy="{b}" r="5" fill="#fff"/>' for a, b in ((-12, -12), (12, 12), (0, 0)))
        elif kind == 'card':
            g += f'<rect x="-24" y="-34" width="48" height="68" rx="6" fill="#fff"/><text x="0" y="10" font-size="30" text-anchor="middle" fill="{c}">{rnd.choice("♠♥♦♣")}</text>'
        elif kind == 'pawn':
            g += f'<circle cx="0" cy="-18" r="12" fill="{c}"/><path d="M-16 24 Q0 -20 16 24Z" fill="{c}"/>'
        elif kind == 'star':
            g += f'<path d="{star_path(0, 0, 26, 11)}" fill="{c}"/>'
        elif kind == 'grid':
            g += f'<rect x="-30" y="-30" width="60" height="60" rx="6" fill="none" stroke="{c}" stroke-width="4"/><path d="M-10 -30V30M10 -30V30M-30 -10H30M-30 10H30" stroke="{c}" stroke-width="3"/>'
        else:
            g += f'<path d="M-30 -18h60a8 8 0 0 1 8 8v20a8 8 0 0 1-8 8H-8l-12 10v-10h-10a8 8 0 0 1-8-8v-20a8 8 0 0 1 8-8Z" fill="{c}"/>'
        items.append(g + '</g>')
    save('hero.svg', svg(''.join(items)))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    ludo(); rummy(); felt(); snakes(); chess(); taboo(); hero()
