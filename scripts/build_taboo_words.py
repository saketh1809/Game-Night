"""Compile scripts/taboo_source.txt (original word list) into shared/taboo_words.json."""
import json, os, re
here = os.path.dirname(__file__)
cats, cur, seen = [], None, set()
for line in open(os.path.join(here, 'taboo_source.txt'), encoding='utf-8'):
    line = line.strip()
    if not line or line.startswith('#'):
        continue
    m = re.match(r'\[(\w+)\|(.+)\]', line)
    if m:
        cur = {'id': m[1], 'name': m[2], 'words': []}
        cats.append(cur)
        continue
    w, t = line.split('|')
    w = w.strip()
    taboo = [x.strip() for x in t.split(',')]
    assert len(taboo) == 5, (w, taboo)
    assert w.lower() not in seen, f'duplicate word {w}'
    seen.add(w.lower())
    cur['words'].append({'word': w, 'taboo': taboo})
with open(os.path.join(here, '..', 'shared', 'taboo_words.json'), 'w', encoding='utf-8') as f:
    json.dump({'version': 1, 'categories': cats}, f, ensure_ascii=False, separators=(',', ':'))
print(len(seen), 'words in', len(cats), 'categories')
