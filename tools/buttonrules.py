"""Consistent buttons across games.

On this cabinet, button 1 is the main action (fire / shoot / attack) and
button 2 is jump, so a player never has to relearn which button jumps. Where
a game's own button names show it puts these elsewhere, its buttons are
re-ordered for that game only. Fighting games (punch / kick layouts) are left
alone: their layouts are a standard of their own.

order(labels) returns, for each physical button i, which of the game's
buttons it presses (0-based), or None when nothing needs to change.
"""
import re

PRIMARY = re.compile(r'^(fire|shoot|shot|attack|machine ?gun|gun|laser|beam|vulcan|weapon|bubble|punch/|attack/|shot/|shoot/|fire/)', re.I)
JUMP = re.compile(r'^jump\b', re.I)
FIGHTER = re.compile(r'\b(kick|slash)\b', re.I)


def order(labels):
    L = [l or '' for l in labels]
    if len(L) < 2 or any(FIGHTER.search(l) for l in L):
        return None
    perm = list(range(len(L)))
    names = lambda: [L[p] for p in perm]

    def swap(a, b):
        perm[a], perm[b] = perm[b], perm[a]

    j = next((i for i, l in enumerate(names()) if JUMP.match(l)), None)
    if j is not None and j != 1:
        swap(j, 1)
    if not PRIMARY.match(names()[0]):
        p = next((i for i, l in enumerate(names()) if i != 1 and PRIMARY.match(l)), None)
        if p is None and j is None:
            p = next((i for i, l in enumerate(names()) if PRIMARY.match(l)), None)
        if p is not None and p != 0:
            swap(p, 0)
    return None if perm == list(range(len(L))) else perm
