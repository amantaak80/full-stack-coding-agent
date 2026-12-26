from django.conf import settings
from django.contrib.auth.backends import ModelBackend
from drf_spectacular.extensions import OpenApiAuthenticationExtension
from rest_framework.authentication import SessionAuthentication
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import SAFE_METHODS, BasePermission


class DemoAwareBackend(ModelBackend):
    """Demo accounts have a published password, so they only exist in development.

    Django asks this both at login and when it loads the user of an existing session.
    """

    def user_can_authenticate(self, user) -> bool:
        if getattr(user, "is_demo", False) and not settings.DEBUG:
            return False
        return super().user_can_authenticate(user)


class SessionAuth(SessionAuthentication):
    """Anonymous requests get 401, so a client can tell "log in" from "not allowed" (403)."""

    def authenticate(self, request):
        """Refuses a write from a page that still shows another account than the session's.

        The session is shared by every tab, so a tab left open can show the person who was logged in
        before. The client sends the id it shows; the header can only cause a refusal, never a login.
        """
        result = super().authenticate(request)
        shown = request.headers.get("X-Shown-User")
        if result and shown and request.method not in SAFE_METHODS and shown != str(result[0].pk):
            raise PermissionDenied(
                f"This browser is now logged in as {result[0].username}, so nothing was sent. "
                "Check the name at the top before you try again."
            )
        return result

    def authenticate_header(self, request) -> str:
        return "Session"


class CsrfRequired(BasePermission):
    """For log in and sign up: DRF only checks CSRF for users who are already logged in."""

    def has_permission(self, request, view) -> bool:
        SessionAuth().enforce_csrf(request)
        return True


class SessionAuthScheme(OpenApiAuthenticationExtension):
    target_class = "core.auth.SessionAuth"
    name = "cookieAuth"

    def get_security_definition(self, auto_schema):
        return {"type": "apiKey", "in": "cookie", "name": settings.SESSION_COOKIE_NAME}
