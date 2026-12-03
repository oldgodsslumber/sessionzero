# Read rule ENTRIES (powers, traits, tags) straight off a Marvel Multiverse text PDF, by font:
# an entry name is set in AuthenticSansCom-Medium ~13pt, a power's flavour line in italic, and
# its fields as bold labels ("Power Set:", "Action:", "Effect:"). Works on the Core Rulebook
# and on the expansions printed on the same template (Avengers, X-Men, Spider-Verse, Secret Wars).
# The purchase watermark (buyer name + order number) is dropped; never let it reach the repo.
# usage: python -I tools/pdfrules.py <pdf> <out.json> [firstPage-lastPage]
import json, re, sys
import pymupdf

sys.path.insert(0, __import__('os').path.dirname(__file__))
pdf, outfile = sys.argv[1:3]
lo, hi = (int(x) for x in sys.argv[3].split('-')) if len(sys.argv) > 3 else (1, 10 ** 6)

LIG = {'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', '\x97': 'ft', '\x9c': 'ft'}
LIG_SPACE = re.compile('([ﬃﬄ])  |([ﬀ-ﬂ\x97\x9c]) ')
WATERMARK = re.compile(r'Order #\d+')
FIELDS = ['Power Sets', 'Power Set', 'Prerequisites', 'Prerequisite', 'Action', 'Trigger', 'Duration',
          'Range', 'Cost', 'Effect', 'Special', 'Restriction', 'Restrictions']
FIELD_RE = re.compile(r'^(' + '|'.join(FIELDS) + r')\s*:\s*')

def clean(t):
    t = LIG_SPACE.sub(lambda m: m.group(1) or m.group(2), t)
    for k, v in LIG.items():
        t = t.replace(k, v)
    return t.replace(' ', ' ')

def is_head(s):
    return 'AuthenticSans' in s['font'] and 11.5 <= s['size'] <= 14.5

def lines_of(page):
    W = page.rect.width
    out = []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            if l['dir'][0] < 0.9:
                continue
            spans = [dict(s, text=clean(s['text'])) for s in l['spans'] if s['text'].strip()]
            if not spans:
                continue
            t = ''.join(s['text'] for s in spans).strip()
            if WATERMARK.search(t):
                continue
            x0, y0, x1, y1 = l['bbox']
            out.append({'x0': x0, 'y0': y0, 'x1': x1, 'col': 0 if x0 < W / 2 - 10 else 1,
                        't': t, 'spans': spans})
    # Drop clipped duplicate copies of a line (the PDF draws a few lines twice).
    # Sometimes the copy is whole, sometimes clipped to its tail; keep one whole line.
    keep = []
    for i, a in enumerate(out):
        dup = False
        for j, b in enumerate(out):
            if i == j or not (b['x0'] - 1 <= a['x0'] and a['x1'] <= b['x1'] + 1 and abs(a['y0'] - b['y0']) < 2
                              and a['t'] in b['t']):
                continue
            if len(b['t']) > len(a['t']) or j < i:      # a is the tail, or the later of two equals
                dup = True
                break
        if not dup:
            keep.append(a)
    out = keep
    out.sort(key=lambda r: (r['col'], round(r['y0']), r['x0']))
    return out

def join(parts):
    s = ''
    for p in parts:
        p = p.strip()
        if not s:
            s = p
        elif re.search(r'[a-z]-$', s) and re.match(r'^[a-z]', p):
            s = s[:-1] + p            # a word broken at the line end
        elif s.endswith('—') or s.endswith('/'):
            s += p
        else:
            s += ' ' + p
    return re.sub(r'\s+', ' ', s).strip()

doc = pymupdf.open(pdf)
entries = []
cur = None
for n in range(max(1, lo), min(doc.page_count, hi) + 1):
    page = doc[n - 1]
    H = page.rect.height
    rows = lines_of(page)
    # A column's left margin is where most of its lines start; an indent sits a few points in.
    def mode(xs):
        xs = [round(x) for x in xs]
        return max(set(xs), key=xs.count) if xs else 0
    margin = {c: mode([r['x0'] for r in rows if r['col'] == c]) for c in (0, 1)}
    for r in rows:
        if r['y0'] > H - 50 and re.fullmatch(r'\d{1,3}', r['t']):
            continue                                     # folio
        if (re.match(r'^/\s*\d+\s*/', r['t']) and r['spans'][0]['size'] >= 14) or re.fullmatch(r'/?\s*\d*\s*/?', r['t']):
            continue                                     # running head, "/7/ POWERS", or a piece of one
        if r['t'].startswith('Art by '):
            continue                                     # art credit
        if all(is_head(s) for s in r['spans']):
            if cur and not cur['body'] and not cur['fields'] and not cur['flavor'] and r['col'] == cur['col'] and r['y0'] - cur['y'] < 24:
                cur['name'] += ' ' + r['t']              # a name that wraps
                cur['y'] = r['y0']
                continue
            cur = {'name': r['t'], 'page': n, 'col': r['col'], 'y': r['y0'], 'flavor': '', 'fields': {}, 'body': [], 'field': None}
            entries.append(cur)
            continue
        if cur is None:
            continue
        first = r['spans'][0]
        if 'Italic' in first['font'] and not cur['fields'] and not cur['body']:
            cur['flavor'] = join([cur['flavor'], r['t']])
            continue
        m = FIELD_RE.match(r['t'])
        if m and 'Bold' in first['font']:
            key = m.group(1).lower().replace(' ', '')
            key = {'powersets': 'set', 'powerset': 'set', 'prerequisite': 'prereq', 'prerequisites': 'prereq',
                   'restrictions': 'restriction'}.get(key, key)
            cur['field'] = key
            cur['fields'][key] = [r['t'][m.end():]]
            continue
        # A new paragraph is indented; keep it as a break inside whatever is being read.
        para = r['x0'] > margin[r['col']] + 8
        if cur['field']:
            cur['fields'][cur['field']].append(('\n' if para else '') + r['t'])
        else:
            cur['body'].append(('\n' if para else '') + r['t'])

def text(parts):
    paras, buf = [], []
    for p in parts:
        if p.startswith('\n') and buf:
            paras.append(join(buf)); buf = []
        buf.append(p.lstrip('\n'))
    if buf:
        paras.append(join(buf))
    return '\n\n'.join(x for x in paras if x)

out = []
for e in entries:
    rec = {'name': e['name'], 'page': e['page']}
    if e['flavor']:
        rec['flavor'] = e['flavor']
    for k, v in e['fields'].items():
        rec[k] = text(v)
    if e['body']:
        rec['body'] = text(e['body'])
    out.append(rec)
with open(outfile, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=1)
print(len(out), 'entries;', sum(1 for e in out if 'effect' in e), 'with an Effect field')
