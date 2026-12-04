# OCR a scanned Marvel book by RENDERING each page, for PDFs whose embedded image is not the
# whole page or not the core scan's size (the X-Men expansion: 1293x1668 images under a junk
# invisible text layer whose letters and glyph positions are both unusable).
# Output is identical in shape to ocr.py: <outdir>/pNNN.json in the core scan's pixel space
# (1478 wide), so order.js, boxes.py and the parsers run unchanged.
# The invisible text layer does not render, and the purchase watermark is filtered out.
# usage: ocrrender.py <pdf> <outdir> <worker> <workers> [firstPage-lastPage]
import json, os, re, sys, time, pymupdf
import numpy as np, cv2
from rapidocr import RapidOCR, LangRec, OCRVersion, ModelType

pdf, outdir, worker, workers = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
lo, hi = (int(x) for x in sys.argv[5].split('-')) if len(sys.argv) > 5 else (1, 10 ** 6)
os.makedirs(outdir, exist_ok=True)
doc = pymupdf.open(pdf)
W = 1478.0                      # scan pixel space the downstream thresholds assume
WATERMARK = re.compile(r'[O0]rder\W*#?\W*\d{5,}', re.I)
# The watermark is printed in the strip under the page frame, bottom left, and the OCR mangles
# it a dozen ways ("0rder", no "#", run together), so the text pattern alone lets copies through.
# Measured over every page of the X-Men book: nothing else is printed below y 1862.
STRIP = 1862
ocr = RapidOCR(params={'Rec.lang_type': LangRec.EN, 'Rec.ocr_version': OCRVersion.PPOCRV4,
                       'Rec.model_type': ModelType.MOBILE, 'Global.log_level': 'error',
                       'EngineConfig.onnxruntime.intra_op_num_threads': 4})
t0 = time.time()
for n in range(max(1, lo), min(doc.page_count, hi) + 1):
    if n % workers != worker:
        continue
    out = os.path.join(outdir, f'p{n:03d}.json')
    if os.path.exists(out):
        continue
    page = doc[n - 1]
    z = 2 * W / page.rect.width          # render at twice scan space, like ocr.py's 2x upscale
    pix = page.get_pixmap(matrix=pymupdf.Matrix(z, z), alpha=False)
    img = np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, pix.n)
    img = cv2.cvtColor(img, cv2.COLOR_RGB2BGR)
    r = ocr(img, use_cls=False)
    rows = []
    if r.txts:
        for box, text, score in zip(r.boxes, r.txts, r.scores):
            xs = [float(p[0]) / 2 for p in box]
            ys = [float(p[1]) / 2 for p in box]
            if WATERMARK.search(text) or min(ys) >= STRIP:
                continue
            rows.append({'x0': round(min(xs), 1), 'y0': round(min(ys), 1), 'x1': round(max(xs), 1),
                         'y1': round(max(ys), 1), 't': text, 's': round(float(score), 3)})
    tmp = out + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump({'page': n, 'w': pix.w / 2, 'h': pix.h / 2, 'rows': rows}, f, ensure_ascii=False)
    os.replace(tmp, out)
    print(f'p{n}: {len(rows)} lines, {time.time() - t0:.0f}s', flush=True)
print('worker', worker, 'done', flush=True)
