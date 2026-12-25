import os
from io import BytesIO

from django.conf import settings

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError
from PIL import Image

from core.models import FixReport
from core.uploads import MAX_BYTES

from .base import Base, image_file


class FixTests(Base):
    def setUp(self):
        super().setUp()
        self.owner = self.user()
        self.helper = self.user("ravi")
        self.target = self.issue(self.owner)
        self.url = f"/api/issues/{self.target.pk}/fixes/"

    def report(self, user=None, **data):
        self.login_as(user or self.helper)
        return self.client.post(self.url, {"photo": image_file(), **data}, format="multipart")

    def status(self):
        self.target.refresh_from_db()
        return self.target.status

    def test_a_fix_needs_a_photo(self):
        self.login_as(self.helper)
        response = self.client.post(self.url, {"note": "done"}, format="multipart")
        self.assertEqual(response.status_code, 400)
        self.assertIn("photo", response.json())
        self.assertEqual(self.status(), "open")

    def test_only_one_fix_can_wait(self):
        self.assertEqual(self.report(note="done").status_code, 201)
        self.assertEqual(self.status(), "waiting")
        self.assertEqual(self.report().status_code, 409)
        self.assertEqual(FixReport.objects.count(), 1)
        with self.assertRaises(IntegrityError):
            FixReport.objects.create(issue=self.target, reporter=self.helper, photo="x.jpg")

    def test_owner_approves_and_the_issue_takes_no_more_reports(self):
        fix = self.report().json()["id"]
        self.login_as(self.owner)
        response = self.client.post(f"/api/fixes/{fix}/approve/")
        self.assertEqual(response.json()["decision"], "approved")
        self.assertEqual(self.status(), "resolved")
        self.assertEqual(self.client.post(f"/api/fixes/{fix}/approve/").status_code, 409)
        self.assertEqual(self.report().status_code, 409)

    def test_decline_needs_a_reason_reopens_and_stays_visible(self):
        first = self.report().json()["id"]
        self.login_as(self.owner)
        self.assertEqual(self.client.post(f"/api/fixes/{first}/decline/", {}).status_code, 400)
        self.assertEqual(self.status(), "waiting")
        self.client.post(f"/api/fixes/{first}/decline/", {"reason": "Still broken"})
        self.assertEqual(self.status(), "open")
        self.report()
        self.login_as(self.owner)
        # A stale page still pointing at the first report cannot approve the second.
        self.assertEqual(self.client.post(f"/api/fixes/{first}/approve/").status_code, 409)
        self.assertEqual(self.status(), "waiting")
        history = self.client.get(self.url).json()["results"]
        self.assertEqual([f["decision"] for f in history], ["pending", "declined"])
        self.assertEqual(history[1]["reason"], "Still broken")

    def test_nobody_but_the_owner_can_decide(self):
        fix = self.report().json()["id"]
        for user in (self.helper, self.user("boss", role="public_servant", is_staff=True, is_superuser=True)):
            self.login_as(user)
            self.assertEqual(self.client.post(f"/api/fixes/{fix}/approve/").status_code, 403)
            self.assertEqual(self.client.post(f"/api/fixes/{fix}/decline/", {"reason": "x"}).status_code, 403)
        self.assertEqual(self.status(), "waiting")


class UploadTests(Base):
    def setUp(self):
        super().setUp()
        self.login_as(self.user())

    def post(self, photo):
        data = {"title": "t", "description": "d", "category": "other", "location": "l", "photo": photo}
        return self.client.post("/api/issues/", data, format="multipart")

    def test_bad_uploads_are_explained_on_the_photo_field(self):
        too_big = SimpleUploadedFile("big.jpg", image_file().read() + b"0" * MAX_BYTES)
        cases = [image_file("GIF", name="a.jpg"), SimpleUploadedFile("a.jpg", b"not an image"), too_big]
        for photo in cases:
            response = self.post(photo)
            self.assertEqual(response.status_code, 400)
            self.assertIn("photo", response.json())

    def test_png_and_webp_are_accepted(self):
        for fmt in ("PNG", "WEBP"):
            self.assertEqual(self.post(image_file(fmt)).status_code, 201)

    def test_photo_is_turned_upright_stripped_and_downscaled(self):
        exif = Image.Exif()
        exif[0x0112] = 6  # rotate 90 degrees
        exif[0x010F] = "SecretCam"
        url = self.post(image_file(size=(3200, 800), exif=exif)).json()["photo_url"]
        with open(os.path.join(settings.MEDIA_ROOT, url.removeprefix("/media/")), "rb") as handle:
            image = Image.open(BytesIO(handle.read()))
        self.assertEqual(image.size, (400, 1600))
        self.assertEqual(dict(image.getexif()), {})
