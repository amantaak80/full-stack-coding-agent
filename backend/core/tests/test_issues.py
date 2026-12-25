from unittest.mock import patch

from django.contrib.auth.models import AnonymousUser
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.throttling import SimpleRateThrottle

from core.models import Issue, Reply, Support
from core.queries import filter_feed, issues_for

from .base import Base, image_file

NEW = {"title": "No water", "description": "Since Monday", "category": "water", "location": "Lake View"}


class FeedTests(Base):
    def titles(self, query=""):
        return [i["title"] for i in self.client.get(f"/api/issues/{query}").json()["results"]]

    def setUp(self):
        super().setUp()
        self.owner = self.user()
        self.old = self.issue(self.owner, title="Old popular")
        self.resolved = self.issue(self.owner, title="Resolved popular", status="resolved")
        self.new = self.issue(self.owner, title="New quiet", category="water", location="Lake View")
        for issue in (self.old, self.resolved):
            Support.objects.create(issue=issue, user=self.owner)
        Support.objects.create(issue=self.resolved, user=self.user("ravi"))

    def test_default_puts_most_supported_open_first_and_new_sorts_by_date(self):
        self.assertEqual(self.titles(), ["Old popular", "New quiet", "Resolved popular"])
        self.assertEqual(self.titles("?sort=new"), ["New quiet", "Resolved popular", "Old popular"])

    def test_filters_and_search(self):
        self.assertEqual(self.titles("?status=resolved"), ["Resolved popular"])
        self.assertEqual(self.titles("?category=water"), ["New quiet"])
        self.assertEqual(self.titles("?q=lake+quiet"), ["New quiet"])
        self.assertEqual(self.titles("?q=nothing"), [])
        self.assertEqual(self.client.get("/api/issues/?status=bogus").status_code, 400)

    def test_counts_are_not_inflated_by_joins(self):
        for n in range(3):
            Reply.objects.create(issue=self.resolved, author=self.owner, body=str(n))
        self.login_as(self.owner)
        data = self.client.get(f"/api/issues/{self.resolved.pk}/").json()
        self.assertEqual((data["support_count"], data["reply_count"], data["supported_by_me"]), (2, 3, True))

    def test_support_is_counted_without_grouping_the_whole_feed(self):
        issues = filter_feed(issues_for(AnonymousUser()), sort="new", status="", category="", q="")
        plan = issues[:12].explain()
        self.assertIn("issue_newest", plan)
        self.assertNotIn("TEMP B-TREE", plan)
        with CaptureQueriesContext(connection) as queries:
            self.client.get("/api/issues/?sort=new")
        count = queries.captured_queries[0]["sql"]
        self.assertIn("COUNT(*)", count)
        self.assertNotIn("core_support", count)

    def test_feed_is_paged_with_a_fixed_number_of_queries(self):
        with CaptureQueriesContext(connection) as few:
            self.titles()
        for n in range(20):
            self.issue(self.owner, title=str(n))
        with CaptureQueriesContext(connection) as many:
            self.assertEqual(len(self.titles()), 12)
        self.assertEqual(len(few), len(many))


class WriteTests(Base):
    def setUp(self):
        super().setUp()
        self.owner = self.user()

    def test_anonymous_can_read_but_every_write_asks_to_log_in(self):
        issue = self.issue(self.owner)
        for path in (f"/api/issues/{issue.pk}/", f"/api/issues/{issue.pk}/replies/", f"/api/issues/{issue.pk}/fixes/"):
            self.assertEqual(self.client.get(path).status_code, 200)
        writes = [
            self.client.post("/api/issues/", NEW),
            self.client.put(f"/api/issues/{issue.pk}/support/"),
            self.client.delete(f"/api/issues/{issue.pk}/support/"),
            self.client.post(f"/api/issues/{issue.pk}/replies/", {"body": "hi"}),
            self.client.post(f"/api/issues/{issue.pk}/fixes/", {"photo": image_file()}, format="multipart"),
            self.client.post("/api/fixes/1/approve/"),
            self.client.post("/api/fixes/1/decline/", {"reason": "no"}),
        ]
        self.assertEqual([r.status_code for r in writes], [401] * len(writes))

    def test_post_with_and_without_photo(self):
        self.login_as(self.owner)
        plain = self.client.post("/api/issues/", NEW, format="multipart")
        self.assertEqual(plain.status_code, 201)
        self.assertIsNone(plain.json()["photo_url"])
        with_photo = self.client.post("/api/issues/", {**NEW, "photo": image_file()}, format="multipart")
        self.assertTrue(with_photo.json()["photo_url"].startswith("/media/photos/"))

    def test_very_thin_photos_are_accepted(self):
        self.login_as(self.user("thin"))
        for size in ((4000, 1), (1, 4000), (7000, 2)):
            reply = self.client.post("/api/issues/", {**NEW, "photo": image_file(size=size)}, format="multipart")
            self.assertEqual(reply.status_code, 201, (size, reply.content))

    def test_post_requires_fields(self):
        self.login_as(self.owner)
        response = self.client.post("/api/issues/", {"title": ""}, format="multipart")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), {"title", "description", "category", "location"})

    def test_support_counts_once_and_can_be_taken_back(self):
        url = f"/api/issues/{self.issue(self.owner).pk}/support/"
        self.login_as(self.owner)
        self.client.put(url)
        self.assertEqual(self.client.put(url).json(), {"support_count": 1, "supported_by_me": True})
        self.assertEqual(self.client.delete(url).json(), {"support_count": 0, "supported_by_me": False})
        self.assertEqual(self.client.delete(url).status_code, 200)

    def test_reply(self):
        issue = self.issue(self.owner)
        self.login_as(self.user("ravi", role="public_servant"))
        url = f"/api/issues/{issue.pk}/replies/"
        self.assertEqual(self.client.post(url, {"body": "On it"}).status_code, 201)
        self.assertEqual(self.client.post(url, {"body": "  "}).status_code, 400)
        self.assertEqual(self.client.get(url).json()["results"][0]["author"]["role"], "public_servant")

    def test_posting_and_replying_are_throttled(self):
        issue = self.issue(self.owner)
        self.login_as(self.owner)
        with patch.dict(SimpleRateThrottle.THROTTLE_RATES, {"post": "1/min", "reply": "1/min"}):
            posts = [self.client.post("/api/issues/", NEW, format="multipart").status_code for _ in range(2)]
            url = f"/api/issues/{issue.pk}/replies/"
            replies = [self.client.post(url, {"body": "hi"}).status_code for _ in range(2)]
            self.assertEqual(self.client.get(url).status_code, 200)  # reading is not limited
        self.assertEqual((posts, replies), ([201, 429], [201, 429]))
        self.assertEqual(Issue.objects.count(), 2)
