import shutil
import tempfile
from io import BytesIO

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from core.models import Issue, User

PASSWORD = "a-long-test-password-9"


def image_file(fmt="JPEG", size=(40, 30), name="photo.jpg", **save) -> SimpleUploadedFile:
    out = BytesIO()
    Image.new("RGB", size, "red").save(out, fmt, **save)
    return SimpleUploadedFile(name, out.getvalue())


class Base(APITestCase):
    def setUp(self):
        cache.clear()  # throttle counters
        media = tempfile.mkdtemp()
        override = override_settings(MEDIA_ROOT=media)
        override.enable()
        self.addCleanup(override.disable)
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)

    def user(self, name="asha", **extra) -> User:
        return User.objects.create_user(name, password=PASSWORD, **extra)

    def issue(self, owner, **extra) -> Issue:
        fields = {"title": "Pothole", "description": "Deep", "category": "roads", "location": "Station Road"}
        return Issue.objects.create(owner=owner, **{**fields, **extra})

    def login_as(self, user) -> None:
        self.client.force_login(user)
