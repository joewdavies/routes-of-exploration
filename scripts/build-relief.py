"""
Turns Natural Earth's "Gray Earth with shaded relief and ocean bottom" (public domain) into the picture behind the
relief map. Land and sea are each brought to the same middle grey, because the map adds their colours itself: lighter
than that means higher or shallower. Run by hand (needs pillow and numpy); the output is committed.

  python scripts/build-relief.py GRAY_LR_SR_OB.tif
"""
import sys
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
SEA, LAND, SHORE = 88, 152, 126

grey = np.asarray(Image.open(sys.argv[1]).convert('L').resize((6000, 3000), Image.LANCZOS), dtype=np.float32)
levelled = np.where(grey > SHORE, 128 + (grey - LAND) * 1.3, 128 + (grey - SEA) * 3.2)
Image.fromarray(np.clip(levelled, 0, 255).astype(np.uint8)).save('public/data/relief.webp', quality=62, method=6)
