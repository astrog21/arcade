#!/usr/bin/env python3
"""Write a MAME SOURCEFILTER that compiles only drivers that can matter here:
source files with at least one machine in an arcade genre we keep (per
catver.ini). Cuts the MAME build roughly in half, and the resulting
-listxml still has every machine build-gamedb.py could pick.

    mame-arcade-filter.py MAME_SRC_DIR > arcade.flt
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib.util
spec = importlib.util.spec_from_file_location('gdb', os.path.join(os.path.dirname(__file__), 'build-gamedb.py'))
gdb = importlib.util.module_from_spec(spec); spec.loader.exec_module(gdb)

src = sys.argv[1]
cat = gdb.read_ini_sections(os.path.join(gdb.DATA, 'catver.ini')).get('Category', {})

keep = set()
cur = None
with open(os.path.join(src, 'src', 'mame', 'mame.lst'), encoding='utf-8', errors='replace') as f:
    for line in f:
        line = line.strip()
        if line.startswith('@source:'):
            cur = line[len('@source:'):]
            continue
        if not line or line.startswith('/') or line.startswith('*') or cur is None:
            continue
        g = cat.get(line, '')
        top = g.replace(' * Mature *', '').split(' / ')[0]
        if top in gdb.ALLOWED_GENRES and not any(p in g for p in gdb.BLOCKED_GENRE_PARTS):
            keep.add(cur)
for s in sorted(keep):
    print(s)
print(f'{len(keep)} source files kept', file=sys.stderr)
