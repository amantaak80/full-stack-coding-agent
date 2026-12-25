from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .models import Category, FixReport, Issue, Reply, Role, Status, User
from .uploads import clean_photo


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "username", "role"]
        read_only_fields = fields


class MeSerializer(serializers.Serializer):
    user = UserSerializer(allow_null=True)


class SignupSerializer(serializers.Serializer):
    """Only these three fields are read, so sign-up cannot set staff or demo flags."""

    username = serializers.CharField(max_length=30, min_length=3, validators=[User.username_validator])
    password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)
    role = serializers.ChoiceField(choices=Role.choices)

    def validate_username(self, value: str) -> str:
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("That username is taken.")
        return value

    def validate(self, attrs):
        try:
            validate_password(attrs["password"], User(username=attrs["username"]))
        except DjangoValidationError as error:
            raise serializers.ValidationError({"password": error.messages}) from error
        return attrs

    def create(self, validated_data):
        try:
            with transaction.atomic():
                return User.objects.create_user(**validated_data)
        except IntegrityError as error:
            raise serializers.ValidationError({"username": ["That username is taken."]}) from error


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)


class PhotoUrlMixin(serializers.Serializer):
    photo_url = serializers.SerializerMethodField()

    @extend_schema_field({"type": "string", "nullable": True})
    def get_photo_url(self, obj) -> str | None:
        # Relative on purpose: the browser reaches the API through a proxy, on its own host and port.
        return obj.photo.url if obj.photo else None


class IssueSerializer(PhotoUrlMixin, serializers.ModelSerializer):
    owner = UserSerializer(read_only=True)
    support_count = serializers.IntegerField(read_only=True)
    reply_count = serializers.IntegerField(read_only=True)
    supported_by_me = serializers.BooleanField(read_only=True)

    class Meta:
        model = Issue
        fields = [
            "id", "title", "description", "category", "location", "status", "owner",
            "created_at", "photo_url", "support_count", "reply_count", "supported_by_me",
        ]
        read_only_fields = ["id", "title", "description", "category", "location", "status", "created_at"]


class IssueCreateSerializer(serializers.ModelSerializer):
    category = serializers.ChoiceField(choices=Category.choices)
    photo = serializers.FileField(required=False, write_only=True)

    class Meta:
        model = Issue
        fields = ["title", "description", "category", "location", "photo"]

    def validate_photo(self, value):
        return clean_photo(value)


class FeedQuerySerializer(serializers.Serializer):
    sort = serializers.ChoiceField(choices=["top", "new"], required=False, default="top")
    status = serializers.ChoiceField(choices=Status.choices, required=False, default="")
    category = serializers.ChoiceField(choices=Category.choices, required=False, default="")
    q = serializers.CharField(required=False, default="", allow_blank=True, max_length=100)


class SupportSerializer(serializers.Serializer):
    support_count = serializers.IntegerField()
    supported_by_me = serializers.BooleanField()


class ReplySerializer(serializers.ModelSerializer):
    author = UserSerializer(read_only=True)

    class Meta:
        model = Reply
        fields = ["id", "author", "body", "created_at"]
        read_only_fields = ["id", "created_at"]


class FixReportSerializer(PhotoUrlMixin, serializers.ModelSerializer):
    reporter = UserSerializer(read_only=True)

    class Meta:
        model = FixReport
        fields = ["id", "reporter", "photo_url", "note", "decision", "reason", "created_at", "decided_at"]
        read_only_fields = ["id", "note", "decision", "reason", "created_at", "decided_at"]


class FixCreateSerializer(serializers.Serializer):
    photo = serializers.FileField(write_only=True, error_messages={"required": "Add a photo of the result."})
    note = serializers.CharField(required=False, default="", allow_blank=True, max_length=500)

    def validate_photo(self, value):
        return clean_photo(value)


class DeclineSerializer(serializers.Serializer):
    reason = serializers.CharField(
        max_length=500,
        error_messages={"required": "Say why you decline.", "blank": "Say why you decline."},
    )
