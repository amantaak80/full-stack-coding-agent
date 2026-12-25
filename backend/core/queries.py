from django.db.models import Case, Count, Exists, IntegerField, OuterRef, Q, QuerySet, Subquery, Value, When
from django.db.models.functions import Coalesce

from .models import Issue, Reply, Status, Support


def issues_for(user) -> QuerySet[Issue]:
    """Issues with everything a card shows, in a fixed number of queries."""
    replies = (
        Reply.objects.filter(issue=OuterRef("pk")).order_by().values("issue").annotate(n=Count("pk")).values("n")
    )
    # Both counts are subqueries: they run for the rows on the page only, and "Newest" can use its index.
    supports = (
        Support.objects.filter(issue=OuterRef("pk")).order_by().values("issue").annotate(n=Count("pk")).values("n")
    )
    mine = Support.objects.filter(issue=OuterRef("pk"), user_id=user.pk)
    return Issue.objects.select_related("owner").annotate(
        support_count=Coalesce(Subquery(supports), 0),
        reply_count=Coalesce(Subquery(replies), 0),
        supported_by_me=Exists(mine),
    )


def filter_feed(issues: QuerySet[Issue], *, sort: str, status: str, category: str, q: str) -> QuerySet[Issue]:
    if status:
        issues = issues.filter(status=status)
    if category:
        issues = issues.filter(category=category)
    # Every word must appear somewhere. At much larger sizes this is the place for full-text search.
    for word in q.split():
        issues = issues.filter(
            Q(title__icontains=word) | Q(description__icontains=word) | Q(location__icontains=word)
        )
    if sort == "new":
        return issues.order_by("-created_at", "-id")
    rank = Case(
        When(status=Status.OPEN, then=Value(0)),
        When(status=Status.WAITING, then=Value(1)),
        default=Value(2),
        output_field=IntegerField(),
    )
    return issues.order_by(rank, "-support_count", "-created_at", "-id")
