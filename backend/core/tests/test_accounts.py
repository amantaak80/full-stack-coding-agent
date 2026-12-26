from io import StringIO
from unittest.mock import patch

from django.core.management import CommandError, call_command
from django.test import override_settings
from rest_framework.test import APIClient
from rest_framework.throttling import SimpleRateThrottle

from core.models import Issue, Role, User

from .base import PASSWORD, Base

SIGNUP = {"username": "ravi", "password": PASSWORD, "role": "party"}


class AccountTests(Base):
    def test_sign_up_log_out_log_in(self):
        response = self.client.post("/api/auth/signup/", SIGNUP)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.client.get("/api/auth/me/").json()["user"]["role"], "party")
        self.assertEqual(self.client.post("/api/auth/logout/").status_code, 204)
        self.assertIsNone(self.client.get("/api/auth/me/").json()["user"])
        login = {"username": "ravi", "password": PASSWORD}
        self.assertEqual(self.client.post("/api/auth/login/", login).status_code, 200)

    def test_sign_up_ignores_privileged_fields(self):
        self.client.post("/api/auth/signup/", {**SIGNUP, "is_staff": True, "is_demo": True, "is_superuser": True})
        user = User.objects.get(username="ravi")
        self.assertEqual((user.is_staff, user.is_demo, user.is_superuser), (False, False, False))

    def test_sign_up_rejects_weak_password_and_taken_name(self):
        self.user("Ravi")
        response = self.client.post("/api/auth/signup/", {**SIGNUP, "password": "password"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("username", response.json())
        response = self.client.post("/api/auth/signup/", {**SIGNUP, "username": "new", "password": "password"})
        self.assertIn("password", response.json())

    def test_wrong_password_is_refused(self):
        self.user()
        response = self.client.post("/api/auth/login/", {"username": "asha", "password": "nope"})
        self.assertEqual(response.status_code, 400)

    def test_log_in_and_sign_up_need_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        self.assertEqual(client.post("/api/auth/signup/", SIGNUP).status_code, 403)
        self.assertEqual(client.post("/api/auth/login/", SIGNUP).status_code, 403)
        client.get("/api/auth/me/")
        token = client.cookies["csrftoken"].value
        response = client.post("/api/auth/signup/", SIGNUP, HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 201)

    def test_log_in_is_throttled_even_with_a_spoofed_address(self):
        with patch.dict(SimpleRateThrottle.THROTTLE_RATES, {"login": "2/min"}):
            codes = [
                self.client.post(
                    "/api/auth/login/", {"username": "x", "password": "y"}, HTTP_X_FORWARDED_FOR=f"10.0.0.{n}"
                ).status_code
                for n in range(3)
            ]
        self.assertEqual(codes, [400, 400, 429])

    def test_user_made_outside_sign_up_can_post_and_appears_in_feed(self):
        admin = User.objects.create_superuser("root", password=PASSWORD)
        self.issue(admin)
        self.assertEqual(self.client.get("/api/issues/").json()["results"][0]["owner"]["role"], Role.RESIDENT)

    def test_a_write_from_a_page_that_shows_another_account_is_refused(self):
        first, second = self.user("asha"), self.user("ravi")
        issue = self.issue(first)
        self.login_as(second)  # in another tab, while this page still shows asha
        url = f"/api/issues/{issue.pk}/replies/"
        response = self.client.post(url, {"body": "Mine"}, HTTP_X_SHOWN_USER=str(first.pk))
        self.assertEqual(response.status_code, 403)
        self.assertIn("logged in as ravi", response.json()["detail"])
        self.assertEqual(issue.replies.count(), 0)
        self.assertEqual(self.client.get(url, HTTP_X_SHOWN_USER=str(first.pk)).status_code, 200)
        self.assertEqual(self.client.post(url, {"body": "Mine"}, HTTP_X_SHOWN_USER=str(second.pk)).status_code, 201)


class SeedTests(Base):
    @override_settings(DEBUG=True)
    def test_seed_creates_each_role_and_runs_twice(self):
        call_command("seed", stdout=StringIO())
        count = Issue.objects.count()
        call_command("seed", stdout=StringIO())
        self.assertEqual(Issue.objects.count(), count)
        self.assertEqual(set(User.objects.values_list("role", flat=True)), set(Role.values))
        self.assertEqual(set(Issue.objects.values_list("status", flat=True)), {"open", "waiting", "resolved"})

    @override_settings(DEBUG=False)
    def test_seed_refuses_outside_development(self):
        with self.assertRaises(CommandError):
            call_command("seed")

    def test_demo_login_and_existing_session_only_work_in_development(self):
        self.user("demo", is_demo=True)
        credentials = {"username": "demo", "password": PASSWORD}
        with self.settings(DEBUG=True):
            self.assertEqual(self.client.post("/api/auth/login/", credentials).status_code, 200)
            self.assertIsNotNone(self.client.get("/api/auth/me/").json()["user"])
        with self.settings(DEBUG=False):
            self.assertIsNone(self.client.get("/api/auth/me/").json()["user"])
            self.assertEqual(self.client.post("/api/auth/login/", credentials).status_code, 400)
