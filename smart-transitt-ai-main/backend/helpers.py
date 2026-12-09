import os
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from auth import TOKEN_LIFETIME_SECONDS

VERIFIED_REPORT_BONUS = 10
DEFAULT_DRIVER_ROUTES = (
    "Mirpur 1 – Farmgate",
    "Mirpur 1 – Motijheel",
    "Uttara – Shahbagh",
)


def cookie_samesite() -> str:
    value = os.environ.get("SMARTTRANSIT_COOKIE_SAMESITE", "strict").strip().lower()
    return value if value in {"strict", "lax", "none"} else "strict"


def get_level(total_points: int) -> tuple[int, str]:
    if total_points < 100:
        return 1, "Novice Observer"
    if total_points < 1000:
        return min(total_points // 100 + 1, 9), "City Warden"
    return total_points // 100, "Urban Guardian"


def award_points(db: Session, user_id: UUID, points: int) -> dict:
    updated = db.execute(
        text(
            """
            UPDATE user_game_profiles
            SET total_points = total_points + :points,
                updated_at = CURRENT_TIMESTAMP
            WHERE user_id = :user_id
            """
        ),
        {"user_id": user_id, "points": points},
    )
    if updated.rowcount == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User or game profile not found.",
        )
    total_points = db.execute(
        text("SELECT total_points FROM user_game_profiles WHERE user_id = :user_id"),
        {"user_id": user_id},
    ).scalar_one()

    level, title = get_level(total_points)
    db.execute(
        text(
            """
            UPDATE user_game_profiles
            SET current_level = :level,
                is_police_eligible = :eligible,
                updated_at = CURRENT_TIMESTAMP
            WHERE user_id = :user_id
            """
        ),
        {"user_id": user_id, "level": level, "eligible": level >= 10},
    )
    return {
        "user_id": user_id,
        "total_points": total_points,
        "current_level": level,
        "level_title": title,
        "points_awarded": points,
    }


def get_user_profile(db: Session, user_id: UUID, *, require_active: bool = True):
    profile = db.execute(
        text(
            """
            SELECT u.id, u.full_name, u.email, u.phone, u.profile_image_url,
                   u.user_role, u.is_active, u.badge_number, u.assigned_zone,
                   u.license_number, u.assigned_vehicle,
                   p.total_points, p.current_level, p.is_police_eligible,
                   p.is_driver_trained, p.has_gov_license, p.driver_rating,
                   p.completed_trips
            FROM users AS u
            JOIN user_game_profiles AS p ON p.user_id = u.id
            WHERE u.id = :user_id
            """
        ),
        {"user_id": user_id},
    ).mappings().first()
    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User or game profile not found.",
        )
    if require_active and not profile["is_active"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been suspended by an administrator.",
        )
    return profile


def require_same_user(authenticated_user_id: UUID, requested_user_id: UUID) -> None:
    if authenticated_user_id != requested_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only perform this action for your own account.",
        )


def authenticated_user(user_id: UUID, profile: dict) -> dict:
    return {
        "id": user_id,
        "full_name": profile["full_name"],
        "email": profile["email"],
        "phone": profile["phone"],
        "profile_image_url": profile["profile_image_url"],
        "user_role": profile["user_role"],
        "is_active": bool(profile["is_active"]),
        "badge_number": profile["badge_number"],
        "assigned_zone": profile["assigned_zone"],
        "license_number": profile["license_number"],
        "assigned_vehicle": profile["assigned_vehicle"],
        "total_points": profile["total_points"],
        "current_level": profile["current_level"],
        "level_title": get_level(profile["total_points"])[1],
        "is_police_eligible": bool(profile["is_police_eligible"]),
        "is_driver_trained": bool(profile["is_driver_trained"]),
        "has_gov_license": bool(profile["has_gov_license"]),
        "driver_rating": profile["driver_rating"],
        "completed_trips": profile["completed_trips"],
    }


def serialize_row(row) -> dict:
    data = dict(row)
    for key, value in data.items():
        if hasattr(value, "isoformat"):
            data[key] = value.isoformat()
    return data
