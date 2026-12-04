# Read the rulebook's TEXT LAYER into the same shapes ocr.py and boxes.py wrote from the scan:
# <outdir>/ocr/pNNN.json (one row per text line, scan-pixel coordinates) and <outdir>/boxes.json.
# The 2026-12 PDF is a real text PDF on the same 322-page layout as the scan, so everything
# downstream (order.js, parse-profiles.mjs, build-*.mjs) runs unchanged on exact text.
# The purchase watermark (buyer name + order number) is dropped here and must never reach the repo.
# usage: python -I tools/pdftext.py <pdf> <outdir> [firstProfilePage-lastProfilePage]   (PDF pages; default 135-262, the core's)
import json, os, re, sys, unicodedata
import pymupdf

pdf, outdir = sys.argv[1:3]
PLO, PHI = (int(x) for x in sys.argv[3].split('-')) if len(sys.argv) > 3 else (135, 262)
os.makedirs(os.path.join(outdir, 'ocr'), exist_ok=True)
doc = pymupdf.open(pdf)
W, H = 1478.0, 1920.0          # the scan's pixel space, which boxes/order thresholds assume
WATERMARK = re.compile(r'Order #\d+')
# Ligatures. The text layer follows each ligature glyph with ONE pseudo-space ("\ufb01 rst",
# "o\x9c en"); a real word break after it adds a second. \x97, \x9c, \x1c, \xaa and \xba are
# the fonts' "ft" ("o\x1c en", "a\xaa er", "Ra\xba :"). The Spider-Verse Expansion's fonts
# add nine more ("o\x8a en", "a\x93 er", "Shi\x8b :", "cra\x1d ed", "le\x05 be", even a soft
# hyphen "o\xad en"); none of them occurs in the core book. Checked by listing every character
# of each book outside printable ASCII, control characters included. The Avengers Expansion's
# add nine of their own ("a\x85 er", "o\x8e en", "a\xa7 er", even an acute accent "Fi\xb4y").
# Secret Wars adds thirty-five more, low control codes among them ("Gi\x01 ed", "o\x02 en",
# "A\x07 er", "a\x7f  tha"); its \xa9 is a real copyright sign and stays. Its \xa0 is both:
# "ft" inside a word ("A\xa0 er"), a real no-break space at a paragraph's end ("zombie.\xa0").
FT = ('\x97\x9c\x1c\x1d\x05\xaa\xba\x8a\x93\x91\x86\x98\x8b\x8f\xad'
      '\x85\xa7\x8e\x9a\x84\x1e\x88\x16\xb4'
      '\x01\x02\x03\x04\x06\x07\x0b\x0c\x0e\x0f\x11\x12\x14\x17\x7f'
      '\x80\x81\x82\x83\x87\x89\x8c\x8d\x90\x92\x94\x95\x96\x99\x9b\x9d\x9e\x9f\xa2')
NBSP_FT = re.compile('(?<=[A-Za-z])\xa0 (?=[a-z])')
LIG = {'\ufb00': 'ff', '\ufb01': 'fi', '\ufb02': 'fl', '\ufb03': 'ffi', '\ufb04': 'ffl'}
LIG.update({c: 'ft' for c in FT})
LIG['\xac'] = '#'      # Spider-Verse sets the issue number sign as "\u00ac": "Amazing Spider-Man \u00ac182"
LIG['\uf0c3'] = ''     # Avengers: a power-set icon in a private-use code point
LIG['\u2610'] = ''     # Avengers: the tick boxes of its printable sheets
# Three-letter ligatures (ffi, ffl) carry TWO pseudo-spaces ("o\ufb03  cer"); measured over the
# whole book, a two-letter one followed by two spaces is always a real word break ("o\ufb00  the").
LIG_SPACE = re.compile('([\ufb03\ufb04])  |([\ufb00-\ufb02' + FT + ']) ')
BULLET = re.compile('^[\u25c6\u2022\u25b6\u25cf]\\s*')

def clean(t):
    t = NBSP_FT.sub('ft', t)
    t = LIG_SPACE.sub(lambda m: m.group(1) or m.group(2), t)
    for k, v in LIG.items():
        t = t.replace(k, v)
    t = BULLET.sub('', t)   # list bullets
    # Inside a line, a hyphen's glyph can carry a pseudo-space too ("Spider- Man", "Web- Head",
    # "limb- restoring"); a real line-end hyphen is at the end of the line, never mid-line.
    t = re.sub(r'(?<=[A-Za-z])- (?=[A-Za-z])', '-', t)
    # Straight quotes, as the scan's OCR gave and the shipped data spells them: a curly
    # apostrophe broke title case ("T’challa") and rule lookups ("Mahd Wy’ry").
    t = t.replace('‘', "'").replace('’', "'").replace('“', '"').replace('”', '"')
    return unicodedata.normalize('NFC', t)

# Secret Wars sets a few headings ("Infinity Stones", "Ultimate Nullifier", "Rank X Profiles")
# in a font whose text layer is the glyph index: every letter 29 code points low, \x03 the
# space, Ƃ the "fi" ligature (with its pseudo-space). Other text in the same font is
# plain, and a shifted span is the one that carries \x03.
def unshift(s):
    if s['font'] != 'AuthenticSansCom-Medium' or '\x03' not in s['text']:
        return s['text']
    t = s['text'].replace('Ƃ\x03', 'fi').replace('Ƃ', 'fi')
    return ''.join(' ' if c == '\x03' else chr(ord(c) + 29) if 0x04 <= ord(c) < 0x62 else c for c in t).strip()

def rows_of(page):
    sx, sy = W / page.rect.width, H / page.rect.height
    rows = []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            if l['dir'][0] < 0.9:          # rotated running heads and side labels
                continue
            t = clean(''.join(unshift(s) for s in l['spans'])).strip()
            if not t or WATERMARK.search(t):
                continue
            body = [s for s in l['spans'] if s['text'].strip() and not BULLET.match(s['text'])] or l['spans']
            font = body[0]['font']
            # Profile pages print power-set heads and History/Personality/Traits/Tags in caps by
            # STYLE (10pt slab bold); the text layer is mixed case, and the parser knows a head
            # by its capitals. Inline 8pt bold labels ("Signature Attack:") stay as printed.
            if PLO <= page.number + 1 <= PHI and all(s['font'] == 'AptiferSlabLTPro-Bold' and s['size'] >= 9.5 for s in body):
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
    # Or clipped to its head ("Microscopic Awareness" + "Microsco"), or to a piece from its
    # middle ("Effect: The character touches..." + "The ch" over the same spot): a fragment
    # that lies within a longer line's span on the same baseline. Not tested on its text: the
    # copy's ligatures can come out differently ("ni took of to help" under "Peni took off to
    # help"), and two different runs cannot share a baseline and a span without overprinting.
    def inside(a, b):
        return (a is not b and len(a['t']) < len(b['t']) and b['x0'] - 2 <= a['x0'] and a['x1'] <= b['x1'] + 2
                and abs(a['y0'] - b['y0']) < 4)
    # A line drawn twice in the same place ("Resurrect" twice over) keeps one copy.
    seen, uniq = set(), []
    for r in rows:
        k = (r['t'], round(r['x0']), round(r['y0']))
        if k not in seen:
            seen.add(k)
            uniq.append(r)
    return [a for a in uniq if not any(inside(a, b) for b in uniq)]

# The Avengers Expansion prints a profile's iconic items and battle suits in their own boxes
# beside the powers: a dark red panel under a tab that says "ICONIC ITEM" or "BATTLE SUIT".
# Read by position, the box's lines fell into the power columns ("Stackable", "Weapon: Range:
# ..." as powers). The panel is a filled shape in the drawing layer, so it is found by that:
# every row whose centre lies inside it gets `box` (its index in the page's `boxes`), and
# the tab's own row gets `boxLabel`. No core or Spider-Verse page has such a panel.
# Secret Wars prints the same panel a shade darker.
ITEM_FILLS = [(0.512, 0.029, 0.0), (0.476, 0.0, 0.0)]
def item_boxes(page, rows):
    sx, sy = W / page.rect.width, H / page.rect.height
    out = []
    for d in page.get_drawings():
        f, r = d.get('fill'), d['rect']
        if not f or not any(all(abs(a - b) <= 0.01 for a, b in zip(f, c)) for c in ITEM_FILLS):
            continue
        x0, y0, x1, y1 = r.x0 * sx, r.y0 * sy, r.x1 * sx, r.y1 * sy
        if x1 - x0 < 150 or y1 - y0 < 100:
            continue
        tab = [t for t in rows if t['font'] == 'AptiferSansLTPro-Black' and 11 <= t['size'] <= 14
               and x0 <= t['x0'] <= x1 and 0 < y0 - t['y0'] < 90]
        if not tab:
            continue
        i = len(out)
        out.append({'x0': round(x0, 1), 'y0': round(y0, 1), 'x1': round(x1, 1), 'y1': round(y1, 1),
                    'label': tab[0]['t'].strip().title()})
        tab[0]['boxLabel'] = i
        for t in rows:
            cx, cy = (t['x0'] + t['x1']) / 2, (t['y0'] + t['y1']) / 2
            if x0 <= cx <= x1 and y0 <= cy <= y1:
                t['box'] = i
    return out

pages = {}
for n in range(1, doc.page_count + 1):
    rows = rows_of(doc[n - 1])
    pages[n] = rows
    rec = {'page': n, 'w': W, 'h': H, 'rows': rows}
    if PLO <= n <= PHI:
        bx = item_boxes(doc[n - 1], rows)
        if bx:
            rec['boxes'] = bx
    with open(os.path.join(outdir, 'ocr', f'p{n:03d}.json'), 'w', encoding='utf-8') as f:
        json.dump(rec, f, ensure_ascii=False)

# Stat boxes: the same template boxes.py cropped, now looked up by line centre.
ROW_Y = [(778, 842), (870, 934), (962, 1026), (1055, 1119), (1147, 1211), (1240, 1304)]
DEF_Y = [(792, 852), (884, 944), (976, 1036), (1068, 1128), (1160, 1220), (1252, 1312)]
DMG_Y = [(1393, 1448), (1487, 1542), (1581, 1636), (1675, 1730)]
ABIL = ['melee', 'agility', 'resilience', 'vigilance', 'ego', 'logic']
DMG = ['melee', 'agility', 'ego', 'logic']
out = {}
for n in range(PLO, PHI + 1):
    rows = pages[n]
    ab = next((r for r in rows if r['t'].replace(' ', '').upper() == 'ABILITIES'), None)
    if not ab:
        continue
    dx, dy = ab['x0'] - 94, ab['y0'] - 692
    def R(a, b, c, d):
        a, b, c, d = a + dx, b + dy, c + dx, d + dy
        # Secret Wars prints each ability's name under its score, and LOGIC's falls inside
        # the score's box ("LOGIC 5"); a word in capitals is never a number.
        hit = [r for r in rows if a <= (r['x0'] + r['x1']) / 2 <= c and b <= (r['y0'] + r['y1']) / 2 <= d
               and not re.fullmatch(r'[A-Z]{3,}', r['t'].strip())]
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
