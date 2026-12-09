from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from auth import get_current_user_id
from database import get_db
from helpers import DEFAULT_DRIVER_ROUTES, get_level, get_user_profile, serialize_row
from safety_assistant import nearby_stations
from schemas import (
    AmbulanceSelfStatusUpdate,
    AmbulanceStatus,
    DriverChecklistCreate,
    EmergencyRequestCreate,
    EmergencyStatus,
    UserRole,
)

router = APIRouter(prefix="/api/v1", tags=["Portals & Operations"])


@router.get("/routes")
def list_public_routes(db: Session = Depends(get_db)):
    try:
        rows = db.execute(
            text(
                """
                SELECT r.id, r.route_name, r.start_point, r.end_point,
                       r.fare_range_bdt, r.distance_km, r.checkpoints,
                       COUNT(o.id) AS total_reports
                FROM transit_routes AS r
                LEFT JOIN bus_observations AS o ON o.route_name = r.route_name
                WHERE r.active = TRUE
                GROUP BY r.id, r.route_name, r.start_point, r.end_point,
                         r.fare_range_bdt, r.distance_km, r.checkpoints
                ORDER BY r.route_name ASC
                """
            )
        ).mappings().all()
        return {"routes": [serialize_row(row) for row in rows]}
    except SQLAlchemyError:
        return {
            "routes": [
                {
                    "id": idx + 1,
                    "route_name": route,
                    "start_point": route.split("–")[0].strip(),
                    "end_point": route.split("–")[-1].strip(),
                    "fare_range_bdt": "15 - 45 BDT",
                    "distance_km": 12.0,
                    "checkpoints": 3,
                    "total_reports": 0,
                }
                for idx, route in enumerate(DEFAULT_DRIVER_ROUTES)
            ]
        }


@router.get("/announcements")
def list_announcements(
    role: str = Query(default="ALL"),
    db: Session = Depends(get_db),
):
    target = role.strip().upper()
    rows = db.execute(
        text(
            """
            SELECT id, title, message, severity, target_role, created_at
            FROM system_announcements
            WHERE active = TRUE AND (target_role = 'ALL' OR target_role = :target)
            ORDER BY FIELD(severity, 'URGENT', 'WARNING', 'INFO'), created_at DESC
            LIMIT 10
            """
        ),
        {"target": target},
    ).mappings().all()
    return {"announcements": [serialize_row(row) for row in rows]}


@router.get("/stations/nearby")
def find_nearby_stations(
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        text(
            """
            SELECT id, name, address, area, phone, latitude, longitude
            FROM police_stations
            WHERE verified = TRUE
            """
        )
    ).mappings().all()
    stations = nearby_stations(latitude, longitude, [dict(row) for row in rows])
    return {"stations": stations}


@router.get("/ambulances/available")
def list_available_ambulances(
    zone: str = Query(default=""),
    db: Session = Depends(get_db),
):
    where = "WHERE a.verified = TRUE AND a.status = 'AVAILABLE'"
    params = {}
    if zone.strip():
        where += " AND LOWER(a.zone) LIKE :zone"
        params["zone"] = f"%{zone.strip().lower()}%"

    rows = db.execute(
        text(
            f"""
            SELECT a.id, a.registration_number, a.ambulance_type,
                   a.hospital_name, a.zone, a.contact_phone, a.status,
                   u.full_name AS driver_name
            FROM ambulances AS a
            LEFT JOIN users AS u ON u.id = a.driver_user_id
            {where}
            ORDER BY a.zone ASC, a.ambulance_type ASC
            """
        ),
        params,
    ).mappings().all()
    return {"ambulances": [serialize_row(row) for row in rows]}


@router.get("/public/overview")
def public_overview(db: Session = Depends(get_db)):
    available_ambulances = db.execute(
        text("SELECT COUNT(*) FROM ambulances WHERE verified = TRUE AND status = 'AVAILABLE'")
    ).scalar_one()
    verified_stations = db.execute(
        text("SELECT COUNT(*) FROM police_stations WHERE verified = TRUE")
    ).scalar_one()
    active_routes = db.execute(
        text("SELECT COUNT(*) FROM transit_routes WHERE active = TRUE")
    ).scalar_one()
    return {
        "available_ambulances": available_ambulances,
        "verified_stations": verified_stations,
        "active_routes": active_routes,
    }


@router.post("/emergency/requests", status_code=status.HTTP_201_CREATED)
def create_emergency_request(
    payload: EmergencyRequestCreate,
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    get_user_profile(db, current_user_id)
    request_id = uuid4()
    db.execute(
        text(
            """
            INSERT INTO emergency_requests
                (id, requester_id, emergency_type, pickup_address, zone,
                 contact_phone, patient_note, latitude, longitude, status)
            VALUES
                (:id, :requester_id, :emergency_type, :pickup_address, :zone,
                 :contact_phone, :patient_note, :latitude, :longitude, 'REQUESTED')
            """
        ),
        {
            "id": request_id,
            "requester_id": current_user_id,
            "emergency_type": payload.emergency_type.value,
            "pickup_address": payload.pickup_address,
            "zone": payload.zone,
            "contact_phone": payload.contact_phone,
            "patient_note": payload.patient_note,
            "latitude": payload.latitude,
            "longitude": payload.longitude,
        },
    )
    db.commit()
    return {
        "status": "success",
        "request_id": request_id,
        "request_status": "REQUESTED",
        "message": "Emergency request logged. In immediate life-threatening danger, call 999.",
    }


@router.get("/emergency/requests/my")
def my_emergency_requests(
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        text(
            """
            SELECT e.id, e.emergency_type, e.pickup_address, e.zone,
                   e.contact_phone, e.patient_note, e.latitude, e.longitude,
                   e.status, e.admin_note, e.created_at, e.updated_at,
                   a.registration_number AS ambulance_reg,
                   a.ambulance_type AS ambulance_type,
                   a.hospital_name AS ambulance_hospital,
                   a.contact_phone AS ambulance_phone,
                   d.full_name AS driver_name,
                   d.phone AS driver_phone
            FROM emergency_requests AS e
            LEFT JOIN ambulances AS a ON a.id = e.assigned_ambulance_id
            LEFT JOIN users AS d ON d.id = e.assigned_driver_id
            WHERE e.requester_id = :user_id
            ORDER BY e.created_at DESC
            LIMIT 25
            """
        ),
        {"user_id": current_user_id},
    ).mappings().all()
    return {"requests": [serialize_row(row) for row in rows]}


@router.post("/emergency/requests/{request_id}/cancel")
def cancel_my_emergency_request(
    request_id: UUID,
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    row = db.execute(
        text("SELECT requester_id, status FROM emergency_requests WHERE id = :id"),
        {"id": request_id},
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found.")
    if str(row["requester_id"]) != str(current_user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not your request.")
    if row["status"] not in {"REQUESTED", "DISPATCHED"}:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot cancel this request now.")

    db.execute(
        text("UPDATE emergency_requests SET status = 'CANCELLED' WHERE id = :id"),
        {"id": request_id},
    )
    db.commit()
    return {"status": "success"}


@router.get("/citizen/profile-stats")
def citizen_profile_stats(
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    counts = db.execute(
        text(
            """
            SELECT COUNT(*) AS total_reports,
                   SUM(CASE WHEN status = 'VERIFIED' THEN 1 ELSE 0 END) AS verified_reports,
                   SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pending_reports,
                   COALESCE(SUM(bonus_points_awarded), 0) AS bonus_points
            FROM bus_observations
            WHERE reporter_id = :user_id
            """
        ),
        {"user_id": current_user_id},
    ).mappings().first()
    sos_count = db.execute(
        text("SELECT COUNT(*) FROM emergency_requests WHERE requester_id = :user_id"),
        {"user_id": current_user_id},
    ).scalar_one()

    total_points = profile["total_points"]
    level, title = get_level(total_points)
    next_threshold = 100 if total_points < 100 else (level * 100)
    prev_threshold = 0 if level == 1 else (level - 1) * 100
    progress_pct = (
        min(100, round(100 * (total_points - prev_threshold) / max(1, next_threshold - prev_threshold)))
        if next_threshold > prev_threshold
        else 100
    )

    total_reports = int(counts["total_reports"] or 0)
    verified_reports = int(counts["verified_reports"] or 0)
    badges = [
        {"code": "FIRST_REPORT", "label": "প্রথম রিপোর্ট", "earned": total_reports >= 1},
        {"code": "VERIFIED_WATCHER", "label": "যাচাইকৃত পর্যবেক্ষক", "earned": verified_reports >= 1},
        {"code": "CIVIC_ALLY", "label": "সচেতন নাগরিক (১০০+ XP)", "earned": total_points >= 100},
        {"code": "GUARDIAN", "label": "নগর প্রহরী (৫+ যাচাইকৃত)", "earned": verified_reports >= 5},
    ]
    return {
        "total_points": total_points,
        "current_level": level,
        "level_title": title,
        "next_level_points": next_threshold,
        "progress_pct": progress_pct,
        "total_reports": total_reports,
        "verified_reports": verified_reports,
        "pending_reports": int(counts["pending_reports"] or 0),
        "bonus_points": int(counts["bonus_points"] or 0),
        "sos_requests": sos_count,
        "badges": badges,
    }


@router.get("/police/emergency-incidents")
def police_emergency_incidents(
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    if profile["user_role"] != UserRole.POLICE.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only POLICE users can view emergency coordination incidents.",
        )
    rows = db.execute(
        text(
            """
            SELECT e.id, e.emergency_type, e.pickup_address, e.zone,
                   e.patient_note, e.latitude, e.longitude, e.status,
                   e.created_at, a.registration_number AS ambulance_reg,
                   a.hospital_name AS ambulance_hospital
            FROM emergency_requests AS e
            LEFT JOIN ambulances AS a ON a.id = e.assigned_ambulance_id
            WHERE e.status IN ('REQUESTED', 'DISPATCHED', 'EN_ROUTE')
            ORDER BY e.created_at DESC
            LIMIT 50
            """
        )
    ).mappings().all()
    return {"incidents": [serialize_row(row) for row in rows]}


@router.get("/driver/trips")
def list_driver_trips(
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    if profile["user_role"] != UserRole.DRIVER.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only DRIVER users can view their trip log.",
        )
    rows = db.execute(
        text(
            """
            SELECT id, bus_number, route_name, status, safety_score, rating,
                   started_at, completed_at
            FROM driver_trips
            WHERE driver_id = :driver_id
            ORDER BY started_at DESC
            LIMIT 30
            """
        ),
        {"driver_id": current_user_id},
    ).mappings().all()
    return {"trips": [serialize_row(row) for row in rows]}


@router.get("/driver/checklists")
def list_driver_checklists(
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    if profile["user_role"] != UserRole.DRIVER.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only DRIVER users can view checklists.",
        )
    rows = db.execute(
        text(
            """
            SELECT * FROM driver_checklists
            WHERE driver_id = :driver_id
            ORDER BY created_at DESC
            LIMIT 20
            """
        ),
        {"driver_id": current_user_id},
    ).mappings().all()
    return {"checklists": [serialize_row(row) for row in rows]}


@router.post("/driver/checklists", status_code=status.HTTP_201_CREATED)
def submit_driver_checklist(
    payload: DriverChecklistCreate,
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    if profile["user_role"] != UserRole.DRIVER.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only DRIVER users can submit checklists.",
        )
    checklist_id = uuid4()
    db.execute(
        text(
            """
            INSERT INTO driver_checklists
                (id, driver_id, bus_number, route_name, brakes_ok, lights_horn_ok,
                 first_aid_ok, female_seats_clear, fare_chart_visible, notes)
            VALUES
                (:id, :driver_id, :bus_number, :route_name, :brakes_ok, :lights_horn_ok,
                 :first_aid_ok, :female_seats_clear, :fare_chart_visible, :notes)
            """
        ),
        {
            "id": checklist_id,
            "driver_id": current_user_id,
            **payload.model_dump(),
        },
    )
    db.commit()
    return {"status": "success", "checklist_id": checklist_id}


@router.get("/ambulance/me")
def ambulance_operator_profile(
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    if profile["user_role"] != UserRole.AMBULANCE.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only AMBULANCE accounts can access the Ambulance Portal.",
        )
    ambulance = db.execute(
        text("SELECT * FROM ambulances WHERE driver_user_id = :user_id LIMIT 1"),
        {"user_id": current_user_id},
    ).mappings().first()
    return {
        "ambulance": serialize_row(ambulance) if ambulance else None,
        "operator": {
            "id": current_user_id,
            "full_name": profile["full_name"],
            "phone": profile["phone"],
            "assigned_zone": profile["assigned_zone"],
            "license_number": profile["license_number"],
            "assigned_vehicle": profile["assigned_vehicle"],
        },
    }


@router.patch("/ambulance/status")
def update_my_ambulance_status(
    payload: AmbulanceSelfStatusUpdate,
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    if profile["user_role"] != UserRole.AMBULANCE.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only AMBULANCE accounts can update ambulance status.",
        )
    res = db.execute(
        text("UPDATE ambulances SET status = :status WHERE driver_user_id = :user_id"),
        {"status": payload.status.value, "user_id": current_user_id},
    )
    if res.rowcount == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No ambulance vehicle is linked to your account yet. Contact Admin.",
        )
    db.commit()
    return {"status": "success", "ambulance_status": payload.status.value}


@router.get("/ambulance/requests")
def ambulance_dispatch_queue(
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    if profile["user_role"] != UserRole.AMBULANCE.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only AMBULANCE accounts can view dispatch requests.",
        )
    rows = db.execute(
        text(
            """
            SELECT e.id, e.emergency_type, e.pickup_address, e.zone,
                   e.contact_phone, e.patient_note, e.latitude, e.longitude,
                   e.status, e.assigned_ambulance_id, e.assigned_driver_id,
                   e.admin_note, e.created_at, e.updated_at,
                   u.full_name AS requester_name
            FROM emergency_requests AS e
            JOIN users AS u ON u.id = e.requester_id
            WHERE e.status = 'REQUESTED'
               OR e.assigned_driver_id = :user_id
            ORDER BY FIELD(e.status, 'DISPATCHED', 'EN_ROUTE', 'REQUESTED', 'COMPLETED', 'CANCELLED'),
                     e.created_at DESC
            LIMIT 50
            """
        ),
        {"user_id": current_user_id},
    ).mappings().all()
    return {"requests": [serialize_row(row) for row in rows]}


@router.post("/ambulance/requests/{request_id}/status")
def ambulance_update_request_status(
    request_id: UUID,
    new_status: EmergencyStatus = Query(...),
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    if profile["user_role"] != UserRole.AMBULANCE.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only AMBULANCE accounts can update dispatch requests.",
        )
    if new_status == EmergencyStatus.CANCELLED:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ambulance operators cannot cancel a citizen request.",
        )

    amb = db.execute(
        text("SELECT id FROM ambulances WHERE driver_user_id = :user_id LIMIT 1"),
        {"user_id": current_user_id},
    ).mappings().first()
    if amb is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No ambulance vehicle is assigned to your account.",
        )

    req_row = db.execute(
        text("SELECT status, assigned_driver_id FROM emergency_requests WHERE id = :id"),
        {"id": request_id},
    ).mappings().first()
    if req_row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found.")

    if req_row["status"] == "REQUESTED" and new_status == EmergencyStatus.DISPATCHED:
        db.execute(
            text(
                """
                UPDATE emergency_requests
                SET status = 'DISPATCHED',
                    assigned_ambulance_id = :amb_id,
                    assigned_driver_id = :driver_id
                WHERE id = :id AND status = 'REQUESTED'
                """
            ),
            {"id": request_id, "amb_id": amb["id"], "driver_id": current_user_id},
        )
        db.execute(
            text("UPDATE ambulances SET status = 'ON_DUTY' WHERE id = :amb_id"),
            {"amb_id": amb["id"]},
        )
    else:
        if str(req_row["assigned_driver_id"]) != str(current_user_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This request is assigned to another ambulance.",
            )
        db.execute(
            text("UPDATE emergency_requests SET status = :status WHERE id = :id"),
            {"status": new_status.value, "id": request_id},
        )
        if new_status == EmergencyStatus.COMPLETED:
            db.execute(
                text("UPDATE ambulances SET status = 'AVAILABLE' WHERE id = :amb_id"),
                {"amb_id": amb["id"]},
            )
        elif new_status == EmergencyStatus.EN_ROUTE:
            db.execute(
                text("UPDATE ambulances SET status = 'ON_DUTY' WHERE id = :amb_id"),
                {"amb_id": amb["id"]},
            )
    db.commit()
    return {"status": "success", "request_id": request_id, "new_status": new_status.value}
