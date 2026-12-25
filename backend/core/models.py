import uuid

from django.contrib.auth.models import AbstractUser
from django.db import models


class Role(models.TextChoices):
    RESIDENT = "resident", "Resident"
    PARTY = "party", "Local party"
    PUBLIC_SERVANT = "public_servant", "Government / public servant"


class Category(models.TextChoices):
    ROADS = "roads", "Roads"
    WATER = "water", "Water"
    ELECTRICITY = "electricity", "Electricity"
    WASTE = "waste", "Waste"
    SAFETY = "safety", "Safety"
    OTHER = "other", "Other"


class Status(models.TextChoices):
    OPEN = "open", "Open"
    WAITING = "waiting", "Waiting for the owner"
    RESOLVED = "resolved", "Resolved"


class Decision(models.TextChoices):
    PENDING = "pending", "Pending"
    APPROVED = "approved", "Approved"
    DECLINED = "declined", "Declined"


def photo_path(_instance, _filename: str) -> str:
    """Random names: the uploaded filename is never used."""
    return f"photos/{uuid.uuid4().hex}.jpg"


class User(AbstractUser):
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.RESIDENT)
    is_demo = models.BooleanField(default=False)


class Issue(models.Model):
    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name="issues")
    title = models.CharField(max_length=120)
    description = models.TextField(max_length=4000)
    category = models.CharField(max_length=20, choices=Category.choices)
    location = models.CharField(max_length=160)
    photo = models.ImageField(upload_to=photo_path, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["-created_at", "-id"], name="issue_newest")]


class Support(models.Model):
    issue = models.ForeignKey(Issue, on_delete=models.CASCADE, related_name="supports")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="supports")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["issue", "user"], name="one_support_each")]


class Reply(models.Model):
    issue = models.ForeignKey(Issue, on_delete=models.CASCADE, related_name="replies")
    author = models.ForeignKey(User, on_delete=models.CASCADE, related_name="replies")
    body = models.TextField(max_length=2000)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]


class FixReport(models.Model):
    issue = models.ForeignKey(Issue, on_delete=models.CASCADE, related_name="fixes")
    reporter = models.ForeignKey(User, on_delete=models.CASCADE, related_name="fix_reports")
    photo = models.ImageField(upload_to=photo_path)
    note = models.CharField(max_length=500, blank=True)
    decision = models.CharField(max_length=10, choices=Decision.choices, default=Decision.PENDING)
    reason = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["issue"], condition=models.Q(decision="pending"), name="one_pending_fix"
            )
        ]
