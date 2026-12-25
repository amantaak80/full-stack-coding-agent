"""Status changes. Each one is a conditional update, so two requests cannot both win."""

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, PermissionDenied

from .models import Decision, FixReport, Issue, Status


class Conflict(APIException):
    status_code = 409
    default_detail = "This has changed. Reload the page."
    default_code = "conflict"


@transaction.atomic
def report_fix(issue: Issue, reporter, photo, note: str) -> FixReport:
    if not Issue.objects.filter(pk=issue.pk, status=Status.OPEN).update(status=Status.WAITING):
        raise Conflict("This issue is not open, so it cannot take a new fix report.")
    return FixReport.objects.create(issue=issue, reporter=reporter, photo=photo, note=note)


@transaction.atomic
def decide_fix(fix: FixReport, user, approve: bool, reason: str = "") -> FixReport:
    if fix.issue.owner_id != user.pk:
        raise PermissionDenied("Only the person who posted the issue can decide this.")
    updated = FixReport.objects.filter(pk=fix.pk, decision=Decision.PENDING).update(
        decision=Decision.APPROVED if approve else Decision.DECLINED,
        reason=reason,
        decided_at=timezone.now(),
    )
    if not updated:
        raise Conflict("This fix report has already been decided.")
    Issue.objects.filter(pk=fix.issue_id).update(status=Status.RESOLVED if approve else Status.OPEN)
    fix.refresh_from_db()
    return fix
