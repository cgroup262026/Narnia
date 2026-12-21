"""Generate synthetic local test inputs. Requires Pillow and pillow-heif."""
import sys
from pathlib import Path

import pillow_heif
from PIL import Image

pillow_heif.register_heif_opener()
folder = Path(sys.argv[1])
folder.mkdir(exist_ok=True)
image = Image.new("RGB", (960, 640), "red")
image.paste("blue", (480, 0, 960, 640))
for fmt in ("heif", "avif", "webp", "png", "jpeg"):
    image.save(folder / ("sample." + fmt), format=fmt.upper())
large = image.resize((8064, 6048))
large.save(folder / "large.jpg")
large.save(folder / "large.heic", format="HEIF", quality=60)
exif = Image.Exif()
exif[274] = 6
image.resize((4000, 3000)).save(folder / "rotate.jpg", exif=exif)
