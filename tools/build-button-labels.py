#!/usr/bin/env python3
"""Make data/button-labels.json: what each game's buttons do ("Fire", "Jump"…).

    build-button-labels.py MAMEMapper/gamedata.json MAMEMapper/datasources/controls.json

Sources, both from MAMEMapper (github.com/TVsIan/MAMEMapper, GPL-3.0):
  gamedata.json   button names MAME's own drivers give their inputs
  controls.json   the community controls.dat (yo1dog's JSON of SirPoonga's XML)
MAME names the buttons of roughly a quarter of the games this cabinet plays;
the rest show as "Button 1", "Button 2"… on the controls screen.
Output: {"romname": ["Fire", "Loop"], …}, index 0 = button 1, null = unnamed.
"""
import json
import sys


def to_list(named):
    out = [None] * 6
    for k, v in named.items():
        n = int(k[len('P1_BUTTON'):])
        if 1 <= n <= 6 and v and v.strip():
            out[n - 1] = v.strip()
    while out and out[-1] is None:
        out.pop()
    return out


def main(gamedata, controls):
    labels = {}
    for g in json.load(open(controls))['games']:
        rom = g['romname']
        named = {l['name']: l['value'] for p in g.get('players', [])[:1] for l in p.get('labels', []) if l['name'].startswith('P1_BUTTON')}
        if to_list(named):
            labels[rom] = to_list(named)
    gd = json.load(open(gamedata))
    flat = {}
    for k, v in gd.items():
        flat[k] = v
        flat.update((ck, cv) for ck, cv in (v.get('clones') or {}).items())
    for rom, g in flat.items():  # MAME's own names win over controls.dat
        named = {c: x.get('name') for c, x in (g.get('controls') or {}).items() if c.startswith('P1_BUTTON') and x.get('name')}
        if to_list(named):
            labels[rom] = to_list(named)
    json.dump(dict(sorted(labels.items())), sys.stdout, separators=(',', ':'))


if __name__ == '__main__':
    main(*sys.argv[1:3])
