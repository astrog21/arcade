#!/usr/bin/env python3
"""Make data/button-labels.json: what each game's buttons do ("Fire", "Jump"…).

    build-button-labels.py MAMEMapper/gamedata.json MAMEMapper/datasources/controls.json [history.dat]

Writes data/button-labels.json, data/button-labels-history.json (if
history.dat is given), data/button-ports.json (input port tag/mask of
each button, for games whose buttons get re-ordered; see buttonrules.py)
and data/twin-sticks.json (what each stick of a twin-stick game does:
{"robotron": ["Move", "Fire"], "bzone": ["Left Tread", "Right Tread"]}).

Sources, both from MAMEMapper (github.com/TVsIan/MAMEMapper, GPL-3.0):
  gamedata.json   button names MAME's own drivers give their inputs
  controls.json   the community controls.dat (yo1dog's JSON of SirPoonga's XML)
MAME names the buttons of roughly a quarter of the games this cabinet plays;
the rest show as "Button 1", "Button 2"… on the controls screen.
Output: {"romname": ["Fire", "Loop"], …}, index 0 = button 1, null = unnamed.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import buttonrules  # noqa: E402
import historydat  # noqa: E402

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')


def to_list(named):
    out = [None] * 6
    for k, v in named.items():
        n = int(k[len('P1_BUTTON'):])
        if 1 <= n <= 6 and v and v.strip() and not re.fullmatch(r'[?!. -]+', v.strip()):
            out[n - 1] = v.strip()
    while out and out[-1] is None:
        out.pop()
    return out


def main(gamedata, controls, history=None):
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
        flat.update((ck, dict(cv, _parent=k)) for ck, cv in (v.get('clones') or {}).items())
    for rom, g in flat.items():  # MAME's own names win over controls.dat
        named = {c: x.get('name') for c, x in (g.get('controls') or {}).items() if c.startswith('P1_BUTTON') and x.get('name')}
        if to_list(named):
            labels[rom] = to_list(named)
    def save(name, obj):
        with open(os.path.join(DATA, name), 'w') as f:
            json.dump(dict(sorted(obj.items())), f, separators=(',', ':'))
    save('button-labels.json', labels)
    hist = historydat.parse_history(history) if history else {}
    if history:
        save('button-labels-history.json', hist)

    # Ports for every game whose buttons may get re-ordered.
    ports = {}
    for rom, g in flat.items():
        L = labels.get(rom) or hist.get(rom)
        if not L or not buttonrules.order(L):
            continue
        ctl = g.get('controls') or (flat.get(g.get('_parent'), {}) or {}).get('controls') or {}
        p = {k: [v['tag'], int(v['mask'])] for k, v in ctl.items()
             if k[:2] in ('P1', 'P2') and '_BUTTON' in k and v.get('tag') and v.get('mask')}
        if p:
            ports[rom] = p
    save('button-ports.json', ports)

    # Twin-stick games: MAME names each direction ("Move Up", "Fire Left",
    # "Left Tread Forward"); what's left without the direction is the stick's job.
    DIR = r'(?:Up|Down|Left|Right|Forward|Backward|Back|Reverse)'
    def role(ctl, stick):
        names = [re.sub(rf'\s*\b{DIR}(?:\s*\+\s*{DIR})*$', '', v['name'].strip(), flags=re.I).strip()
                 for k, v in ctl.items() if k.startswith(f'P1_JOYSTICK{stick}_') and v.get('name')]
        if not names:
            return None
        r = max(set(names), key=names.count)
        if not r:
            return 'Move'            # just "Up", "Down"…: the stick moves you
        if r.lower() in ('left', 'right'):
            return None              # "Left Up": only says which stick it is
        return r
    sticks = {}
    for rom, g in flat.items():
        ctl = g.get('controls') or (flat.get(g.get('_parent'), {}) or {}).get('controls') or {}
        pair = [role(ctl, 'LEFT'), role(ctl, 'RIGHT')]
        if all(pair) and pair[0] != pair[1]:
            sticks[rom] = pair
    save('twin-sticks.json', sticks)
    print(f'{len(labels)} labelled, {len(hist)} from history.dat, {len(ports)} with ports for re-ordering, '
          f'{len(sticks)} twin-stick games named', file=sys.stderr)


if __name__ == '__main__':
    main(*sys.argv[1:4])
