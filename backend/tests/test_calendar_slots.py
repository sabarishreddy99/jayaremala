"""Free-slot search: 30-minute slots from 9 AM to 6 PM local, weekdays only,
around busy periods, and correct on both sides of a DST change.

The clock is frozen and Google's Freebusy API is a fake, so nothing touches the
network. Each call runs on a thread with a deadline, so a regression to the old
infinite loop fails the test instead of hanging the suite.
"""
import threading
from datetime import datetime, timezone

import pytest

from app.core.settings import settings
from app.integrations import calendar as cal


def _freeze(monkeypatch, utc: datetime) -> None:
    class FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return utc.astimezone(tz) if tz else utc.replace(tzinfo=None)
    monkeypatch.setattr(cal, "datetime", FrozenDatetime)


def _busy(monkeypatch, periods: list[dict]) -> None:
    class Service:
        def freebusy(self):
            return self

        def query(self, body):
            self.body = body
            return self

        def execute(self):
            return {"calendars": {"primary": {"busy": periods}}}
    monkeypatch.setattr(cal, "_calendar_service", Service)


@pytest.fixture(autouse=True)
def _chicago(monkeypatch):
    monkeypatch.setattr(settings, "calendar_tz", "America/Chicago")
    monkeypatch.setattr(settings, "calendar_id", "primary")


def _free_slots() -> list[tuple[str, str, str]]:
    out: dict = {}
    t = threading.Thread(target=lambda: out.setdefault("slots", cal.get_free_slots(7)), daemon=True)
    t.start()
    t.join(5)
    assert not t.is_alive(), "get_free_slots did not return within 5s"
    return [(s["date"], s["start"], s["iso_start"][-6:]) for s in out["slots"]]


def test_fall_back_weekend_returns_monday_9am(monkeypatch):
    # Friday 17:10 CDT. DST ends Sunday 7 Nov 2027, so Monday is CST (-06:00).
    _freeze(monkeypatch, datetime(2027, 11, 5, 22, 10, tzinfo=timezone.utc))
    _busy(monkeypatch, [])
    assert _free_slots() == [
        ("Friday, November 5", "5:30 PM", "-05:00"),
        ("Monday, November 8", "9:00 AM", "-06:00"),
        ("Monday, November 8", "9:30 AM", "-06:00"),
        ("Monday, November 8", "10:00 AM", "-06:00"),
        ("Monday, November 8", "10:30 AM", "-06:00"),
    ]


def test_spring_forward_weekend_returns_monday_9am(monkeypatch):
    # Friday 17:10 CST. DST starts Sunday 14 Mar 2027, so Monday is CDT (-05:00).
    _freeze(monkeypatch, datetime(2027, 3, 12, 23, 10, tzinfo=timezone.utc))
    _busy(monkeypatch, [])
    assert _free_slots() == [
        ("Friday, March 12", "5:30 PM", "-06:00"),
        ("Monday, March 15", "9:00 AM", "-05:00"),
        ("Monday, March 15", "9:30 AM", "-05:00"),
        ("Monday, March 15", "10:00 AM", "-05:00"),
        ("Monday, March 15", "10:30 AM", "-05:00"),
    ]


def test_busy_periods_and_end_of_day_are_skipped(monkeypatch):
    # Monday 4 Oct 2027, 08:00 CDT: before working hours, no DST change in sight.
    _freeze(monkeypatch, datetime(2027, 10, 4, 13, 0, tzinfo=timezone.utc))
    _busy(monkeypatch, [
        {"start": "2027-10-04T09:00:00-05:00", "end": "2027-10-04T17:00:00-05:00"},
        {"start": "2027-10-05T14:00:00Z", "end": "2027-10-05T15:00:00Z"},  # Tue 9–10 AM CDT
    ])
    assert _free_slots() == [
        ("Monday, October 4", "5:00 PM", "-05:00"),
        ("Monday, October 4", "5:30 PM", "-05:00"),
        ("Tuesday, October 5", "10:00 AM", "-05:00"),
        ("Tuesday, October 5", "10:30 AM", "-05:00"),
        ("Tuesday, October 5", "11:00 AM", "-05:00"),
    ]
