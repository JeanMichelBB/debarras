"""What the follow-up answers change: seeds, avoided genres, titles that come back, lists and calendar."""
import random
from datetime import timedelta
from types import SimpleNamespace

import pytest

import queue_builder as qb
from database.connection import SessionLocal
from database.models import UserTitle, utcnow
from test_swipes_io import swipe


def row(rating): return SimpleNamespace(rating=rating)


def test_five_stars_are_drawn_more_often_than_three():
    rng = random.Random(1)
    wins = {5: 0, 3: 0}
    for _ in range(2000):
        wins[qb.pick_seeds([row(5), row(3)], 1, rng)[0].rating] += 1
    assert wins[5] > wins[3] * 1.5
    assert len(qb.pick_seeds([row(5)], 3)) == 1  # never more than the pool holds


def test_a_genre_is_avoided_only_after_three_refusals_that_outweigh_likes():
    assert qb.avoided_genres([[27], [27]], []) == set()
    assert qb.avoided_genres([[27], [27], [27, 18]], []) == {27}
    assert qb.avoided_genres([[27], [27], [27]], [[27], [27], [27], [27]]) == set()
    assert qb.mostly_avoided([27, 53], {27}) is False   # one of two: keep
    assert qb.mostly_avoided([27, 53], {27, 53}) is True
    assert qb.mostly_avoided([], {27}) is False


def age(tmdb_id, days):
    with SessionLocal() as db:
        r = db.query(UserTitle).filter_by(tmdb_id=tmdb_id).one()
        r.decided_at = utcnow() - timedelta(days=days)
        db.commit()


def due_titles(client, user, rows):
    from database.connection import SessionLocal as S
    with S() as db:
        return [r.tmdb_id for r, _ in qb._load_state(db, 1, 0, True)[3]]


def test_titles_come_back_when_due(client, user):
    swipe(client, user, 1, "not_now")
    client.patch("/swipe/movie/1", headers=user, json={"not_now_reason": "later"})
    swipe(client, user, 2, "not_now")
    client.patch("/swipe/movie/2", headers=user, json={"not_now_reason": "not_interested"})
    swipe(client, user, 3, "watched")
    client.patch("/swipe/movie/3", headers=user, json={"rewatch": True})
    assert due_titles(client, user, None) == []           # too new
    for i in (1, 2): age(i, 30)
    age(3, 200)
    assert sorted(due_titles(client, user, None)) == [1, 3]  # not interested never returns


def test_lists_sort_by_stars_and_filter_by_progress(client, user):
    swipe(client, user, 1, "watched", rating=3)
    swipe(client, user, 2, "watched", rating=5)
    swipe(client, user, 3, "watched")
    swipe(client, user, 4, "watched", media_type="tv")
    client.patch("/swipe/tv/4", headers=user, json={"progress": "watching"})
    ids = [i["tmdb_id"] for i in client.get("/swipes?sort=stars", headers=user).json()["items"]]
    assert ids[:2] == [2, 1] and set(ids[2:]) == {3, 4}   # unrated last
    only = client.get("/swipes?progress=watching", headers=user).json()
    assert [i["tmdb_id"] for i in only["items"]] == [4]
    assert client.get("/swipes/stats", headers=user).json()["watching"] == 1


def test_rewatch_pile_lists_the_flagged_titles(client, user):
    swipe(client, user, 1, "watched")
    client.patch("/swipe/movie/1", headers=user, json={"rewatch": True})
    swipe(client, user, 2, "watched")
    res = client.get("/titles/queue?source=rewatch", headers=user).json()
    assert [c["tmdb_id"] for c in res["cards"]] == [1] and res["cards"][0]["reason"] == "Worth a rewatch"
