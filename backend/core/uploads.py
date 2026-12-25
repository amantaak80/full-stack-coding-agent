"""Check an uploaded photo and re-encode it, which also strips EXIF data such as GPS position."""

from io import BytesIO

from django.core.files.base import ContentFile
from PIL import Image, ImageOps
from rest_framework import serializers

MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 50_000_000
MAX_SIDE = 1600
# MPO is the multi-picture JPEG that many phone cameras write.
FORMATS = ("JPEG", "MPO", "PNG", "WEBP")
NOT_AN_IMAGE = "Upload a JPEG, PNG or WebP image."


def clean_photo(upload) -> ContentFile:
    if upload.size > MAX_BYTES:
        raise serializers.ValidationError("The image is larger than 5 MB.")
    try:
        with Image.open(upload) as image:
            if image.format not in FORMATS:
                raise serializers.ValidationError(NOT_AN_IMAGE)
            if image.width * image.height > MAX_PIXELS:
                raise serializers.ValidationError("The image has too many pixels. Use a smaller one.")
            # Shrink before turning and flattening: each of those copies the whole image.
            # A JPEG can also be decoded at reduced size. `thumbnail` alone asks for a square,
            # which keeps a 4:3 photo at full size, so ask for the photo's own shape first.
            ratio = 2 * MAX_SIDE / max(image.size)
            # Never 0: Pillow divides by these, and a very thin picture rounds down to nothing.
            image.draft(None, (max(1, int(image.width * ratio)), max(1, int(image.height * ratio))))
            # Palette and colour-key images are converted before shrinking, because resizing
            # them would lose the transparency.
            small = image
            if image.mode not in ("RGB", "RGBA", "L", "LA", "CMYK") or "transparency" in image.info:
                small = image.convert("RGBA")
            small.thumbnail((MAX_SIDE, MAX_SIDE))
            upright = ImageOps.exif_transpose(small).convert("RGBA")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
        raise serializers.ValidationError(NOT_AN_IMAGE) from error
    flat = Image.new("RGB", upright.size, "white")
    flat.paste(upright, mask=upright.getchannel("A"))
    out = BytesIO()
    flat.save(out, "JPEG", quality=85)
    return ContentFile(out.getvalue(), name="photo.jpg")
