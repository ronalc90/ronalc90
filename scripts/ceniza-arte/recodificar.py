# Recodificación de las capas de material (wow.md §8.1, T1.13). Mismo procedimiento que recod.py (PIL, WebP, method 6),
# ampliado a «det» (luma de alto paso, media 128) + «alt» (altura normalizada p0,5–p99,5) y máscaras de calca.
# Uso: python3 -I recod_mat.py <carpeta de originales> <carpeta de salida> <normal de referencia sand_01_nor_gl_1k.jpg>
import sys, os, io, zipfile, hashlib, json
import numpy as np
from PIL import Image, ImageFilter

D, O, REF = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(O, exist_ok=True)

def guardar(im, nombre, **kw):
    p = os.path.join(O, nombre); im.save(p, 'WEBP', method=6, **kw)
    return os.path.getsize(p), hashlib.sha256(open(p, 'rb').read()).hexdigest()

def abrir(nombre, miembro=None):
    if miembro:
        with zipfile.ZipFile(os.path.join(D, nombre)) as z: return Image.open(io.BytesIO(z.read(miembro)))
    return Image.open(os.path.join(D, nombre))

def gris01(im):
    a = np.asarray(im)
    if a.dtype == np.uint16 or im.mode.startswith('I'):
        a = np.asarray(im, dtype=np.float64); a = a / (65535.0 if a.max() > 255 else 255.0)
    else:
        a = np.asarray(im.convert('L'), dtype=np.float64) / 255.0
    if a.ndim == 3: a = a[..., :3].mean(axis=2)
    return a

def a_im(a01, res):
    im = Image.fromarray(np.clip(a01 * 255 + 0.5, 0, 255).astype(np.uint8), 'L')
    return im.resize((res, res), Image.LANCZOS)

def det(nombre, res, miembro=None):
    im = abrir(nombre, miembro).convert('L').resize((res, res), Image.LANCZOS)
    A = np.asarray(im, np.float64) + 1; B = np.asarray(im.filter(ImageFilter.GaussianBlur(res / 16)), np.float64) + 1
    return Image.fromarray(np.clip(A / B * 128, 0, 255).astype(np.uint8))

def alt(nombre, res, miembro=None):
    h = gris01(abrir(nombre, miembro)); lo, hi = np.percentile(h, 0.5), np.percentile(h, 99.5)
    return a_im(np.clip((h - lo) / max(hi - lo, 1e-6), 0, 1), res)

def sobel_std(im_alt, s):
    # Normal derivada por Sobel a 512 (como hará el juego), canales x, y en 0–255: desviación típica media.
    h = np.asarray(im_alt.resize((512, 512), Image.LANCZOS), np.float64) / 255.0
    p = np.pad(h, 1, mode='wrap')
    gx = (p[:-2, 2:] + 2 * p[1:-1, 2:] + p[2:, 2:] - p[:-2, :-2] - 2 * p[1:-1, :-2] - p[2:, :-2]) / 8
    gy = (p[2:, :-2] + 2 * p[2:, 1:-1] + p[2:, 2:] - p[:-2, :-2] - 2 * p[:-2, 1:-1] - p[:-2, 2:]) / 8
    n = np.dstack([-gx * s, -gy * s, np.ones_like(gx)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    c = (n[..., :2] * 0.5 + 0.5) * 255
    return float((c[..., 0].std() + c[..., 1].std()) / 2)

# Calibración de s: la normal derivada de la altura de sand_01 debe dar la misma desviación que su normal real (§8).
ref = np.asarray(Image.open(REF).convert('RGB').resize((512, 512), Image.LANCZOS), np.float64)
std_ref = float((ref[..., 0].std() + ref[..., 1].std()) / 2)
alt_arena = alt('sand_01_disp_1k.png', 512)
lo, hi = 1.0, 400.0
for _ in range(40):
    m = (lo + hi) / 2
    if sobel_std(alt_arena, m) < std_ref: lo = m
    else: hi = m
S = (lo + hi) / 2
print('referencia sand_01 nor_gl', round(std_ref, 1), 's calibrada', round(S, 1))

CAPAS = [  # clave, diffuse, disp, res det, res alt, miembro zip det, miembro zip alt
    ('metal_plate', 'metal_plate_diff_1k.jpg', 'metal_plate_disp_1k.png', 512, 512),
    ('rusty_painted_metal', 'rusty_painted_metal_diff_1k.jpg', 'rusty_painted_metal_disp_1k.png', 512, 512),
    ('corrugated_iron_02', 'corrugated_iron_02_diff_1k.jpg', 'corrugated_iron_02_disp_1k.png', 512, 512),
    ('blue_metal_plate', 'blue_metal_plate_diff_1k.jpg', 'blue_metal_plate_disp_1k.png', 512, 512),
    ('painted_metal_shutter', 'painted_metal_shutter_diff_1k.jpg', 'painted_metal_shutter_disp_1k.png', 512, 512),
    ('concrete_wall_008', 'concrete_wall_008_diff_1k.jpg', 'concrete_wall_008_disp_1k.png', 512, 512),
    ('snow_02', 'snow_02_diff_1k.jpg', 'snow_02_disp_1k.png', 512, 512),
    ('brown_leather', 'brown_leather_albedo_1k.jpg', 'brown_leather_disp_1k.png', 512, 512),
    ('dry_mud_field_001', 'dry_mud_field_001_diff_1k.jpg', 'dry_mud_field_001_disp_1k.png', 512, 512),
    ('worn_concrete_floor', 'worn_concrete_floor_diff_1k.jpg', 'worn_concrete_floor_disp_1k.png', 1024, 512),
    ('dirty_carpet', 'dirty_carpet_diff_1k.jpg', 'dirty_carpet_disp_1k.png', 1024, 512),
    ('sand_01', 'sand_01_diff_1k.jpg', 'sand_01_disp_1k.png', 1024, 1024),
    ('Ice003', ('Ice003_1K-JPG.zip', 'Ice003_1K-JPG_Color.jpg'), ('Ice003_1K-JPG.zip', 'Ice003_1K-JPG_Displacement.jpg'), 1024, 1024),
]
res = {}
for clave, fd, fa, rd, ra in CAPAS:
    a1, a2 = (fd, None) if isinstance(fd, str) else fd
    b1, b2 = (fa, None) if isinstance(fa, str) else fa
    im_d = det(a1, rd, a2); im_a = alt(b1, ra, b2)
    qd = 72 if rd == 1024 else 78
    td, hd = guardar(im_d, f'{clave}_det_{rd}.webp', quality=qd)
    ta, ha = guardar(im_a, f'{clave}_alt_{ra}.webp', quality=85)
    dd = np.asarray(im_d, np.float64)
    res[clave] = dict(det=[f'{clave}_det_{rd}.webp', td, hd, qd], alt=[f'{clave}_alt_{ra}.webp', ta, ha, 85],
                      det_media=round(float(dd.mean()), 1), det_std=round(float(dd.std()), 1),
                      normal_std=round(sobel_std(im_a, S), 1))
    print(clave, res[clave])

MASCARAS = [  # clave, zip, miembro, invertir
    ('Scratches005', 'Scratches005_1K-JPG.zip', 'Scratches005_1K-JPG_Opacity.jpg', False),
    ('Fingerprints004', 'Fingerprints004_1K-JPG.zip', 'Fingerprints004_1K-JPG_Opacity.jpg', False),
    ('Leaking003', 'Leaking003_1K-JPG.zip', 'Leaking003_1K-JPG_Opacity.jpg', False),
    ('Leaking012A', 'Leaking012A_1K-JPG.zip', 'Leaking012A_1K-JPG_Color.jpg', True),
]
for clave, z, mbr, inv in MASCARAS:
    g = gris01(abrir(z, mbr))
    if inv:   # mancha = lo oscuro del color, normalizado
        lo, hi = np.percentile(g, 1), np.percentile(g, 99); g = 1 - np.clip((g - lo) / max(hi - lo, 1e-6), 0, 1)
    im = a_im(g, 512)
    t, h = guardar(im, f'{clave}_mask_512.webp', quality=75)
    a = np.asarray(im, np.float64)
    res[clave] = dict(mask=[f'{clave}_mask_512.webp', t, h, 75], media=round(float(a.mean()), 1), cobertura=round(float((a > 64).mean()), 3))
    print(clave, res[clave])

json.dump(dict(s=S, ref=std_ref, capas=res), open(os.path.join(O, 'medidas.json'), 'w'), indent=1)
print('total bytes', sum(v[k][1] for v in res.values() for k in ('det', 'alt', 'mask') if k in v))
