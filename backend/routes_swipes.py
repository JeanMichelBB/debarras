from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from auth import get_current_user
from database.connection import get_db
from database.models import STATUSES, User, UserTitle, utcnow
from tmdb import poster_path_from_url, poster_url

router = APIRouter(tags=["swipes"])
Status = Literal["watched", "want", "not_now"]


class SwipeIn(BaseModel):
    media_type: Literal["movie", "tv"]
    tmdb_id: int = Field(gt=0)
    status: Status
    # 1 to 5 stars; only kept for "watched"
    rating: int | None = Field(None, ge=1, le=5)
    # Display fields come from the card the user saw, so lists render without TMDb calls.
    title: str = Field("", max_length=255)
    year: str | None = Field(None, pattern=r"^\d{4}$")
    poster: str | None = Field(None, max_length=500)
    # Saved with the decision for the taste card and the calendar feed.
    genre_ids: list[int] | None = Field(None, max_length=12)
    release_date: str | None = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class DetailsIn(BaseModel):
    """Optional follow-up to a decision. Send only what changes."""
    rewatch: bool | None = None
    rating: int | None = Field(None, ge=1, le=5)
    progress: Literal["finished", "watching", "dropped"] | None = None
    not_now_reason: Literal["unknown", "not_interested", "later"] | None = None


def _item(r: UserTitle) -> dict:
    return {
        "tmdb_id": r.tmdb_id, "media_type": r.media_type, "imdb_id": r.imdb_id, "title": r.title,
        "year": r.year, "poster": poster_url(r.poster_path, "w342"), "status": r.status,
        "rating": r.rating, "progress": r.progress, "not_now_reason": r.not_now_reason, "rewatch": bool(r.rewatch), "release_date": r.release_date,
        "decided_at": r.decided_at.isoformat(),
    }


def _find(db: Session, user: User, media_type: str, tmdb_id: int) -> UserTitle | None:
    return db.scalar(select(UserTitle).where(
        UserTitle.user_id == user.id, UserTitle.media_type == media_type, UserTitle.tmdb_id == tmdb_id))


@router.post("/swipe")
def swipe(body: SwipeIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Record or change a decision. Calling it again for the same title edits the decision."""
    row = _find(db, user, body.media_type, body.tmdb_id)
    path = poster_path_from_url(body.poster)
    if row is None:
        row = UserTitle(user_id=user.id, media_type=body.media_type, tmdb_id=body.tmdb_id)
        db.add(row)
    row.status = body.status
    row.rating = body.rating if body.status == "watched" else None
    if body.status != "watched":  # these only mean something on a Seen title
        row.rewatch = False
        row.progress = None
    if body.status != "not_now":
        row.not_now_reason = None
    if body.title:
        row.title = body.title
    if body.year:
        row.year = body.year
    if path:
        row.poster_path = path
    if body.genre_ids:
        row.genre_ids = body.genre_ids
    if body.release_date:
        row.release_date = body.release_date
    row.decided_at = utcnow()
    db.commit()
    return _item(row)


@router.patch("/swipe/{media_type}/{tmdb_id}")
def set_details(media_type: Literal["movie", "tv"], tmdb_id: int, body: DetailsIn,
                user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Follow-up to a decision: rewatch flag, stars and series progress (Seen), or the reason (Not now)."""
    row = _find(db, user, media_type, tmdb_id)
    if row is None:
        raise HTTPException(404, "no decision for this title")
    seen_only = (body.rewatch, body.rating, body.progress)
    if any(v is not None for v in seen_only) and row.status != "watched":
        raise HTTPException(409, "only a seen title can have this")
    if body.not_now_reason is not None and row.status != "not_now":
        raise HTTPException(409, "only a title put aside can have a reason")
    if body.progress is not None and media_type != "tv":
        raise HTTPException(409, "progress is for series")
    if body.rewatch is not None:
        row.rewatch = body.rewatch
    if body.rating is not None:
        row.rating = body.rating
    if body.progress is not None:
        row.progress = body.progress
    if body.not_now_reason is not None:
        row.not_now_reason = body.not_now_reason
    db.commit()
    return _item(row)


@router.delete("/swipe/{media_type}/{tmdb_id}", status_code=204)
def undo(media_type: Literal["movie", "tv"], tmdb_id: int,
         user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = _find(db, user, media_type, tmdb_id)
    if row is None:
        raise HTTPException(404, "no decision for this title")
    db.delete(row)
    db.commit()


@router.get("/swipes")
def list_swipes(
    status: Status | None = None,
    media_type: Literal["movie", "tv"] | None = None,
    q: str | None = Query(None, max_length=100),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    sort: Literal["recent", "az", "year", "stars"] = "recent",
    rewatch: bool = False,
    progress: Literal["finished", "watching", "dropped"] | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cond = [UserTitle.user_id == user.id]
    if status:
        cond.append(UserTitle.status == status)
    if media_type:
        cond.append(UserTitle.media_type == media_type)
    if q:
        cond.append(UserTitle.title.contains(q, autoescape=True))
    if rewatch:
        cond.append(UserTitle.rewatch.is_(True))
    if progress:
        cond.append(UserTitle.progress == progress)
    total = db.scalar(select(func.count()).select_from(UserTitle).where(*cond))
    order = {
        "recent": (UserTitle.decided_at.desc(), UserTitle.id.desc()),
        "az": (func.lower(UserTitle.title), UserTitle.id),
        "year": (UserTitle.year.desc(), UserTitle.title, UserTitle.id),
        # Most stars first; titles without stars last, newest first among equals.
        "stars": (UserTitle.rating.is_(None), UserTitle.rating.desc(), UserTitle.decided_at.desc(), UserTitle.id.desc()),
    }[sort]
    rows = db.scalars(
        select(UserTitle).where(*cond).order_by(*order).limit(limit).offset(offset)
    ).all()
    return {"items": [_item(r) for r in rows], "total": total}


@router.get("/swipes/stats")
def stats(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    counts = dict(db.execute(
        select(UserTitle.status, func.count()).where(UserTitle.user_id == user.id).group_by(UserTitle.status)
    ).all())
    rewatch = db.scalar(select(func.count()).select_from(UserTitle).where(
        UserTitle.user_id == user.id, UserTitle.rewatch.is_(True))) or 0
    watching = db.scalar(select(func.count()).select_from(UserTitle).where(
        UserTitle.user_id == user.id, UserTitle.progress == "watching")) or 0
    return {**{s: counts.get(s, 0) for s in STATUSES}, "rewatch": rewatch, "watching": watching}
