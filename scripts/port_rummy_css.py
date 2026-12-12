"""Port Rummy Royale's stylesheet into a namespaced rummy.css (classes get an rr- prefix)."""
import re, sys
src = open(sys.argv[1]).read() + '\n' + open(sys.argv[2]).read()
src = re.sub(r'/\*.*?\*/', '', src, flags=re.S)

DROP = set('''lobby-screen room-screen lobby-bg float-suit lobby-wrap lobby-hero crest brand brand-sub hero-fan rule-pills lobby-card
text-input bot-count-picker count-btn style-picker style-btn lobby-seats ls primary-btn btn-shine lobby-hint mode-tabs mode-tab
multi-intro or-sep join-row code-input room-wrap room-card room-top room-code room-share room-seats rseat rs-empty rs-bot
room-settings rs-row seg stepper-ctl conn-banner joker-picker joker-btn jb-ico rotate-hint rh-box rh-phone toast-container
toast t-ico screen in-game field-label confetti-layer confetti-piece'''.split())

def parse(s, i=0):
    """Return list of (prelude, body|children) and end index."""
    out = []
    buf = ''
    while i < len(s):
        ch = s[i]
        if ch == '{':
            pre = buf.strip(); buf = ''
            if pre.startswith('@'):
                kids, i = parse(s, i + 1)
                out.append((pre, kids))
            else:
                j = s.index('}', i)
                out.append((pre, s[i + 1:j].strip()))
                i = j
        elif ch == '}':
            return out, i
        else:
            buf += ch
        i += 1
    return out, i

def fix_sel(sel):
    sel = sel.strip()
    if not sel:
        return None
    names = set(re.findall(r'[.#]([a-zA-Z][\w-]*)', sel))
    if names & DROP or sel in ('*', 'button', 'html, body', 'html', 'b', 'strong', '[hidden]') or sel.startswith(('html', 'b,', 'button', '[hidden]', '*')):
        return None
    if re.match(r'^body\b', sel) and not sel.startswith('body.spectating'):
        return None
    if sel.startswith(('from', 'to')) or re.match(r'^[\d.]+%', sel):
        return sel  # keyframe step
    sel = sel.replace('body.spectating', '.rr.rr-spectating')
    sel = sel.replace('#game-screen', '.rr')
    sel = sel.replace(':root', '.rr')
    sel = sel.replace('#status-text', '.rr-status-text')
    sel = re.sub(r'\.([a-zA-Z][\w-]*)', lambda m: '.' + m.group(1) if m.group(1) == 'rr' else '.rr-' + m.group(1), sel)
    return sel

def emit(items, depth=0):
    out = []
    for pre, body in items:
        if isinstance(body, list):
            if pre.startswith('@keyframes'):
                name = pre.split()[1]
                inner = ' '.join(f'{p} {{ {b} }}' for p, b in body)
                out.append(f'@keyframes rr-{name} {{ {inner} }}')
                continue
            kids = emit(body, depth + 1)
            if kids:
                out.append(pre + ' {\n' + '\n'.join('  ' + k for k in kids) + '\n}')
            continue
        sels = [fix_sel(x) for x in pre.split(',')]
        sels = [x for x in sels if x]
        if not sels:
            continue
        # animation names -> rr- prefixed
        body = re.sub(r'(animation(?:-name)?\s*:\s*)([a-zA-Z][\w-]*)', lambda m: m.group(1) + ('rr-' + m.group(2) if m.group(2) not in ('none',) else m.group(2)), body)
        out.append(', '.join(sels) + ' { ' + body + ' }')
    return out

items, _ = parse(src)
print('/* Rummy table: ported from the Rummy Royale stylesheet (classes namespaced with rr-). */')
print('\n'.join(emit(items)))
