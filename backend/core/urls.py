from django.urls import path

from . import views

urlpatterns = [
    path("auth/me/", views.me),
    path("auth/signup/", views.signup),
    path("auth/login/", views.log_in),
    path("auth/logout/", views.log_out),
    path("issues/", views.issue_list),
    path("issues/<int:pk>/", views.issue_detail),
    path("issues/<int:pk>/support/", views.support),
    path("issues/<int:pk>/replies/", views.replies),
    path("issues/<int:pk>/fixes/", views.fixes),
    path("fixes/<int:pk>/approve/", views.approve_fix),
    path("fixes/<int:pk>/decline/", views.decline_fix),
]
