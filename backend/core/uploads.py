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
            upright = ImageOps.exif_transpose(image).convert("RGBA")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
        raise serializers.ValidationError(NOT_AN_IMAGE) from error
    flat = Image.new("RGB", upright.size, "white")
    flat.paste(upright, mask=upright.getchannel("A"))
    flat.thumbnail((MAX_SIDE, MAX_SIDE))
    out = BytesIO()
    flat.save(out, "JPEG", quality=85)
    return ContentFile(out.getvalue(), name="photo.jpg")
