"""Builds shared/sudoku_bank.json: puzzles bucketed by human-technique rating.
Every puzzle is verified unique. Run: python scripts/build_sudoku_bank.py [per_level] [seconds]"""
import json, os, random, sys, time
from multiprocessing import Pool
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))
from app.games.sudoku.core import generate, rate, is_unique, level_to_difficulty, dump, DIFFICULTIES

TARGET_GIVENS = {'easy': 38, 'medium': 31}

def work(seed):
    rng = random.Random(seed)
    out = []
    for _ in range(40):
        p, s = generate(rng)
        lvl, steps = rate(p)
        d = level_to_difficulty(lvl, 0)
        if d in ('easy', 'medium') or lvl <= 3:
            # top up clues for the two easiest levels and re-rate
            want = 'easy' if rng.random() < 0.5 else 'medium'
            q = list(p)
            empties = [i for i in range(81) if not q[i]]
            rng.shuffle(empties)
            while 81 - q.count(0) < TARGET_GIVENS[want] and empties:
                i = empties.pop(); q[i] = s[i]
            lvl2, steps2 = rate(q)
            d2 = level_to_difficulty(lvl2, 0)
            if d2 == want:
                out.append((d2, dump(q), dump(s), lvl2, 81 - q.count(0)))
            continue
        out.append((d, dump(p), dump(s), lvl, 81 - p.count(0)))
    return out

if __name__ == '__main__':
    per = int(sys.argv[1]) if len(sys.argv) > 1 else 40
    budget = float(sys.argv[2]) if len(sys.argv) > 2 else 240
    bank = {d: [] for d in DIFFICULTIES}
    start = time.time(); seed = int(time.time())
    with Pool(os.cpu_count()) as pool:
        while time.time() - start < budget and any(len(v) < per for v in bank.values()):
            for batch in pool.imap_unordered(work, range(seed, seed + 64)):
                for d, p, s, lvl, giv in batch:
                    if len(bank[d]) < per and is_unique([int(c) for c in p]):
                        bank[d].append({'p': p, 's': s, 'level': lvl, 'givens': giv})
            seed += 64
            print({d: len(v) for d, v in bank.items()}, round(time.time() - start), flush=True)
    path = os.path.join(os.path.dirname(__file__), '..', 'shared', 'sudoku_bank.json')
    with open(path, 'w') as f:
        json.dump(bank, f, separators=(',', ':'))
    print('wrote', path)
