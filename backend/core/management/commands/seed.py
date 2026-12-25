import random
from datetime import timedelta
from io import BytesIO

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageDraw

from core.models import Category, FixReport, Issue, Reply, Role, Support, User
from core.services import decide_fix, report_fix

# Published on purpose: these accounts are refused whenever DEBUG is off.
DEMO_PASSWORD = "demo-pass-2026"

PEOPLE = [
    ("asha", Role.RESIDENT),
    ("ravi", Role.RESIDENT),
    ("meera", Role.RESIDENT),
    ("imran", Role.RESIDENT),
    ("greenward_party", Role.PARTY),
    ("ward_officer", Role.PUBLIC_SERVANT),
]
SKY, ROAD, GRASS = "#cfe3f0", "#6b7078", "#9bbf85"


def scene(kind: str, fixed: bool) -> ContentFile:
    """A simple drawing, so the demo has photos without shipping image files."""
    image = Image.new("RGB", (1200, 750), SKY)
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 380, 1200, 750), fill=GRASS)
    draw.polygon([(430, 380), (770, 380), (1150, 750), (50, 750)], fill=ROAD)
    for top in (400, 480, 590):
        draw.rectangle((592, top, 608, top + 50), fill="#e8e4d8")
    if kind == Category.ROADS:
        draw.ellipse((300, 540, 640, 680), fill="#5d626a" if fixed else "#2b2724")
    elif kind == Category.WATER and not fixed:
        draw.ellipse((200, 560, 900, 720), fill="#5b8fb9")
        draw.polygon([(330, 470), (300, 600), (380, 600)], fill="#8fc0e3")
    elif kind == Category.ELECTRICITY:
        draw.rectangle((880, 130, 900, 560), fill="#3d4148")
        draw.ellipse((840, 90, 940, 160), fill="#ffd45c" if fixed else "#55585e")
    elif kind == Category.WASTE and not fixed:
        rng = random.Random(7)
        for _ in range(90):
            x, y = rng.randint(80, 420), rng.randint(520, 660)
            draw.ellipse((x, y, x + 70, y + 55), fill=rng.choice(["#4a4a4a", "#8a6f4d", "#c9c4b5", "#3f6b52"]))
    else:
        draw.rectangle((150, 430, 420, 620), fill="#3f6b52" if fixed else "#c2603f")
    out = BytesIO()
    image.save(out, "JPEG", quality=85)
    return ContentFile(out.getvalue(), name="scene.jpg")


# title, description, category, location, owner, supporters, days ago, photo, state
ISSUES = [
    ("Deep pothole outside the primary school",
     "It has grown since the rains. Scooters swerve into the other lane to miss it, right where children cross.",
     Category.ROADS, "Station Road, opposite Gate 2 of the school", "asha", 5, 6, True, "open"),
    ("No water on Lake View lanes for three mornings",
     "Taps run dry from 6 to 9. Several homes are buying tankers. The valve near the park may be stuck.",
     Category.WATER, "Lake View Colony, lanes 3 to 5", "meera", 4, 3, True, "open"),
    ("Garbage not collected near the vegetable market",
     "The pile has been there all week and stray dogs are pulling it onto the road.",
     Category.WASTE, "Behind Sabzi Mandi, east entrance", "ravi", 3, 8, True, "waiting"),
    ("Streetlight out at the bus stop",
     "The stop is completely dark after 7 pm. People wait with phone torches.",
     Category.ELECTRICITY, "Temple Chowk bus stop", "imran", 4, 14, True, "resolved"),
    ("Open drain without a cover on the footpath",
     "The slab is missing for about two metres. It is easy to step into at night.",
     Category.SAFETY, "Market Street, next to the pharmacy", "meera", 2, 1, False, "open"),
    ("Park benches broken and rusty",
     "Older residents have nowhere to sit during their evening walk.",
     Category.OTHER, "Nehru Park, north side", "asha", 1, 11, False, "open"),
]


class Command(BaseCommand):
    help = "Create demo users and issues (development only)."

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("seed only runs in development (DJANGO_DEBUG=1).")
        if User.objects.filter(is_demo=True).exists():
            self.stdout.write("Demo data is already there. Nothing changed.")
            return
        taken = User.objects.filter(username__in=[name for name, _ in PEOPLE])
        if taken.exists():
            raise CommandError("These usernames are already in use: " + ", ".join(u.username for u in taken))
        users = {
            name: User.objects.create_user(name, password=DEMO_PASSWORD, role=role, is_demo=True)
            for name, role in PEOPLE
        }
        for title, description, category, location, owner, supporters, days, photo, state in ISSUES:
            issue = Issue.objects.create(
                owner=users[owner], title=title, description=description, category=category,
                location=location, photo=scene(category, fixed=False) if photo else "",
            )
            Issue.objects.filter(pk=issue.pk).update(created_at=timezone.now() - timedelta(days=days))
            for user in list(users.values())[:supporters]:
                Support.objects.create(issue=issue, user=user)
            if supporters > 2:
                Reply.objects.create(issue=issue, author=users["greenward_party"],
                                     body="We have seen this. Raising it at the ward meeting on Saturday.")
                Reply.objects.create(issue=issue, author=users["ward_officer"],
                                     body="Noted. A crew has been asked to inspect the spot this week.")
            if state != "open":
                fix = report_fix(issue, users["ward_officer"], scene(category, fixed=True),
                                 "Crew finished the work this morning.")
                if state == "resolved":
                    decide_fix(fix, users[owner], approve=True)
        self.stdout.write(f"Demo users: {', '.join(users)}. Password: {DEMO_PASSWORD}")
