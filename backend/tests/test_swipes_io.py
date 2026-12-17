import io
import time


def swipe(client, headers, tmdb_id, status, media_type="movie", **extra):
    return client.post("/swipe", headers=headers, json={
        "media_type": media_type, "tmdb_id": tmdb_id, "status": status, "title": f"Movie {tmdb_id}", **extra})


def wait_job(client, headers, job_id):
    for _ in range(50):
        j = client.get(f"/import/{job_id}", headers=headers).json()
        if j["status"] != "running":
            return j
        time.sleep(0.05)
    raise AssertionError("import did not finish")


def csv_file(text: str):
    return {"file": ("ratings.csv", io.BytesIO(text.encode("utf-8-sig")), "text/csv")}


# ── swipes ────────────────────────────────────────────────────────────────────
def test_swipe_flow_edit_and_undo(client, user):
    r = swipe(client, user, 1, "watched", rating=3, year="2001",
              poster="https://image.tmdb.org/t/p/w500/abc.jpg")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "watched" and body["rating"] == 3
    assert body["poster"] == "https://image.tmdb.org/t/p/w342/abc.jpg"  # path stored, size rebuilt

    swipe(client, user, 1, "want")  # change of mind
    item = client.get("/swipes", headers=user).json()["items"][0]
    assert item["status"] == "want" and item["rating"] is None  # rating only kept for watched

    assert client.get("/swipes/stats", headers=user).json() == {"watched": 0, "want": 1, "not_now": 0, "rewatch": 0, "watching": 0}
    assert client.delete("/swipe/movie/1", headers=user).status_code == 204
    assert client.delete("/swipe/movie/1", headers=user).status_code == 404
    assert client.get("/swipes", headers=user).json()["total"] == 0


def test_swipe_validation(client, user):
    assert swipe(client, user, 1, "maybe").status_code == 422
    assert swipe(client, user, 1, "watched", media_type="book").status_code == 422
    assert swipe(client, user, 1, "watched", rating=6).status_code == 422
    assert swipe(client, user, 0, "watched").status_code == 422
    assert swipe(client, user, 1, "watched", year="20x1").status_code == 422


def test_list_filters_search_and_paging(client, user):
    swipe(client, user, 1, "watched")
    swipe(client, user, 2, "watched")
    swipe(client, user, 3, "want")
    swipe(client, user, 4, "watched", media_type="tv")
    assert client.get("/swipes", headers=user, params={"status": "watched"}).json()["total"] == 3
    assert client.get("/swipes", headers=user, params={"media_type": "tv"}).json()["total"] == 1
    assert client.get("/swipes", headers=user, params={"q": "Movie 3"}).json()["total"] == 1
    assert client.get("/swipes", headers=user, params={"q": "%"}).json()["total"] == 0  # no wildcard injection
    page = client.get("/swipes", headers=user, params={"limit": 2, "offset": 2}).json()
    assert len(page["items"]) == 2 and page["total"] == 4


def test_users_cannot_see_each_others_swipes(client, register):
    a, _ = register()
    b, _ = register()
    swipe(client, a, 1, "watched")
    assert client.get("/swipes", headers=b).json()["total"] == 0
    assert client.delete("/swipe/movie/1", headers=b).status_code == 404
    assert client.get("/export/watched", headers=b).text.strip().splitlines() == ["Const,Title,Year"]


# ── import ────────────────────────────────────────────────────────────────────
RATINGS = (
    "Const,Your Rating,Date Rated,Title,Title Type,Year\n"
    "tt0000001,9,2020-01-01,Movie 1,movie,2001\n"
    "tt0000002,6,2020-01-01,Movie 2,movie,2003\n"
    "tt0000003,3,2020-01-01,Movie 3,movie,2005\n"
    "tt0000404,8,2020-01-01,Missing,movie,1999\n"
    "tt0000001,9,2020-01-01,Movie 1 again,movie,2001\n"
    "tt0005001,7,2020-01-01,Some Show,tvSeries,2010\n"
    "not-an-id,5,2020-01-01,Junk,movie,2000\n"
)


def test_import_ratings_maps_ratings_and_reports(client, user):
    r = client.post("/import", headers=user, files=csv_file(RATINGS), data={"status": "watched"})
    assert r.status_code == 202 and r.json()["total"] == 5  # dup and junk row dropped
    job = wait_job(client, user, r.json()["job_id"])
    assert job["status"] == "done"
    assert (job["imported"], job["not_found"], job["skipped"], job["done"]) == (4, 1, 0, 5)

    items = {i["tmdb_id"]: i for i in client.get("/swipes", headers=user, params={"limit": 100}).json()["items"]}
    assert items[1]["rating"] == 5 and items[2]["rating"] == 3 and items[3]["rating"] == 2  # IMDb 9, 6, 3 -> stars
    assert items[1]["imdb_id"] == "tt0000001" and items[1]["title"] == "Movie 1"
    assert items[5001]["media_type"] == "tv"


def test_import_skips_titles_already_decided(client, user):
    client.post("/swipe", headers=user, json={"media_type": "movie", "tmdb_id": 1, "status": "not_now"})
    r = client.post("/import", headers=user, files=csv_file(RATINGS), data={"status": "watched"})
    job = wait_job(client, user, r.json()["job_id"])
    assert job["skipped"] == 1 and job["imported"] == 3
    assert client.get("/swipes", headers=user, params={"status": "not_now"}).json()["total"] == 1  # not overwritten


def test_import_watchlist_into_want_has_no_ratings(client, user):
    csv = "Position,Const,Created,Title,Title Type\n1,tt0000001,2020-01-01,Movie 1,movie\n"
    r = client.post("/import", headers=user, files=csv_file(csv), data={"status": "want"})
    wait_job(client, user, r.json()["job_id"])
    item = client.get("/swipes", headers=user).json()["items"][0]
    assert item["status"] == "want" and item["rating"] is None


def test_import_rejects_bad_files(client, user):
    assert client.post("/import", headers=user, files=csv_file("a,b\n1,2\n")).status_code == 400
    assert client.post("/import", headers=user, files=csv_file("Const\nnope\n")).status_code == 400
    assert client.post("/import", headers=user, files=csv_file(RATINGS), data={"status": "bad"}).status_code == 422


def test_import_job_is_private(client, register):
    a, _ = register()
    b, _ = register()
    job_id = client.post("/import", headers=a, files=csv_file(RATINGS)).json()["job_id"]
    assert client.get(f"/import/{job_id}", headers=b).status_code == 404


def test_import_is_rate_limited(client, user):
    codes = [client.post("/import", headers=user, files=csv_file(RATINGS)).status_code for _ in range(6)]
    assert codes[:5] == [202] * 5 and codes[5] == 429


# ── export ────────────────────────────────────────────────────────────────────
def test_export_resolves_missing_imdb_ids_and_is_imdb_import_ready(client, user, fake_tmdb):
    swipe(client, user, 5, "watched")  # no imdb_id stored yet
    swipe(client, user, 6, "want")
    r = client.get("/export/watched", headers=user)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/csv")
    assert 'filename="debarras-watched.csv"' in r.headers["content-disposition"]
    assert r.text.strip().splitlines() == ["Const,Title,Year", "tt0000005,Movie 5,"]
    assert r.headers["x-missing-imdb"] == "0"

    client.get("/export/watched", headers=user)
    assert len([c for c in fake_tmdb.calls if c[0] == "/movie/5/external_ids"]) == 1  # saved, not re-fetched


def test_export_counts_titles_without_imdb_id(client, user, monkeypatch):
    import tmdb
    from fastapi import HTTPException

    async def no_ids(path, params=None, *, lang="en", cache=True):
        raise HTTPException(404, "nope")

    swipe(client, user, 5, "watched")
    monkeypatch.setattr(tmdb, "tmdb_get", no_ids)
    r = client.get("/export/watched", headers=user)
    assert r.text.strip().splitlines() == ["Const,Title,Year"] and r.headers["x-missing-imdb"] == "1"


def test_export_neutralizes_spreadsheet_formulas(client, user):
    client.post("/swipe", headers=user, json={
        "media_type": "movie", "tmdb_id": 7, "status": "watched", "title": "=HYPERLINK(\"http://evil\")", "year": "2020"})
    line = client.get("/export/watched", headers=user).text.strip().splitlines()[1]
    assert line.startswith("tt0000007,\"'=HYPERLINK")


def test_import_then_export_round_trip(client, user):
    job = client.post("/import", headers=user, files=csv_file(RATINGS)).json()["job_id"]
    wait_job(client, user, job)
    lines = client.get("/export/watched", headers=user).text.strip().splitlines()
    assert lines[0] == "Const,Title,Year"
    assert {l.split(",")[0] for l in lines[1:]} == {"tt0000001", "tt0000002", "tt0000003", "tt0005001"}


# ── worth a rewatch ───────────────────────────────────────────────────────────
def test_rewatch_flag_only_on_seen_and_cleared_when_status_changes(client, user):
    swipe(client, user, 1, "want")
    assert client.patch("/swipe/movie/1", headers=user, json={"rewatch": True}).status_code == 409
    assert client.patch("/swipe/movie/99", headers=user, json={"rewatch": True}).status_code == 404

    swipe(client, user, 1, "watched")
    r = client.patch("/swipe/movie/1", headers=user, json={"rewatch": True})
    assert r.status_code == 200 and r.json()["rewatch"] is True
    assert client.get("/swipes/stats", headers=user).json()["rewatch"] == 1
    assert client.get("/swipes", headers=user, params={"rewatch": "true"}).json()["total"] == 1

    swipe(client, user, 1, "want")  # leaves Seen: the flag goes away
    assert client.get("/swipes", headers=user).json()["items"][0]["rewatch"] is False
    assert client.get("/swipes", headers=user, params={"rewatch": "true"}).json()["total"] == 0


def test_rewatch_flag_is_private_to_the_user(client, register):
    a, _ = register()
    b, _ = register()
    swipe(client, a, 1, "watched")
    assert client.patch("/swipe/movie/1", headers=b, json={"rewatch": True}).status_code == 404


def test_export_all_and_rewatch(client, user):
    swipe(client, user, 1, "watched")
    swipe(client, user, 2, "want")
    swipe(client, user, 3, "watched")
    client.patch("/swipe/movie/3", headers=user, json={"rewatch": True})
    rows = lambda name: client.get(f"/export/{name}", headers=user).text.strip().splitlines()[1:]
    assert len(rows("all")) == 3
    assert rows("rewatch") == ["tt0000003,Movie 3,"]


def test_swipe_saves_genres_and_release_date(client, user):
    swipe(client, user, 1, "want", genre_ids=[18, 35], release_date="2027-05-01")
    it = client.get("/swipes", headers=user).json()["items"][0]
    assert it["release_date"] == "2027-05-01"
    assert swipe(client, user, 2, "want", release_date="soon").status_code == 422


# ── Letterboxd and Trakt ──────────────────────────────────────────────────────
LETTERBOXD = (
    "Date,Name,Year,Letterboxd URI,Rating\n"
    "2024-01-01,Movie 1,2001,https://boxd.it/a,4.5\n"
    "2024-01-02,Movie 2,2002,https://boxd.it/b,2\n"      # a year off: still found
    "2024-01-03,Nothing Here,1999,https://boxd.it/c,3\n"
    "2024-01-04,Movie 1,2001,https://boxd.it/a,4.5\n"    # twice in the file
)


def test_import_letterboxd_csv_finds_titles_by_name_and_year(client, user):
    r = client.post("/import", headers=user, files=csv_file(LETTERBOXD), data={"status": "watched"})
    assert r.status_code == 202 and r.json()["total"] == 3
    job = wait_job(client, user, r.json()["job_id"])
    assert (job["imported"], job["not_found"]) == (2, 1)
    items = {i["tmdb_id"]: i for i in client.get("/swipes", headers=user).json()["items"]}
    assert items[1]["rating"] == 5 and items[2]["rating"] == 2 and items[1]["status"] == "watched"  # 4.5 and 2 stars


def test_import_letterboxd_watchlist_has_no_rating_column(client, user):
    csv = "Date,Name,Year,Letterboxd URI\n2024-01-01,Movie 1,2001,https://boxd.it/a\n"
    job = wait_job(client, user, client.post("/import", headers=user, files=csv_file(csv), data={"status": "want"}).json()["job_id"])
    assert job["imported"] == 1
    assert client.get("/swipes", headers=user).json()["items"][0]["status"] == "want"


def test_import_saves_genres_for_the_taste_card(client, user):
    job = wait_job(client, user, client.post("/import", headers=user, files=csv_file(RATINGS)).json()["job_id"])
    assert job["imported"] >= 1
    from database.connection import SessionLocal
    from database.models import UserTitle
    with SessionLocal() as db:
        assert all(r.genre_ids == [18] for r in db.query(UserTitle).all())


def _trakt(monkeypatch, config_id="abc"):
    import config
    import routes_io
    monkeypatch.setattr(config, "TRAKT_CLIENT_ID", config_id)
    data = {
        "/watched/movies": [{"movie": {"ids": {"tmdb": 1}}}, {"movie": {"ids": {"tmdb": 2}}}],
        "/watched/shows": [{"show": {"ids": {"tmdb": 5001}}}],
        "/watchlist/movies": [{"movie": {"ids": {"tmdb": 3}}}, {"movie": {"ids": {"tmdb": 1}}}],  # 1 is seen: not also Want
        "/watchlist/shows": [],
        "/ratings/movies": [{"rating": 9, "movie": {"ids": {"tmdb": 1}}}],
        "/ratings/shows": [],
    }

    async def fake(path):
        if "/users/private" in path:
            from fastapi import HTTPException
            raise HTTPException(400, "Trakt profile not found, or it is private")
        return next(v for k, v in data.items() if path.endswith(k))

    monkeypatch.setattr(routes_io, "trakt_get", fake)


def test_trakt_import_brings_seen_ratings_and_watchlist(client, user, monkeypatch):
    _trakt(monkeypatch)
    assert client.get("/import/sources", headers=user).json() == {"trakt": True}
    r = client.post("/import/trakt", headers=user, json={"username": "@someone"})
    assert r.status_code == 202 and r.json()["total"] == 4
    job = wait_job(client, user, r.json()["job_id"])
    assert job["imported"] == 4
    items = {(i["media_type"], i["tmdb_id"]): i for i in client.get("/swipes", headers=user).json()["items"]}
    assert items[("movie", 1)]["status"] == "watched" and items[("movie", 1)]["rating"] == 5
    assert items[("movie", 3)]["status"] == "want"
    assert items[("tv", 5001)]["status"] == "watched"


def test_trakt_import_errors(client, user, monkeypatch):
    import config
    assert client.get("/import/sources", headers=user).json() == {"trakt": False}
    assert client.post("/import/trakt", headers=user, json={"username": "x"}).status_code == 503
    _trakt(monkeypatch)
    assert client.post("/import/trakt", headers=user, json={"username": "bad name!"}).status_code == 422
    assert client.post("/import/trakt", headers=user, json={"username": "private"}).status_code == 400


# ── follow-up to a decision: stars, series progress, reason ───────────────────
def patch(client, headers, mt, i, **body):
    return client.patch(f"/swipe/{mt}/{i}", headers=headers, json=body)


def test_stars_can_be_set_after_the_swipe_and_changed(client, user):
    swipe(client, user, 1, "watched")
    assert patch(client, user, "movie", 1, rating=4).json()["rating"] == 4
    assert patch(client, user, "movie", 1, rating=2).json()["rating"] == 2
    assert patch(client, user, "movie", 1, rating=6).status_code == 422
    swipe(client, user, 1, "want")  # leaves Seen: the stars go away
    assert client.get("/swipes", headers=user).json()["items"][0]["rating"] is None


def test_series_progress_only_for_seen_series(client, user):
    swipe(client, user, 1, "watched", media_type="tv")
    swipe(client, user, 2, "watched")
    swipe(client, user, 3, "want", media_type="tv")
    assert patch(client, user, "tv", 1, progress="watching").json()["progress"] == "watching"
    assert patch(client, user, "tv", 1, progress="half").status_code == 422
    assert patch(client, user, "movie", 2, progress="finished").status_code == 409   # a movie has no progress
    assert patch(client, user, "tv", 3, progress="finished").status_code == 409      # not Seen
    swipe(client, user, 1, "not_now", media_type="tv")
    items = {i["tmdb_id"]: i for i in client.get("/swipes", headers=user).json()["items"] if i["media_type"] == "tv"}
    assert items[1]["progress"] is None


def test_not_now_reason_only_for_not_now_and_cleared_on_change(client, user):
    swipe(client, user, 1, "not_now")
    swipe(client, user, 2, "want")
    assert patch(client, user, "movie", 1, not_now_reason="not_interested").json()["not_now_reason"] == "not_interested"
    assert patch(client, user, "movie", 1, not_now_reason="nope").status_code == 422
    assert patch(client, user, "movie", 2, not_now_reason="later").status_code == 409
    assert patch(client, user, "movie", 1, rating=3).status_code == 409  # not Seen
    swipe(client, user, 1, "want")
    assert [i for i in client.get("/swipes", headers=user).json()["items"] if i["tmdb_id"] == 1][0]["not_now_reason"] is None


def test_details_show_my_follow_up(client, user):
    swipe(client, user, 1, "watched", media_type="tv")
    patch(client, user, "tv", 1, rating=4, progress="dropped", rewatch=True)
    d = client.get("/titles/tv/1", headers=user).json()
    assert (d["my_rating"], d["my_progress"], d["my_rewatch"]) == (4, "dropped", True)


def test_import_star_mappings():
    import routes_io
    assert [routes_io.imdb_rating_to_ours(n) for n in (1, 2, 3, 5, 6, 8, 9, 10)] == [1, 1, 2, 3, 3, 4, 5, 5]
    assert [routes_io.letterboxd_rating_to_ours(x) for x in (0.5, 1, 2.5, 3.5, 4, 4.5, 5)] == [1, 1, 3, 4, 4, 5, 5]
