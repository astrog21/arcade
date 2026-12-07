"""Button names from Arcade-History's history.dat (Debian/Ubuntu package
mame-extra ships a copy). Its lists follow the panel or the manual, which is
not always MAME's button order, so build-gamedb only uses them where order
can't be wrong: one-button games, and Neo Geo games ([A]-[D] are the
hardware's buttons 1-4)."""
import re, json, sys
def parse_history(path):
    t = open(path, encoding='latin-1').read()
    out = {}
    for blk in re.split(r'\n(?=\$info=)', t):
        m = re.match(r'\$info=([^\n]*)', blk)
        if not m: continue
        names = [n.strip() for n in m.group(1).split(',') if n.strip()]
        body = blk.split('$end')[0]
        labels = None
        b = re.search(r'^\s*Buttons?\s*:\s*(\d+)\s*\[([^\]\n]+)\]', body, re.M | re.I)
        if b:
            parts = [p.strip() for p in re.split(r',|/(?![^()]*\))', b.group(2)) if p.strip()]
            if len(parts) == int(b.group(1)):
                labels = parts
        if not labels:
            a = re.search(r'^\s*(?:=>.*?>)?\s*=?>?\s*\[A\]\s*([^\n]+)', body, re.M)
            if a:
                line = a.group(0)
                seg = re.findall(r'\[([A-F])\]\s*([^\[\n]+?)\s*(?:,|$)', line)
                if seg and [s[0] for s in seg] == list('ABCDEF'[:len(seg)]):
                    labels = [s[1].strip() for s in seg]
        if labels:
            clean = []
            for l in labels:
                l = re.sub(r'\s*\([^)]*\)', '', l)
                l = re.sub(r'\s+', ' ', l).strip(' .;:')
                if not l or len(l) > 32 or re.fullmatch(r'[?!. -]+', l): clean = None; break
                clean.append(l.title() if l.isupper() else l[0].upper() + l[1:])
            if clean:
                for n in names: out[n] = clean
    return out
