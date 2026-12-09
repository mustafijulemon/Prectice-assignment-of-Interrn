import logging
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from admin_auth import require_admin
from auth import hash_password
from database import get_db
from helpers import VERIFIED_REPORT_BONUS, award_points, serialize_row
from schemas import (
    AdminObservationReviewRequest,
    AmbulanceCreate,
    AmbulanceStatus,
    AmbulanceUpdate,
    AnnouncementCreate,
    AnnouncementUpdate,
    EmergencyDispatchUpdate,
    EmergencyFaqCreate,
    EmergencyFaqUpdate,
    EmergencyHotlineCreate,
    EmergencyHotlineUpdate,
    EmergencyStatus,
    ObservationDecision,
    PoliceStationCreate,
    PoliceStationUpdate,
    RouteCreate,
    RouteUpdate,
    StaffAccountCreate,
    StaffAccountUpdate,
    UserRole,
)

LOGGER = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/admin", tags=["Admin Control Center"])


@router.get("/overview")
def admin_overview(
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    role_counts = {
        row["user_role"]: row["total"]
        for row in db.execute(
            text("SELECT user_role, COUNT(*) AS total FROM users GROUP BY user_role")
        ).mappings()
    }
    obs_counts = {
        row["status"]: row["total"]
        for row in db.execute(
            text("SELECT status, COUNT(*) AS total FROM bus_observations GROUP BY status")
        ).mappings()
    }
    total_fines = (
        db.execute(
            text(
                "SELECT COALESCE(SUM(fine_amount_bdt), 0) FROM bus_observations WHERE status = 'VERIFIED'"
            )
        ).scalar_one()
        or 0
    )
    ambulance_counts = {
        row["status"]: row["total"]
        for row in db.execute(
            text("SELECT status, COUNT(*) AS total FROM ambulances GROUP BY status")
        ).mappings()
    }
    emergency_counts = {
        row["status"]: row["total"]
        for row in db.execute(
            text("SELECT status, COUNT(*) AS total FROM emergency_requests GROUP BY status")
        ).mappings()
    }
    active_routes = db.execute(
        text("SELECT COUNT(*) FROM transit_routes WHERE active = TRUE")
    ).scalar_one()
    verified_stations = db.execute(
        text("SELECT COUNT(*) FROM police_stations WHERE verified = TRUE")
    ).scalar_one()
    active_announcements = db.execute(
        text("SELECT COUNT(*) FROM system_announcements WHERE active = TRUE")
    ).scalar_one()
    completed_trips = db.execute(
        text("SELECT COUNT(*) FROM driver_trips WHERE status = 'COMPLETED'")
    ).scalar_one()

    recent_emergencies = [
        serialize_row(row)
        for row in db.execute(
            text(
                """
                SELECT e.id, e.emergency_type, e.pickup_address, e.zone,
                       e.contact_phone, e.status, e.created_at,
                       u.full_name AS requester_name,
                       a.registration_number AS ambulance_reg
                FROM emergency_requests AS e
                JOIN users AS u ON u.id = e.requester_id
                LEFT JOIN ambulances AS a ON a.id = e.assigned_ambulance_id
                ORDER BY e.created_at DESC
                LIMIT 6
                """
            )
        ).mappings()
    ]
    recent_staff = [
        serialize_row(row)
        for row in db.execute(
            text(
                """
                SELECT id, full_name, email, phone, user_role, is_active,
                       badge_number, assigned_zone, assigned_vehicle, created_at
                FROM users
                WHERE user_role != 'CITIZEN'
                ORDER BY created_at DESC
                LIMIT 8
                """
            )
        ).mappings()
    ]
    return {
        "metrics": {
            "citizens": role_counts.get("CITIZEN", 0),
            "police": role_counts.get("POLICE", 0),
            "drivers": role_counts.get("DRIVER", 0),
            "ambulance_drivers": role_counts.get("AMBULANCE", 0),
            "ambulances_total": sum(ambulance_counts.values()),
            "ambulances_available": ambulance_counts.get("AVAILABLE", 0),
            "ambulances_on_duty": ambulance_counts.get("ON_DUTY", 0),
            "reports_pending": obs_counts.get("PENDING", 0),
            "reports_verified": obs_counts.get("VERIFIED", 0),
            "reports_rejected": obs_counts.get("REJECTED", 0),
            "total_fines_bdt": float(total_fines),
            "sos_requested": emergency_counts.get("REQUESTED", 0),
            "sos_active": emergency_counts.get("DISPATCHED", 0)
            + emergency_counts.get("EN_ROUTE", 0),
            "sos_completed": emergency_counts.get("COMPLETED", 0),
            "active_routes": active_routes,
            "verified_stations": verified_stations,
            "active_announcements": active_announcements,
            "completed_driver_trips": completed_trips,
        },
        "recent_emergencies": recent_emergencies,
        "recent_staff": recent_staff,
    }


@router.get("/users")
def list_users(
    role: str | None = Query(default=None),
    q: str = Query(default="", max_length=100),
    limit: int = Query(default=100, ge=1, le=200),
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    conditions = ["1=1"]
    params: dict = {"limit": limit}
    if role and role.upper() != "ALL":
        conditions.append("u.user_role = :role")
        params["role"] = role.upper()
    if q.strip():
        conditions.append(
            "(LOWER(u.full_name) LIKE :q OR LOWER(u.email) LIKE :q OR u.phone LIKE :q OR LOWER(COALESCE(u.assigned_vehicle, '')) LIKE :q OR LOWER(COALESCE(u.badge_number, '')) LIKE :q)"
        )
        params["q"] = f"%{q.strip().lower()}%"

    rows = db.execute(
        text(
            f"""
            SELECT u.id, u.full_name, u.email, u.phone, u.user_role,
                   u.is_active, u.badge_number, u.assigned_zone,
                   u.license_number, u.assigned_vehicle, u.created_at,
                   p.total_points, p.current_level, p.is_driver_trained,
                   p.has_gov_license, p.driver_rating, p.completed_trips
            FROM users AS u
            JOIN user_game_profiles AS p ON p.user_id = u.id
            WHERE {' AND '.join(conditions)}
            ORDER BY u.created_at DESC
            LIMIT :limit
            """
        ),
        params,
    ).mappings().all()
    return {"users": [serialize_row(row) for row in rows]}


@router.post("/staff", status_code=status.HTTP_201_CREATED)
def create_staff_account(
    user_data: StaffAccountCreate,
    admin_email: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    duplicate = db.execute(
        text("SELECT 1 FROM users WHERE email = :email OR phone = :phone LIMIT 1"),
        {"email": str(user_data.email).lower(), "phone": user_data.phone},
    ).first()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email or phone number is already registered.",
        )

    user_id = uuid4()
    role = user_data.user_role
    try:
        db.execute(
            text(
                """
                INSERT INTO users
                    (id, full_name, email, phone, user_role, password_hash,
                     is_active, badge_number, assigned_zone, license_number,
                     assigned_vehicle, created_at)
                VALUES
                    (:id, :full_name, :email, :phone, :user_role, :password_hash,
                     TRUE, :badge_number, :assigned_zone, :license_number,
                     :assigned_vehicle, CURRENT_TIMESTAMP)
                """
            ),
            {
                "id": user_id,
                "full_name": user_data.full_name,
                "email": str(user_data.email).lower(),
                "phone": user_data.phone,
                "user_role": role.value,
                "password_hash": hash_password(user_data.password),
                "badge_number": user_data.badge_number,
                "assigned_zone": user_data.assigned_zone,
                "license_number": user_data.license_number,
                "assigned_vehicle": user_data.assigned_vehicle,
            },
        )
        db.execute(
            text(
                """
                INSERT INTO user_game_profiles
                    (user_id, total_points, current_level, is_police_eligible,
                     is_driver_trained, has_gov_license, updated_at)
                VALUES
                    (:user_id, 0, 1, :is_police, :is_driver, :is_driver,
                     CURRENT_TIMESTAMP)
                """
            ),
            {
                "user_id": user_id,
                "is_police": role == UserRole.POLICE,
                "is_driver": role in {UserRole.DRIVER, UserRole.AMBULANCE},
            },
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email or phone number is already registered.",
        ) from exc

    LOGGER.info("Admin %s created %s portal account %s", admin_email, role.value, user_id)
    return {
        "status": "success",
        "user": {
            "id": user_id,
            "full_name": user_data.full_name,
            "email": str(user_data.email).lower(),
            "phone": user_data.phone,
            "user_role": role.value,
            "is_active": True,
            "badge_number": user_data.badge_number,
            "assigned_zone": user_data.assigned_zone,
            "license_number": user_data.license_number,
            "assigned_vehicle": user_data.assigned_vehicle,
        },
    }


@router.patch("/users/{user_id}")
def update_user_account(
    user_id: UUID,
    payload: StaffAccountUpdate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    existing = db.execute(
        text("SELECT id FROM users WHERE id = :user_id"),
        {"user_id": user_id},
    ).first()
    if existing is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    user_updates = {}
    if payload.is_active is not None:
        user_updates["is_active"] = payload.is_active
    if payload.badge_number is not None:
        user_updates["badge_number"] = payload.badge_number
    if payload.assigned_zone is not None:
        user_updates["assigned_zone"] = payload.assigned_zone
    if payload.license_number is not None:
        user_updates["license_number"] = payload.license_number
    if payload.assigned_vehicle is not None:
        user_updates["assigned_vehicle"] = payload.assigned_vehicle

    if user_updates:
        set_clause = ", ".join(f"{col} = :{col}" for col in user_updates)
        db.execute(
            text(f"UPDATE users SET {set_clause} WHERE id = :user_id"),
            {**user_updates, "user_id": user_id},
        )

    profile_updates = {}
    if payload.has_gov_license is not None:
        profile_updates["has_gov_license"] = payload.has_gov_license
    if payload.is_driver_trained is not None:
        profile_updates["is_driver_trained"] = payload.is_driver_trained
    if profile_updates:
        set_clause = ", ".join(f"{col} = :{col}" for col in profile_updates)
        db.execute(
            text(
                f"UPDATE user_game_profiles SET {set_clause}, updated_at = CURRENT_TIMESTAMP WHERE user_id = :user_id"
            ),
            {**profile_updates, "user_id": user_id},
        )

    db.commit()
    return {"status": "success", "user_id": user_id}


@router.get("/ambulances")
def list_ambulances(
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        text(
            """
            SELECT a.id, a.registration_number, a.ambulance_type, a.hospital_name,
                   a.zone, a.contact_phone, a.driver_user_id, a.status, a.verified,
                   a.created_at,
                   u.full_name AS driver_name, u.email AS driver_email,
                   u.phone AS driver_phone, u.license_number AS driver_license
            FROM ambulances AS a
            LEFT JOIN users AS u ON u.id = a.driver_user_id
            ORDER BY a.created_at DESC
            """
        )
    ).mappings().all()
    return {"ambulances": [serialize_row(row) for row in rows]}


@router.post("/ambulances", status_code=status.HTTP_201_CREATED)
def register_ambulance(
    payload: AmbulanceCreate,
    admin_email: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    dup_reg = db.execute(
        text("SELECT 1 FROM ambulances WHERE registration_number = :reg LIMIT 1"),
        {"reg": payload.registration_number},
    ).first()
    if dup_reg is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An ambulance with this registration number already exists.",
        )

    driver_user_id = payload.driver_user_id
    created_driver = None
    try:
        if payload.create_driver_account:
            dup_user = db.execute(
                text("SELECT 1 FROM users WHERE email = :email OR phone = :phone LIMIT 1"),
                {"email": payload.driver_email, "phone": payload.driver_phone},
            ).first()
            if dup_user is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Driver email or phone number is already registered.",
                )
            driver_user_id = uuid4()
            db.execute(
                text(
                    """
                    INSERT INTO users
                        (id, full_name, email, phone, user_role, password_hash,
                         is_active, assigned_zone, license_number, assigned_vehicle, created_at)
                    VALUES
                        (:id, :full_name, :email, :phone, 'AMBULANCE', :password_hash,
                         TRUE, :zone, :license_number, :vehicle, CURRENT_TIMESTAMP)
                    """
                ),
                {
                    "id": driver_user_id,
                    "full_name": payload.driver_full_name,
                    "email": payload.driver_email,
                    "phone": payload.driver_phone,
                    "password_hash": hash_password(payload.driver_password),
                    "zone": payload.zone,
                    "license_number": payload.driver_license_number,
                    "vehicle": payload.registration_number,
                },
            )
            db.execute(
                text(
                    """
                    INSERT INTO user_game_profiles
                        (user_id, total_points, current_level, is_police_eligible,
                         is_driver_trained, has_gov_license, updated_at)
                    VALUES (:user_id, 0, 1, FALSE, TRUE, TRUE, CURRENT_TIMESTAMP)
                    """
                ),
                {"user_id": driver_user_id},
            )
            created_driver = {
                "id": driver_user_id,
                "full_name": payload.driver_full_name,
                "email": payload.driver_email,
                "phone": payload.driver_phone,
                "user_role": "AMBULANCE",
            }
        elif driver_user_id is not None:
            driver = db.execute(
                text("SELECT user_role FROM users WHERE id = :id"),
                {"id": driver_user_id},
            ).mappings().first()
            if driver is None or driver["user_role"] != UserRole.AMBULANCE.value:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Selected driver must be an AMBULANCE portal account.",
                )
            db.execute(
                text(
                    "UPDATE users SET assigned_vehicle = :vehicle, assigned_zone = :zone WHERE id = :id"
                ),
                {
                    "vehicle": payload.registration_number,
                    "zone": payload.zone,
                    "id": driver_user_id,
                },
            )

        ambulance_id = uuid4()
        db.execute(
            text(
                """
                INSERT INTO ambulances
                    (id, registration_number, ambulance_type, hospital_name, zone,
                     contact_phone, driver_user_id, status, verified)
                VALUES
                    (:id, :registration_number, :ambulance_type, :hospital_name, :zone,
                     :contact_phone, :driver_user_id, :status, TRUE)
                """
            ),
            {
                "id": ambulance_id,
                "registration_number": payload.registration_number,
                "ambulance_type": payload.ambulance_type.value,
                "hospital_name": payload.hospital_name,
                "zone": payload.zone,
                "contact_phone": payload.contact_phone,
                "driver_user_id": driver_user_id,
                "status": payload.status.value,
            },
        )
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ambulance registration or driver details already exist.",
        ) from exc

    LOGGER.info("Admin %s registered ambulance %s", admin_email, payload.registration_number)
    return {
        "status": "success",
        "ambulance": {
            "id": ambulance_id,
            "registration_number": payload.registration_number,
            "ambulance_type": payload.ambulance_type.value,
            "hospital_name": payload.hospital_name,
            "zone": payload.zone,
            "contact_phone": payload.contact_phone,
            "driver_user_id": driver_user_id,
            "status": payload.status.value,
        },
        "driver": created_driver,
    }


@router.patch("/ambulances/{ambulance_id}")
def update_ambulance(
    ambulance_id: UUID,
    payload: AmbulanceUpdate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    exists = db.execute(
        text("SELECT id FROM ambulances WHERE id = :id"), {"id": ambulance_id}
    ).first()
    if exists is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ambulance not found.")

    updates = {}
    if payload.ambulance_type is not None:
        updates["ambulance_type"] = payload.ambulance_type.value
    if payload.hospital_name is not None:
        updates["hospital_name"] = payload.hospital_name
    if payload.zone is not None:
        updates["zone"] = payload.zone
    if payload.contact_phone is not None:
        updates["contact_phone"] = payload.contact_phone
    if payload.status is not None:
        updates["status"] = payload.status.value
    if payload.driver_user_id is not None:
        updates["driver_user_id"] = payload.driver_user_id
    if payload.verified is not None:
        updates["verified"] = payload.verified

    if updates:
        set_clause = ", ".join(f"{col} = :{col}" for col in updates)
        db.execute(
            text(f"UPDATE ambulances SET {set_clause} WHERE id = :id"),
            {**updates, "id": ambulance_id},
        )
        db.commit()
    return {"status": "success", "ambulance_id": ambulance_id}


@router.delete("/ambulances/{ambulance_id}")
def delete_ambulance(
    ambulance_id: UUID,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    deleted = db.execute(
        text("DELETE FROM ambulances WHERE id = :id"), {"id": ambulance_id}
    )
    if deleted.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ambulance not found.")
    db.commit()
    return {"status": "success"}


@router.get("/emergency-requests")
def admin_list_emergency_requests(
    status_filter: str = Query(default="ALL"),
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    where_clause = ""
    params: dict = {}
    if status_filter.upper() != "ALL":
        where_clause = "WHERE e.status = :status_filter"
        params["status_filter"] = status_filter.upper()

    rows = db.execute(
        text(
            f"""
            SELECT e.id, e.requester_id, u.full_name AS requester_name,
                   e.emergency_type, e.pickup_address, e.zone, e.contact_phone,
                   e.patient_note, e.latitude, e.longitude, e.status,
                   e.assigned_ambulance_id, e.assigned_driver_id, e.admin_note,
                   e.created_at, e.updated_at,
                   a.registration_number AS ambulance_reg,
                   a.hospital_name AS ambulance_hospital,
                   d.full_name AS driver_name, d.phone AS driver_phone
            FROM emergency_requests AS e
            JOIN users AS u ON u.id = e.requester_id
            LEFT JOIN ambulances AS a ON a.id = e.assigned_ambulance_id
            LEFT JOIN users AS d ON d.id = e.assigned_driver_id
            {where_clause}
            ORDER BY FIELD(e.status, 'REQUESTED', 'DISPATCHED', 'EN_ROUTE', 'COMPLETED', 'CANCELLED'),
                     e.created_at DESC
            LIMIT 100
            """
        ),
        params,
    ).mappings().all()
    return {"requests": [serialize_row(row) for row in rows]}


@router.post("/emergency-requests/{request_id}/dispatch")
def admin_dispatch_emergency(
    request_id: UUID,
    payload: EmergencyDispatchUpdate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    current = db.execute(
        text("SELECT id, assigned_ambulance_id FROM emergency_requests WHERE id = :id"),
        {"id": request_id},
    ).mappings().first()
    if current is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Emergency request not found.")

    assigned_driver_id = None
    assigned_ambulance_id = payload.assigned_ambulance_id or current["assigned_ambulance_id"]
    if assigned_ambulance_id is not None:
        amb = db.execute(
            text("SELECT id, driver_user_id FROM ambulances WHERE id = :id"),
            {"id": assigned_ambulance_id},
        ).mappings().first()
        if amb is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ambulance not found.")
        assigned_driver_id = amb["driver_user_id"]
        if payload.status in {EmergencyStatus.DISPATCHED, EmergencyStatus.EN_ROUTE}:
            db.execute(
                text("UPDATE ambulances SET status = 'ON_DUTY' WHERE id = :id"),
                {"id": assigned_ambulance_id},
            )
        elif payload.status in {EmergencyStatus.COMPLETED, EmergencyStatus.CANCELLED}:
            db.execute(
                text("UPDATE ambulances SET status = 'AVAILABLE' WHERE id = :id"),
                {"id": assigned_ambulance_id},
            )

    db.execute(
        text(
            """
            UPDATE emergency_requests
            SET status = :status,
                assigned_ambulance_id = :ambulance_id,
                assigned_driver_id = :driver_id,
                admin_note = :admin_note
            WHERE id = :id
            """
        ),
        {
            "id": request_id,
            "status": payload.status.value,
            "ambulance_id": assigned_ambulance_id,
            "driver_id": assigned_driver_id,
            "admin_note": payload.admin_note,
        },
    )
    db.commit()
    return {"status": "success", "request_id": request_id, "new_status": payload.status.value}


@router.get("/observations")
def admin_list_observations(
    status_filter: str = Query(default="ALL"),
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    where_clause = ""
    params: dict = {}
    if status_filter.upper() != "ALL":
        where_clause = "WHERE o.status = :status_filter"
        params["status_filter"] = status_filter.upper()

    rows = db.execute(
        text(
            f"""
            SELECT o.id, o.reporter_id, u.full_name AS reporter_name,
                   o.bus_number, o.route_name, o.issue_type, o.description,
                   o.image_url, o.latitude, o.longitude, o.status,
                   o.created_at, o.review_note, o.fine_amount_bdt,
                   o.bonus_points_awarded, r.full_name AS reviewer_name
            FROM bus_observations AS o
            JOIN users AS u ON u.id = o.reporter_id
            LEFT JOIN users AS r ON r.id = o.reviewed_by
            {where_clause}
            ORDER BY o.created_at DESC
            LIMIT 100
            """
        ),
        params,
    ).mappings().all()
    return {"observations": [serialize_row(row) for row in rows]}


@router.post("/observations/{observation_id}/review")
def admin_review_observation(
    observation_id: UUID,
    payload: AdminObservationReviewRequest,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if payload.decision == ObservationDecision.REJECTED and payload.fine_amount_bdt:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A fine can only be recorded for a verified report.",
        )

    obs = db.execute(
        text("SELECT reporter_id, status FROM bus_observations WHERE id = :id"),
        {"id": observation_id},
    ).mappings().first()
    if obs is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Observation not found.")
    if obs["status"] != "PENDING":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Observation has already been reviewed.")

    bonus = VERIFIED_REPORT_BONUS if payload.decision == ObservationDecision.VERIFIED else 0
    db.execute(
        text(
            """
            UPDATE bus_observations
            SET status = :decision,
                reviewed_at = CURRENT_TIMESTAMP,
                review_note = :review_note,
                fine_amount_bdt = :fine_amount_bdt,
                bonus_points_awarded = :bonus
            WHERE id = :id
            """
        ),
        {
            "id": observation_id,
            "decision": payload.decision.value,
            "review_note": payload.review_note or "Reviewed by Administrator",
            "fine_amount_bdt": str(payload.fine_amount_bdt),
            "bonus": bonus,
        },
    )
    if bonus:
        award_points(db, UUID(str(obs["reporter_id"])), bonus)
    db.commit()
    return {"status": "success", "observation_id": observation_id, "decision": payload.decision.value}


@router.get("/routes")
def admin_list_routes(
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        text("SELECT * FROM transit_routes ORDER BY active DESC, route_name ASC")
    ).mappings().all()
    return {"routes": [serialize_row(row) for row in rows]}


@router.post("/routes", status_code=status.HTTP_201_CREATED)
def admin_create_route(
    payload: RouteCreate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    try:
        db.execute(
            text(
                """
                INSERT INTO transit_routes
                    (route_name, start_point, end_point, fare_range_bdt, distance_km, checkpoints, active)
                VALUES
                    (:route_name, :start_point, :end_point, :fare_range_bdt, :distance_km, :checkpoints, :active)
                """
            ),
            payload.model_dump(),
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Route already exists.") from exc
    return {"status": "success", "route_name": payload.route_name}


@router.patch("/routes/{route_id}")
def admin_update_route(
    route_id: int,
    payload: RouteUpdate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    if updates:
        set_clause = ", ".join(f"{k} = :{k}" for k in updates)
        res = db.execute(
            text(f"UPDATE transit_routes SET {set_clause} WHERE id = :id"),
            {**updates, "id": route_id},
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Route not found.")
        db.commit()
    return {"status": "success"}


@router.delete("/routes/{route_id}")
def admin_delete_route(
    route_id: int,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    res = db.execute(text("DELETE FROM transit_routes WHERE id = :id"), {"id": route_id})
    if res.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Route not found.")
    db.commit()
    return {"status": "success"}


@router.get("/stations")
def admin_list_stations(
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        text("SELECT * FROM police_stations ORDER BY verified DESC, area ASC, name ASC")
    ).mappings().all()
    return {"stations": [serialize_row(row) for row in rows]}


@router.post("/stations", status_code=status.HTTP_201_CREATED)
def admin_create_station(
    payload: PoliceStationCreate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    db.execute(
        text(
            """
            INSERT INTO police_stations (name, address, area, phone, latitude, longitude, verified)
            VALUES (:name, :address, :area, :phone, :latitude, :longitude, :verified)
            """
        ),
        payload.model_dump(),
    )
    db.commit()
    return {"status": "success", "name": payload.name}


@router.patch("/stations/{station_id}")
def admin_update_station(
    station_id: int,
    payload: PoliceStationUpdate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    if updates:
        set_clause = ", ".join(f"{k} = :{k}" for k in updates)
        res = db.execute(
            text(f"UPDATE police_stations SET {set_clause} WHERE id = :id"),
            {**updates, "id": station_id},
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Station not found.")
        db.commit()
    return {"status": "success"}


@router.delete("/stations/{station_id}")
def admin_delete_station(
    station_id: int,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    res = db.execute(text("DELETE FROM police_stations WHERE id = :id"), {"id": station_id})
    if res.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Station not found.")
    db.commit()
    return {"status": "success"}


@router.get("/hotlines")
def admin_list_hotlines(
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        text("SELECT * FROM emergency_hotlines ORDER BY verified DESC, service_name ASC")
    ).mappings().all()
    return {"hotlines": [serialize_row(row) for row in rows]}


@router.post("/hotlines", status_code=status.HTTP_201_CREATED)
def admin_create_hotline(
    payload: EmergencyHotlineCreate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    try:
        db.execute(
            text(
                """
                INSERT INTO emergency_hotlines
                    (code, service_name, phone_number, situations, keywords, source_url, verified, active)
                VALUES
                    (:code, :service_name, :phone_number, :situations, :keywords, :source_url, :verified, :active)
                """
            ),
            payload.model_dump(),
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Hotline code already exists.") from exc
    return {"status": "success", "code": payload.code}


@router.patch("/hotlines/{code}")
def admin_update_hotline(
    code: str,
    payload: EmergencyHotlineUpdate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    if updates:
        set_clause = ", ".join(f"{k} = :{k}" for k in updates)
        res = db.execute(
            text(f"UPDATE emergency_hotlines SET {set_clause} WHERE code = :code"),
            {**updates, "code": code},
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Hotline not found.")
        db.commit()
    return {"status": "success"}


@router.get("/faqs")
def admin_list_faqs(
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(text("SELECT * FROM emergency_faqs ORDER BY id DESC")).mappings().all()
    return {"faqs": [serialize_row(row) for row in rows]}


@router.post("/faqs", status_code=status.HTTP_201_CREATED)
def admin_create_faq(
    payload: EmergencyFaqCreate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    db.execute(
        text(
            """
            INSERT INTO emergency_faqs (category, question, answer, keywords, source_url, verified, active)
            VALUES (:category, :question, :answer, :keywords, :source_url, :verified, :active)
            """
        ),
        payload.model_dump(),
    )
    db.commit()
    return {"status": "success"}


@router.patch("/faqs/{faq_id}")
def admin_update_faq(
    faq_id: int,
    payload: EmergencyFaqUpdate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    updates = {k: v for k, v in payload.model_dump().items() if v is not None}
    if updates:
        set_clause = ", ".join(f"{k} = :{k}" for k in updates)
        res = db.execute(
            text(f"UPDATE emergency_faqs SET {set_clause} WHERE id = :id"),
            {**updates, "id": faq_id},
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="FAQ not found.")
        db.commit()
    return {"status": "success"}


@router.get("/announcements")
def admin_list_announcements(
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        text("SELECT * FROM system_announcements ORDER BY created_at DESC LIMIT 50")
    ).mappings().all()
    return {"announcements": [serialize_row(row) for row in rows]}


@router.post("/announcements", status_code=status.HTTP_201_CREATED)
def admin_create_announcement(
    payload: AnnouncementCreate,
    admin_email: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    db.execute(
        text(
            """
            INSERT INTO system_announcements
                (title, message, severity, target_role, active, created_by)
            VALUES
                (:title, :message, :severity, :target_role, :active, :created_by)
            """
        ),
        {
            "title": payload.title,
            "message": payload.message,
            "severity": payload.severity.value,
            "target_role": payload.target_role.value,
            "active": payload.active,
            "created_by": admin_email,
        },
    )
    db.commit()
    return {"status": "success"}


@router.patch("/announcements/{announcement_id}")
def admin_update_announcement(
    announcement_id: int,
    payload: AnnouncementUpdate,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    updates = {}
    if payload.active is not None:
        updates["active"] = payload.active
    if payload.severity is not None:
        updates["severity"] = payload.severity.value
    if updates:
        set_clause = ", ".join(f"{k} = :{k}" for k in updates)
        res = db.execute(
            text(f"UPDATE system_announcements SET {set_clause} WHERE id = :id"),
            {**updates, "id": announcement_id},
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found.")
        db.commit()
    return {"status": "success"}


@router.delete("/announcements/{announcement_id}")
def admin_delete_announcement(
    announcement_id: int,
    _: str = Depends(require_admin),
    db: Session = Depends(get_db),
):
    res = db.execute(
        text("DELETE FROM system_announcements WHERE id = :id"),
        {"id": announcement_id},
    )
    if res.rowcount == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found.")
    db.commit()
    return {"status": "success"}
