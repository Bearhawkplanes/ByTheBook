"""Writes src-tauri/demo/manual.pdf, the made-up engine manual of the demo checklist.

Plain PDF by hand (no libraries): letter pages, Helvetica, line drawings, a bookmark per chapter.
Run: python scripts/make_demo_manual.py
"""
import math
import pathlib

W, H = 612, 792
M = 64  # margin

def esc(t):
    return t.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')

class Page:
    def __init__(self, title=None):
        self.ops = []
        self.title = title
        self.y = H - M

    def text(self, x, y, t, size=11, bold=False, gray=0):
        self.ops.append(f'BT {gray} g /{"F2" if bold else "F1"} {size} Tf {x:.1f} {y:.1f} Td ({esc(t)}) Tj ET 0 g')

    def para(self, t, size=11, lead=15, width=W - 2 * M, bold=False, gap=8, x=M):
        # Helvetica averages about half an em per character.
        per = int(width / (size * 0.5))
        line = ''
        for word in t.split():
            if len(line) + len(word) + 1 > per:
                self.text(x, self.y, line, size, bold)
                self.y -= lead
                line = word
            else:
                line = f'{line} {word}'.strip()
        if line:
            self.text(x, self.y, line, size, bold)
            self.y -= lead
        self.y -= gap

    def heading(self, t, size=20):
        self.text(M, self.y, t, size, True)
        self.y -= size * 0.6
        self.line(M, self.y, W - M, self.y, 1.2)
        self.y -= 26

    def line(self, x1, y1, x2, y2, w=1, gray=0):
        self.ops.append(f'{gray} G {w} w {x1:.1f} {y1:.1f} m {x2:.1f} {y2:.1f} l S 0 G')

    def rect(self, x, y, w, h, lw=1, fill=None):
        if fill is not None:
            self.ops.append(f'{fill} g {x:.1f} {y:.1f} {w:.1f} {h:.1f} re f 0 g')
        self.ops.append(f'{lw} w {x:.1f} {y:.1f} {w:.1f} {h:.1f} re S')

    def circle(self, cx, cy, r, lw=1):
        k = 0.5523 * r
        self.ops.append(
            f'{lw} w {cx + r:.1f} {cy:.1f} m '
            f'{cx + r:.1f} {cy + k:.1f} {cx + k:.1f} {cy + r:.1f} {cx:.1f} {cy + r:.1f} c '
            f'{cx - k:.1f} {cy + r:.1f} {cx - r:.1f} {cy + k:.1f} {cx - r:.1f} {cy:.1f} c '
            f'{cx - r:.1f} {cy - k:.1f} {cx - k:.1f} {cy - r:.1f} {cx:.1f} {cy - r:.1f} c '
            f'{cx + k:.1f} {cy - r:.1f} {cx + r:.1f} {cy - k:.1f} {cx + r:.1f} {cy:.1f} c S')

    def table(self, rows, cols, size=10.5):
        x0 = M
        rh = 22
        for i, r in enumerate(rows):
            y = self.y - rh * i
            if i == 0:
                self.rect(x0, y - 7, sum(cols), rh, 0.5, fill=0.9)
            x = x0 + 6
            for c, w in zip(r, cols):
                self.text(x, y, c, size, i == 0)
                x += w
            self.line(x0, y - 7, x0 + sum(cols), y - 7, 0.5, 0.5)
        self.y -= rh * len(rows) + 16


DEMO = 'Demo values only. Made up for the ByTheBook demo: never use them on a real engine.'
pages = []

p = Page()
p.rect(M, 470, W - 2 * M, 200, 2)
p.text(M + 28, 620, 'DEMO ENGINE', 34, True)
p.text(M + 28, 590, 'Service manual, inline four', 18)
p.text(M + 28, 510, 'For the ByTheBook demo checklist', 12)
# a simple engine silhouette
p.rect(150, 230, 310, 150, 1.5)
for i in range(4):
    p.circle(200 + i * 70, 305, 26, 1.2)
p.rect(170, 380, 270, 30, 1.2)
p.text(M, 150, DEMO, 10, gray=0.3)
pages.append(p)

p = Page('Contents')
p.heading('Contents')
toc = [('1  Teardown', 3), ('2  Block inspection', 4), ('3  Crankshaft', 5), ('4  Pistons and rods', 6),
       ('5  Cylinder head', 7), ('6  Torque specifications', 8), ('7  First start', 9)]
for t, n in toc:
    p.text(M, p.y, t, 13)
    p.text(W - M - 20, p.y, str(n), 13)
    p.line(M + 200, p.y + 3, W - M - 30, p.y + 3, 0.4, 0.6)
    p.y -= 26
p.y -= 20
p.para(DEMO, 10)
pages.append(p)

p = Page('1  Teardown')
p.heading('1  Teardown')
p.para('Drain the oil and coolant before removing anything. Fit the engine to a stand that holds it at the rear block face, so the crankshaft can be turned during assembly.')
p.para('Remove the intake and exhaust manifolds, the water pump and the accessory brackets. Bag and label the fasteners of each part as it comes off: most bolts on this engine are the same thread but different lengths.')
p.para('Loosen the cylinder head bolts in the reverse of the tightening sequence on page 8, a half turn at a time, then lift the head straight up. Do not pry between the head and the block.', gap=14)
p.text(M, p.y, 'Before you start', 13, True); p.y -= 20
for t in ['Engine stand rated for the engine weight', 'Drain pans for oil and coolant', 'Bags and a marker for fasteners', 'Camera or phone for photos of hose routing']:
    p.rect(M, p.y - 2, 10, 10, 0.8)
    p.text(M + 18, p.y, t, 11)
    p.y -= 20
pages.append(p)

p = Page('2  Block inspection')
p.heading('2  Block inspection')
p.para('Clean the block in a hot tank or parts washer and blow out every oil gallery. Remove the gallery plugs first so the passages can be brushed through.')
p.para('Check the deck for flatness with a straightedge and feeler gauge, lengthwise, across and on both diagonals. Measure each bore at the top, middle and bottom of ring travel, in line with and across the crankshaft.', gap=14)
p.table([['Check', 'Limit (demo)', 'If over'],
         ['Deck flatness', '0.004 in over length', 'Machine the deck'],
         ['Bore taper', '0.002 in max', 'Hone or bore'],
         ['Bore out-of-round', '0.0015 in max', 'Hone or bore'],
         ['Core plug bore', '1-5/8 in', 'Clean, new plugs']], [170, 160, 150])
# straightedge diagram
p.rect(M + 40, p.y - 150, 400, 130, 1.4)
for i in range(4):
    p.circle(M + 100 + i * 95, p.y - 85, 34, 1)
p.line(M + 40, p.y - 20, M + 440, p.y - 150, 2, 0.4)
p.line(M + 40, p.y - 150, M + 440, p.y - 20, 2, 0.4)
p.line(M + 40, p.y - 85, M + 440, p.y - 85, 2, 0.4)
p.text(M + 40, p.y - 172, 'Figure 2-1  Straightedge positions on the deck', 10, gray=0.3)
pages.append(p)

p = Page('3  Crankshaft')
p.heading('3  Crankshaft')
p.para('Measure every main and rod journal with a micrometer in two directions. Fit new main bearings and oil the bearing faces with assembly lube, never the backs.')
p.para('Lay the crankshaft in, fit the main caps with the arrows toward the front, and tighten the cap bolts in three stages to the value on page 8. Turn the crank by hand after each cap: it should turn smoothly with no tight spots.')
p.para('Check end play with a dial indicator on the crank nose, prying the crank fully forward and back. Demo range: 0.002 to 0.007 in.', gap=18)
y0 = p.y - 60
p.line(M + 10, y0, W - M - 10, y0, 1, 0.5)
for i in range(5):
    p.rect(M + 20 + i * 100, y0 - 16, 30, 32, 1.2)
for i in range(4):
    off = 22 if i in (0, 3) else -22
    p.rect(M + 62 + i * 100, y0 + off - 12, 26, 24, 1.2)
    p.line(M + 50 + i * 100, y0, M + 62 + i * 100, y0 + off, 1)
p.text(M + 20, y0 - 40, 'Main journals (5)', 10)
p.text(M + 250, y0 + 44, 'Rod journals (4)', 10)
p.text(M, y0 - 70, 'Figure 3-1  Crankshaft journals. The thrust bearing is on main #3.', 10, gray=0.3)
pages.append(p)

p = Page('4  Pistons and rods')
p.heading('4  Pistons and rods')
p.para('Check each ring end gap in its own bore, pushed square with a piston. Stagger the gaps on the piston as in figure 4-1 so they do not line up.')
p.para('Oil the bore and the rings, fit a ring compressor and tap the piston in with a hammer handle, guiding the rod so it does not touch the crank journal. Tighten the rod caps to the value on page 8.', gap=20)
cx, cy = 200, p.y - 110
p.circle(cx, cy, 90, 1.5)
for ang, label in [(90, 'Top ring'), (270, 'Second ring'), (30, 'Oil rail'), (150, 'Oil rail')]:
    a = math.radians(ang)
    x, y = cx + 90 * math.cos(a), cy + 90 * math.sin(a)
    p.line(x, y, cx + 120 * math.cos(a), cy + 120 * math.sin(a), 1.2)
    p.text(cx + 128 * math.cos(a) - (40 if math.cos(a) < 0 else 0), cy + 128 * math.sin(a), label, 10)
p.text(cx - 18, cy - 4, 'FRONT', 9, True)
p.text(M, cy - 150, 'Figure 4-1  Ring gap positions, seen from the top of the piston', 10, gray=0.3)
pages.append(p)

p = Page('5  Cylinder head')
p.heading('5  Cylinder head')
p.para('Lap each valve to its seat until there is an even grey ring all the way round. Clean all lapping compound off before assembly.')
p.para('Measure the installed spring height from the spring seat to the underside of the retainer. Demo value: 1.700 in. Shim springs that are taller.')
p.para('Clean the block deck and the head face with a plastic scraper. Fit a new head gasket dry, with the marked side up.', gap=12)
p.table([['Part', 'Demo value'], ['Valve lash, intake (cold)', '0.010 in'], ['Valve lash, exhaust (cold)', '0.012 in'],
         ['Installed spring height', '1.700 in']], [260, 160])
pages.append(p)

p = Page('6  Torque specifications')
p.heading('6  Torque specifications')
p.para('Clean and oil all threads. Tighten in stages, in the order shown. All values are demo values.', gap=12)
p.table([['Fastener', 'Torque (demo)', 'Notes'],
         ['Main cap bolts', '65 ft-lb', '3 stages: 20 / 45 / 65'],
         ['Rod cap nuts', '45 ft-lb', '2 stages'],
         ['Cylinder head bolts', '85 ft-lb', '3 stages: 30 / 60 / 85'],
         ['Oil pan bolts', '10 ft-lb', 'Center outward'],
         ['Intake manifold', '22 ft-lb', ''],
         ['Cover plate screws', '25 in-lb', 'Cross pattern']], [170, 120, 190])
top = p.y - 10
p.rect(M + 40, top - 160, 400, 150, 1.4)
for i in range(4):
    p.circle(M + 100 + i * 95, top - 85, 30, 0.8)
order = [(2, 1), (1, 1), (3, 1), (0, 1), (4, 1), (2, 0), (1, 0), (3, 0), (0, 0), (4, 0)]
for n, (col, row) in enumerate(order, 1):
    x = M + 55 + col * 92
    y = top - 30 - row * 110
    p.circle(x, y, 10, 1)
    p.text(x - (3 if n < 10 else 6), y - 4, str(n), 10, True)
p.text(M + 40, top - 182, 'Figure 6-1  Cylinder head bolt sequence, front at the left', 10, gray=0.3)
pages.append(p)

p = Page('7  First start')
p.heading('7  First start')
p.para('Prime the oil system before the first start: turn the oil pump with a priming tool until oil comes out of every rocker, and the gauge shows pressure.')
p.para('Fill the coolant and oil, check for leaks, then start the engine and hold a fast idle for the first minutes. Watch the oil pressure and temperature, and stop at once if either looks wrong.')
p.para('After the first run, let it cool, check the fluids again and look for leaks at every gasket.')
p.y -= 30
p.para(DEMO, 10)
pages.append(p)

# ---------- write the file ----------
objs = []
def add(body):
    objs.append(body)
    return len(objs)

f1 = add(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
f2 = add(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
pages_id = len(objs) + 1 + 2 * len(pages)
page_ids = []
for pg in pages:
    for i in range(1, 1 + len(pages)):
        pass
    num = len(page_ids) + 1
    foot = f'BT 0.45 g /F1 9 Tf {M} 34 Td (Demo engine service manual) Tj ET BT 0.45 g /F1 9 Tf {W - M - 30} 34 Td (Page {num}) Tj ET 0 g'
    data = ('\n'.join(pg.ops + [foot])).encode('latin-1')
    c = add(b'<< /Length %d >>\nstream\n' % len(data) + data + b'\nendstream')
    page_ids.append(add(f'<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 {W} {H}] /Resources << /Font << /F1 {f1} 0 R /F2 {f2} 0 R >> >> /Contents {c} 0 R >>'.encode()))
assert add(f'<< /Type /Pages /Kids [{" ".join(f"{i} 0 R" for i in page_ids)}] /Count {len(page_ids)} >>'.encode()) == pages_id

marked = [(pg.title, page_ids[i]) for i, pg in enumerate(pages) if pg.title]
outlines_id = len(objs) + 1
first = outlines_id + 1
add(f'<< /Type /Outlines /First {first} 0 R /Last {first + len(marked) - 1} 0 R /Count {len(marked)} >>'.encode())
for i, (t, pid) in enumerate(marked):
    me = first + i
    links = (f' /Prev {me - 1} 0 R' if i else '') + (f' /Next {me + 1} 0 R' if i < len(marked) - 1 else '')
    add(f'<< /Title ({esc(t)}) /Parent {outlines_id} 0 R{links} /Dest [{pid} 0 R /Fit] >>'.encode('latin-1'))
cat = add(f'<< /Type /Catalog /Pages {pages_id} 0 R /Outlines {outlines_id} 0 R /PageMode /UseOutlines >>'.encode())
info = add(b'<< /Title (Demo engine service manual) /Producer (ByTheBook demo) >>')

out = bytearray(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
offsets = []
for i, body in enumerate(objs, 1):
    offsets.append(len(out))
    out += f'{i} 0 obj\n'.encode() + body + b'\nendobj\n'
xref = len(out)
out += f'xref\n0 {len(objs) + 1}\n0000000000 65535 f \n'.encode()
for o in offsets:
    out += f'{o:010d} 00000 n \n'.encode()
out += f'trailer\n<< /Size {len(objs) + 1} /Root {cat} 0 R /Info {info} 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode()

dest = pathlib.Path(__file__).resolve().parent.parent / 'src-tauri' / 'demo' / 'manual.pdf'
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_bytes(out)
print(dest, len(out), 'bytes,', len(pages), 'pages')
