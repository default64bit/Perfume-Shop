# PROTOTYPE (throwaway): generates Peyda icon candidates + a context sheet. Not production code.
import base64, io, sys
from PIL import Image, ImageDraw, ImageOps, ImageChops
SRC, OUT = sys.argv[1], sys.argv[2]
CREAM, INK = (246, 240, 233), (17, 17, 17)
src = Image.open(SRC).convert("L")
ink = src.point(lambda v: 0 if v > 200 else (255 if v < 60 else int((200 - v) / 140 * 255)))  # alpha of the black art

def art(box, mask_circle=None):
    a = ink.crop(box)
    if mask_circle:
        m = Image.new("L", a.size, 0); w, h = a.size; r = mask_circle
        ImageDraw.Draw(m).ellipse((w/2-r, h/2-r, w/2+r, h/2+r), fill=255); a = ImageChops.multiply(a, m)
    return a.crop(a.getbbox())

ART = {
    "full": art((240, 290, 1700, 1765)),
    "bottle": art((470, 330, 1300, 1720)),
    "window": art((560, 780, 1180, 1660)),
    "star": art((745, 830, 1005, 1090), mask_circle=112),
    "sparkle": art((300, 1050, 480, 1360)),
}

def tile(alpha, size, fg, bg, fill=0.8, radius=0.22, shape="round"):
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    if bg is not None:
        m = Image.new("L", (size, size), 0); d = ImageDraw.Draw(m)
        if shape == "round": d.rounded_rectangle((0, 0, size-1, size-1), radius=int(size*radius), fill=255)
        else: d.rectangle((0, 0, size, size), fill=255)
        im.paste(Image.new("RGBA", (size, size), bg + (255,)), (0, 0), m)
    a = alpha.copy(); a.thumbnail((int(size*fill), int(size*fill)), Image.LANCZOS)
    layer = Image.new("RGBA", a.size, fg + (255,)); layer.putalpha(a)
    im.alpha_composite(layer, ((size - a.width)//2, (size - a.height)//2))
    return im

VARIANTS = {
  "A": dict(name="Full art everywhere (cream)", big=("full", INK, CREAM), fav=("full", INK, CREAM), badge="sparkle"),
  "B": dict(name="Full art + star favicon (cream)", big=("full", INK, CREAM), fav=("star", INK, CREAM), badge="star"),
  "C": dict(name="Inverted full art + sparkle favicon (dark)", big=("full", CREAM, INK), fav=("sparkle", CREAM, INK), badge="sparkle"),
  "D": dict(name="Star mark only (cream)", big=("star", INK, CREAM), fav=("star", INK, CREAM), badge="star"),
}

def uri(im):
    b = io.BytesIO(); im.save(b, "PNG", optimize=True); return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()

data = {}
for k, v in VARIANTS.items():
    a, fg, bg = v["big"]; fa, ffg, fbg = v["fav"]
    imgs = {
      "any512": tile(ART[a], 512, fg, bg, fill=0.82),
      "any192": tile(ART[a], 192, fg, bg, fill=0.82),
      "mask512": tile(ART[a], 512, fg, bg, fill=0.62, shape="square"),   # art inside the 80% safe circle
      "apple180": tile(ART[a], 180, fg, bg, fill=0.78, shape="square"),
      "fav16": tile(ART[fa], 16, ffg, fbg, fill=0.9, radius=0.2),
      "fav32": tile(ART[fa], 32, ffg, fbg, fill=0.86, radius=0.2),
      "fav48": tile(ART[fa], 48, ffg, fbg, fill=0.84, radius=0.2),
      "badge96": tile(ART[v["badge"]], 96, (255, 255, 255), None, fill=0.86),
    }
    for n, im in imgs.items(): im.save(f"{OUT}/{k}-{n}.png")
    data[k] = {n: uri(im) for n, im in imgs.items()} | {"name": v["name"]}
old = Image.open("public/logo.webp").convert("RGBA")
import json; open(f"{OUT}/data.json", "w").write(json.dumps({"variants": data, "oldLogo": uri(old)}))
print("ok", list(data))
