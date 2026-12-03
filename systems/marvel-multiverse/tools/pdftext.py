# Read the rulebook's TEXT LAYER into the same shapes ocr.py and boxes.py wrote from the scan:
# <outdir>/ocr/pNNN.json (one row per text line, scan-pixel coordinates) and <outdir>/boxes.json.
# The 2026-12 PDF is a real text PDF on the same 322-page layout as the scan, so everything
# downstream (order.js, parse-profiles.mjs, build-*.mjs) runs unchanged on exact text.
# The purchase watermark (buyer name + order number) is dropped here and must never reach the repo.
# usage: python -I tools/pdftext.py <pdf> <outdir>
import json, os, re, sys, unicodedata
import pymupdf

pdf, outdir = sys.argv[1:3]
os.makedirs(os.path.join(outdir, 'ocr'), exist_ok=True)
doc = pymupdf.open(pdf)
W, H = 1478.0, 1920.0          # the scan's pixel space, which boxes/order thresholds assume
WATERMARK = re.compile(r'Order #\d+')
# Ligatures. The text layer follows each ligature glyph with ONE pseudo-space ("\ufb01 rst",
# "o\x9c en"); a real word break after it adds a second. \x97, \x9c, \x1c, \xaa and \xba are
# the fonts' "ft" ("o\x1c en", "a\xaa er", "Ra\xba :").
LIG = {'\ufb00': 'ff', '\ufb01': 'fi', '\ufb02': 'fl', '\ufb03': 'ffi', '\ufb04': 'ffl',
       '\x97': 'ft', '\x9c': 'ft', '\x1c': 'ft', '\xaa': 'ft', '\xba': 'ft'}
# Three-letter ligatures (ffi, ffl) carry TWO pseudo-spaces ("o\ufb03  cer"); measured over the
# whole book, a two-letter one followed by two spaces is always a real word break ("o\ufb00  the").
LIG_SPACE = re.compile('([\ufb03\ufb04])  |([\ufb00-\ufb02\x97\x9c\x1c\xaa\xba]) ')
BULLET = re.compile('^[\u25c6\u2022\u25b6\u25cf]\\s*')

def clean(t):
    t = LIG_SPACE.sub(lambda m: m.group(1) or m.group(2), t)
    for k, v in LIG.items():
        t = t.replace(k, v)
    t = BULLET.sub('', t)   # list bullets
    # Straight quotes, as the scan's OCR gave and the shipped data spells them: a curly
    # apostrophe broke title case ("T’challa") and rule lookups ("Mahd Wy’ry").
    t = t.replace('‘', "'").replace('’', "'").replace('“', '"').replace('”', '"')
    return unicodedata.normalize('NFC', t)

def rows_of(page):
    sx, sy = W / page.rect.width, H / page.rect.height
    rows = []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            if l['dir'][0] < 0.9:          # rotated running heads and side labels
                continue
            t = clean(''.join(s['text'] for s in l['spans'])).strip()
            if not t or WATERMARK.search(t):
                continue
            body = [s for s in l['spans'] if s['text'].strip() and not BULLET.match(s['text'])] or l['spans']
            font = body[0]['font']
            # Profile pages print power-set heads and History/Personality/Traits/Tags in caps by
            # STYLE (10pt slab bold); the text layer is mixed case, and the parser knows a head
            # by its capitals. Inline 8pt bold labels ("Signature Attack:") stay as printed.
            if 135 <= page.number + 1 <= 262 and all(s['font'] == 'AptiferSlabLTPro-Bold' and s['size'] >= 9.5 for s in body):
                t = t.upper()
            t = re.sub(r'^[–−](?=\d)', '-', t)   # "–3" is minus three
            if not t or WATERMARK.search(t):
                continue
            x0, y0, x1, y1 = l['bbox']
            rows.append({'x0': round(x0 * sx, 1), 'y0': round(y0 * sy, 1), 'x1': round(x1 * sx, 1),
                         'y1': round(y1 * sy, 1), 't': t, 's': 1.0,
                         'font': font, 'size': round(body[0]['size'], 1)})
    # Some lines are drawn twice, the second copy clipped to its tail ("Fresh Eyes" + "yes"
    # over the same spot). The scan only ever showed one; keep the whole line.
    def inside(a, b):
        return (a is not b and b['x0'] - 2 <= a['x0'] and a['x1'] <= b['x1'] + 2
                and abs(a['y0'] - b['y0']) < 4 and b['t'].endswith(a['t']))
    return [a for a in rows if not any(inside(a, b) for b in rows)]

pages = {}
for n in range(1, doc.page_count + 1):
    rows = rows_of(doc[n - 1])
    pages[n] = rows
    with open(os.path.join(outdir, 'ocr', f'p{n:03d}.json'), 'w', encoding='utf-8') as f:
        json.dump({'page': n, 'w': W, 'h': H, 'rows': rows}, f, ensure_ascii=False)

# Stat boxes: the same template boxes.py cropped, now looked up by line centre.
ROW_Y = [(778, 842), (870, 934), (962, 1026), (1055, 1119), (1147, 1211), (1240, 1304)]
DEF_Y = [(792, 852), (884, 944), (976, 1036), (1068, 1128), (1160, 1220), (1252, 1312)]
DMG_Y = [(1393, 1448), (1487, 1542), (1581, 1636), (1675, 1730)]
ABIL = ['melee', 'agility', 'resilience', 'vigilance', 'ego', 'logic']
DMG = ['melee', 'agility', 'ego', 'logic']
out = {}
for n in range(135, 263):
    rows = pages[n]
    ab = next((r for r in rows if r['t'].replace(' ', '').upper() == 'ABILITIES'), None)
    if not ab:
        continue
    dx, dy = ab['x0'] - 94, ab['y0'] - 692
    def R(a, b, c, d):
        a, b, c, d = a + dx, b + dy, c + dx, d + dy
        hit = [r for r in rows if a <= (r['x0'] + r['x1']) / 2 <= c and b <= (r['y0'] + r['y1']) / 2 <= d]
        return [' '.join(r['t'] for r in sorted(hit, key=lambda r: r['x0'])), 1.0 if hit else 0.0]
    rec = {'dx': dx, 'dy': dy, 'abil': {}, 'dmg': {}}
    rec['rank'] = R(565, 197, 665, 280)
    rec['karma'] = R(695, 190, 835, 275)
    rec['health'] = R(575, 322, 722, 378)
    rec['healthDR'] = R(745, 336, 835, 392)
    rec['focus'] = R(575, 472, 722, 528)
    rec['focusDR'] = R(745, 487, 835, 543)
    rec['init'] = R(738, 636, 840, 692)
    for a, (y0, y1), (d0, d1) in zip(ABIL, ROW_Y, DEF_Y):
        rec['abil'][a] = {'score': R(118, y0, 192, y1), 'def': R(232, d0, 320, d1), 'check': R(360, d0, 448, d1)}
    for a, (y0, y1) in zip(DMG, DMG_Y):
        rec['dmg'][a] = {'mult': R(198, y0, 272, y1), 'ability': R(355, y0, 432, y1)}
    out[str(n)] = rec
with open(os.path.join(outdir, 'boxes.json'), 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=0)
print('pages', len(pages), 'profiles', len(out))
