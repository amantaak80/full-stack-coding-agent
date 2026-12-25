from django.contrib.auth import authenticate, login, logout
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from .auth import CsrfRequired
from .models import FixReport, Issue, Support
from .queries import filter_feed, issues_for
from .serializers import (
    DeclineSerializer,
    FeedQuerySerializer,
    FixCreateSerializer,
    FixReportSerializer,
    IssueCreateSerializer,
    IssueSerializer,
    LoginSerializer,
    MeSerializer,
    ReplySerializer,
    SignupSerializer,
    SupportSerializer,
)
from .services import decide_fix, report_fix
from .throttles import LoginThrottle, PostingThrottle, ReplyThrottle, SignupThrottle


def paginated(request: Request, queryset, serializer_class) -> Response:
    paginator = PageNumberPagination()
    page = paginator.paginate_queryset(queryset, request)
    return paginator.get_paginated_response(serializer_class(page, many=True).data)


def page_of(serializer_class, name: str):
    return inline_serializer(
        name,
        {
            "count": serializers.IntegerField(),
            "next": serializers.CharField(allow_null=True),
            "previous": serializers.CharField(allow_null=True),
            "results": serializer_class(many=True),
        },
    )


def parsed(serializer_class, data) -> dict:
    serializer = serializer_class(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


@extend_schema(responses=inline_serializer("Health", {"status": serializers.CharField()}))
@api_view(["GET"])
def health(request: Request) -> Response:
    return Response({"status": "ok"})


@extend_schema(responses=MeSerializer)
@api_view(["GET"])
@permission_classes([AllowAny])
def me(request: Request) -> Response:
    get_token(request._request)  # sets the CSRF cookie the client sends back on writes
    user = request.user if request.user.is_authenticated else None
    return Response(MeSerializer({"user": user}).data)


@extend_schema(request=SignupSerializer, responses={201: MeSerializer})
@api_view(["POST"])
@permission_classes([CsrfRequired])
@throttle_classes([SignupThrottle])
def signup(request: Request) -> Response:
    serializer = SignupSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = serializer.save()
    login(request._request, user, backend="core.auth.DemoAwareBackend")
    return Response(MeSerializer({"user": user}).data, status=201)


@extend_schema(request=LoginSerializer, responses=MeSerializer)
@api_view(["POST"])
@permission_classes([CsrfRequired])
@throttle_classes([LoginThrottle])
def log_in(request: Request) -> Response:
    user = authenticate(request._request, **parsed(LoginSerializer, request.data))
    if user is None:
        raise ValidationError({"non_field_errors": ["Wrong username or password."]})
    login(request._request, user)
    return Response(MeSerializer({"user": user}).data)


@extend_schema(request=None, responses={204: None})
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def log_out(request: Request) -> Response:
    logout(request._request)
    return Response(status=204)


@extend_schema(
    methods=["GET"],
    operation_id="issues_list",
    parameters=[FeedQuerySerializer],
    responses=page_of(IssueSerializer, "IssuePage"),
)
@extend_schema(methods=["POST"], request={"multipart/form-data": IssueCreateSerializer}, responses={201: IssueSerializer})
@api_view(["GET", "POST"])
@throttle_classes([PostingThrottle])
def issue_list(request: Request) -> Response:
    if request.method == "POST":
        serializer = IssueCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        created = serializer.save(owner=request.user)
        return Response(IssueSerializer(issues_for(request.user).get(pk=created.pk)).data, status=201)
    filters = parsed(FeedQuerySerializer, request.query_params.dict())
    return paginated(request, filter_feed(issues_for(request.user), **filters), IssueSerializer)


@extend_schema(responses=IssueSerializer)
@api_view(["GET"])
def issue_detail(request: Request, pk: int) -> Response:
    return Response(IssueSerializer(get_object_or_404(issues_for(request.user), pk=pk)).data)


@extend_schema(request=None, responses={200: SupportSerializer})
@api_view(["PUT", "DELETE"])
def support(request: Request, pk: int) -> Response:
    issue = get_object_or_404(Issue, pk=pk)
    if request.method == "PUT":
        Support.objects.get_or_create(issue=issue, user=request.user)
    else:
        Support.objects.filter(issue=issue, user=request.user).delete()
    state = {"support_count": issue.supports.count(), "supported_by_me": request.method == "PUT"}
    return Response(SupportSerializer(state).data)


@extend_schema(methods=["GET"], responses=page_of(ReplySerializer, "ReplyPage"))
@extend_schema(methods=["POST"], request=ReplySerializer, responses={201: ReplySerializer})
@api_view(["GET", "POST"])
@throttle_classes([ReplyThrottle])
def replies(request: Request, pk: int) -> Response:
    issue = get_object_or_404(Issue, pk=pk)
    if request.method == "POST":
        serializer = ReplySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(issue=issue, author=request.user)
        return Response(serializer.data, status=201)
    return paginated(request, issue.replies.select_related("author"), ReplySerializer)


@extend_schema(methods=["GET"], responses=page_of(FixReportSerializer, "FixReportPage"))
@extend_schema(methods=["POST"], request={"multipart/form-data": FixCreateSerializer}, responses={201: FixReportSerializer})
@api_view(["GET", "POST"])
@throttle_classes([PostingThrottle])
def fixes(request: Request, pk: int) -> Response:
    issue = get_object_or_404(Issue, pk=pk)
    if request.method == "POST":
        data = parsed(FixCreateSerializer, request.data)
        fix = report_fix(issue, request.user, data["photo"], data["note"])
        return Response(FixReportSerializer(fix).data, status=201)
    return paginated(request, issue.fixes.select_related("reporter"), FixReportSerializer)


def _fix(pk: int) -> FixReport:
    return get_object_or_404(FixReport.objects.select_related("issue", "reporter"), pk=pk)


@extend_schema(request=None, responses=FixReportSerializer)
@api_view(["POST"])
def approve_fix(request: Request, pk: int) -> Response:
    return Response(FixReportSerializer(decide_fix(_fix(pk), request.user, approve=True)).data)


@extend_schema(request=DeclineSerializer, responses=FixReportSerializer)
@api_view(["POST"])
def decline_fix(request: Request, pk: int) -> Response:
    fix = _fix(pk)
    reason = parsed(DeclineSerializer, request.data)["reason"]
    return Response(FixReportSerializer(decide_fix(fix, request.user, approve=False, reason=reason)).data)
