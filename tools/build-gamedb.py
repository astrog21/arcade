#!/usr/bin/env python3
"""Build the cabinet's curated game list from MAME's own database.

    build-gamedb.py LISTXML[.zst] [-o gamedb.json] [--buttons 4] [--report report.txt]

Inputs (besides MAME's -listxml output) live in ../data:
  catver.ini     genre for every set           (progettoSNAPS, AntoPISA)
  mature.ini     adult-content sets            (same)
  bestgames.ini  community ratings, for the "Classics" collection

What gets in — one entry per game, and only games this cabinet can play:
  * arcade machines only: coin-operated, in an allowed genre, not a BIOS,
    device, mechanical/electromechanical, slot/casino/mahjong/quiz machine
  * MAME says it works (driver status good or imperfect, not preliminary,
    no unemulated protection)
  * no CHD/hard-disk needed (the NAS set is ROMs only)
  * controls the panel has: 2/4/8-way joysticks (twin-stick games use both
    sticks), at most --buttons buttons, at most 2 players; nothing needing a
    trackball, spinner, paddle/wheel, pedals, light gun or analogue stick
  * not adult content
  * one version per game: the parent set if it qualifies, otherwise the best
    qualifying clone (World > US > Europe > Japan, official > bootleg/hack).
    A 4-player game still gets in through a 2-player version when MAME has
    one (e.g. TMNT, The Simpsons).

Whether the ROMs on the NAS actually pass is checked on the cabinet itself
(arcade-verify), because that depends on the files, not on MAME's database.
"""
import argparse
import collections
import io
import json
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, '..', 'data')

ALLOWED_GENRES = {
    'Shooter', 'Fighter', 'Sports', 'Platform', 'Driving', 'Maze', 'Puzzle',
    'Ball & Paddle', 'Climbing', 'Misc.', 'Music Game', 'Arcade',
}
# Sub-genres that are allowed top-level genres but still not wanted.
BLOCKED_GENRE_PARTS = ('Mahjong', 'Hanafuda', 'Casino', 'Gambling', 'Quiz', 'Medal', 'Redemption')

OK_CONTROLS = {'joy', 'doublejoy', 'only_buttons'}
# Everything else (trackball, dial, paddle, pedal, lightgun, stick, ad_stick,
# positional, mouse, keyboard, keypad, mahjong, hanafuda, gambling, triplejoy…)
# needs hardware the panel doesn't have.

REGION_SCORE = [
    (r'\bWorld\b', 6), (r'\bUSA?\b|\bAmerica', 5), (r'\bEurope\b|\bUK\b', 4),
    (r'\bAsia\b|\bAustralia\b|\bOceania\b', 3), (r'\bJapan\b', 1),
]


def read_ini_sections(path):
    out = collections.defaultdict(dict)
    sec = None
    if not os.path.exists(path):
        return out
    with open(path, encoding='utf-8-sig', errors='replace') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith(';'):
                continue
            if line.startswith('[') and line.endswith(']'):
                sec = line[1:-1]
                continue
            if '=' in line:
                k, v = line.split('=', 1)
                out[sec][k.strip()] = v.strip()
            else:
                out[sec][line] = True
    return out


def open_listxml(path):
    if path.endswith('.zst'):
        p = subprocess.Popen(['zstd', '-dc', path], stdout=subprocess.PIPE)
        return p.stdout
    return open(path, 'rb')


def clean_title(desc):
    t = re.sub(r'\s*\([^)]*\)\s*', ' ', desc)
    t = re.sub(r'\s*\[[^\]]*\]\s*', ' ', t)
    t = re.sub(r'\s+', ' ', t).strip()
    # "Simpsons, The" style isn't used by MAME, but tidy trailing separators.
    t = t.rstrip(' -/:')
    return t or desc


def sort_key(title):
    t = title.lower()
    t = re.sub(r'^(the|a|an) ', '', t)
    return re.sub(r'[^a-z0-9 ]', '', t).strip()


def version_label(desc):
    m = re.search(r'\(([^)]*)\)', desc)
    return m.group(1) if m else ''


def parse(listxml):
    machines = {}
    src = open_listxml(listxml)
    for _ev, el in ET.iterparse(src, events=('end',)):
        if el.tag != 'machine':
            continue
        a = el.attrib
        m = {
            'name': a['name'],
            'cloneof': a.get('cloneof'),
            'romof': a.get('romof'),
            'isbios': a.get('isbios') == 'yes',
            'isdevice': a.get('isdevice') == 'yes',
            'mechanical': a.get('ismechanical') == 'yes',
            'runnable': a.get('runnable', 'yes') != 'no',
            'desc': (el.findtext('description') or a['name']).strip(),
            'year': (el.findtext('year') or '').strip(),
            'maker': (el.findtext('manufacturer') or '').strip(),
        }
        drv = el.find('driver')
        m['status'] = drv.attrib.get('status', 'preliminary') if drv is not None else 'preliminary'
        m['unemulated'] = [f.attrib.get('type') for f in el.findall('feature')
                           if f.attrib.get('status') == 'unemulated' or f.attrib.get('overall') == 'unemulated']
        inp = el.find('input')
        if inp is not None:
            m['players'] = int(inp.attrib.get('players', 0) or 0)
            m['coins'] = int(inp.attrib.get('coins', 0) or 0)
            ctrls = []
            buttons = 0
            for c in inp.findall('control'):
                ctrls.append((c.attrib.get('type'), c.attrib.get('ways', '')))
                buttons = max(buttons, int(c.attrib.get('buttons', 0) or 0))
            m['controls'] = ctrls
            m['buttons'] = buttons
        else:
            m['players'] = m['coins'] = m['buttons'] = 0
            m['controls'] = []
        m['disk'] = any(d.attrib.get('optional') != 'yes' for d in el.findall('disk'))
        m['has_roms'] = el.find('rom') is not None
        m['device_refs'] = [d.attrib['name'] for d in el.findall('device_ref')]
        machines[m['name']] = m
        el.clear()
    return machines


def why_not(m, cat, mature, max_buttons):
    """Return None if the machine qualifies, else a short reason."""
    if m['isbios'] or m['isdevice'] or not m['runnable']:
        return 'not a game'
    if m['mechanical']:
        return 'mechanical'
    if m['coins'] <= 0:
        return 'not coin-operated (console/computer/handheld)'
    genre = cat.get(m['name'])
    if not genre:
        return 'no genre (not an arcade game)'
    if '* Mature *' in genre or m['name'] in mature:
        return 'adult'
    top = genre.split(' / ')[0]
    if top not in ALLOWED_GENRES or any(p in genre for p in BLOCKED_GENRE_PARTS):
        return f'genre {top}'
    if m['status'] == 'preliminary':
        return 'not working in MAME'
    if 'protection' in m['unemulated']:
        return 'unemulated protection'
    if m['disk']:
        return 'needs a CHD disk image'
    kinds = {t for t, _ in m['controls']}
    bad = kinds - OK_CONTROLS
    if bad:
        return 'needs ' + '/'.join(sorted(bad))
    if not kinds:
        return 'no controls listed'
    if m['buttons'] > max_buttons:
        return f'{m["buttons"]} buttons'
    if m['players'] > 2:
        return f'{m["players"]} players'
    return None


def score(m, is_parent):
    s = 0
    if is_parent:
        s += 8
    if m['status'] == 'good':
        s += 3
    d = m['desc']
    for pat, pts in REGION_SCORE:
        if re.search(pat, d):
            s += pts
            break
    low = (d + ' ' + m['maker']).lower()
    if 'bootleg' in low:
        s -= 10
    if 'hack' in low:
        s -= 10
    if 'prototype' in low or 'location test' in low:
        s -= 6
    if m['players'] == 2:
        s += 1
    return s


def controls_text(m):
    kinds = {t: w for t, w in m['controls']}
    b = m['buttons']
    bt = f'{b} button' + ('' if b == 1 else 's') if b else 'no buttons'
    if 'doublejoy' in kinds:
        return 'Twin joysticks' + (f' · {bt}' if b else '')
    if 'joy' in kinds:
        ways = kinds['joy']
        if ways.startswith('4'):
            return f'4-way joystick · {bt}'
        if ways.startswith('2'):
            return f'Left/right joystick · {bt}'
        return f'Joystick · {bt}'
    return bt[0].upper() + bt[1:]


def bios_chain(machines, name):
    """BIOS / parent zips a set needs (merged set): parent zip + any BIOS."""
    out = []
    seen = set()
    cur = machines.get(name)
    while cur and cur.get('romof') and cur['romof'] not in seen:
        seen.add(cur['romof'])
        nxt = machines.get(cur['romof'])
        if nxt and nxt['isbios']:
            out.append(nxt['name'])
        cur = nxt
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('listxml')
    ap.add_argument('-o', '--out', default='gamedb.json')
    ap.add_argument('--buttons', type=int, default=4)
    ap.add_argument('--mame-version', default='')
    ap.add_argument('--report')
    args = ap.parse_args()

    ini = read_ini_sections(os.path.join(DATA, 'catver.ini'))
    cat = ini.get('Category', {})
    mature = set(read_ini_sections(os.path.join(DATA, 'mature.ini')).get('ROOT_FOLDER', {}))
    best = {}
    for sec, names in read_ini_sections(os.path.join(DATA, 'bestgames.ini')).items():
        m = re.match(r'(\d+) to (\d+)', sec or '')
        if m:
            for n in names:
                best[n] = int(m.group(1))

    machines = parse(args.listxml)
    groups = collections.defaultdict(list)
    for m in machines.values():
        if m['isbios'] or m['isdevice']:
            continue
        groups[m['cloneof'] or m['name']].append(m)

    reasons = collections.Counter()
    picked = []
    for parent, members in groups.items():
        ok = []
        for m in members:
            r = why_not(m, cat, mature, args.buttons)
            if r:
                reasons[r] += 1
            else:
                ok.append(m)
        if not ok:
            continue
        ok.sort(key=lambda m: -score(m, m['name'] == parent))
        g = ok[0]
        p = machines.get(parent, g)
        genre = cat.get(g['name'], '').replace(' * Mature *', '')
        others = [m['name'] for m in members if m['name'] not in (g['name'], parent)]
        picked.append({
            'id': g['name'],
            'zip': parent,  # merged set: every version's ROMs are in the parent's zip
            'bios': bios_chain(machines, g['name']),
            'title': clean_title(p['desc'] if g['name'] != parent and machines.get(parent) else g['desc']),
            'year': g['year'],
            'maker': re.sub(r'\s*\(.*?\)', '', g['maker']).strip(),
            'genre': genre,
            'players': g['players'],
            'buttons': g['buttons'],
            'controlsText': controls_text(g),
            'status': g['status'],
            'rating': best.get(g['name'], best.get(parent)),
            'media': [g['name']] + ([parent] if parent != g['name'] else []) + others,
            'hiddenVariants': len(members) - 1,
            'versionLabel': version_label(g['desc']),
        })

    # Different games that clean up to the same title get their year/maker added.
    by_title = collections.defaultdict(list)
    for g in picked:
        by_title[g['title'].lower()].append(g)
    for same in by_title.values():
        if len(same) > 1:
            for g in same:
                g['title'] = f"{g['title']} ({g['maker'] or g['year']})" if len({x['maker'] for x in same}) > 1 else f"{g['title']} ({g['year']})"
    for g in picked:
        g['sortKey'] = sort_key(g['title'])
    picked.sort(key=lambda g: g['sortKey'])

    db = {
        'mameVersion': args.mame_version,
        'built': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'rules': {'maxButtons': args.buttons, 'maxPlayers': 2},
        'games': picked,
    }
    with open(args.out, 'w') as f:
        json.dump(db, f, separators=(',', ':'))

    lines = [f'{len(picked)} games picked from {len(machines)} MAME machines', '', 'Versions left out, by reason:']
    lines += [f'  {n:6d}  {r}' for r, n in reasons.most_common()]
    report = '\n'.join(lines)
    print(report)
    if args.report:
        with open(args.report, 'w') as f:
            f.write(report + '\n')


if __name__ == '__main__':
    main()
