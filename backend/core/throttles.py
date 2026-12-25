from rest_framework.throttling import SimpleRateThrottle


class PostOnlyThrottle(SimpleRateThrottle):
    """Limits writes, per user when logged in and per address otherwise."""

    def get_cache_key(self, request, view):
        if request.method != "POST":
            return None
        ident = request.user.pk if request.user.is_authenticated else self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


class LoginThrottle(PostOnlyThrottle):
    scope = "login"


class SignupThrottle(PostOnlyThrottle):
    scope = "signup"


class PostingThrottle(PostOnlyThrottle):
    scope = "post"


class ReplyThrottle(PostOnlyThrottle):
    scope = "reply"
