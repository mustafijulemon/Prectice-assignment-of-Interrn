import hashlib
import logging
import os
import re
import secrets
import smtplib
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session

from admin_auth import (
    ADMIN_COOKIE_NAME,
    admin_configuration,
    admin_subject,
    admin_totp_secret,
)
from admin_routes import router as admin_router
from auth import (
    DUMMY_PASSWORD_HASH,
    TOKEN_LIFETIME_SECONDS,
    create_access_token,
    decode_access_token,
    get_current_user_id,
    hash_password,
    verify_password,
)
from database import get_db
from helpers import (
    DEFAULT_DRIVER_ROUTES,
    VERIFIED_REPORT_BONUS,
    authenticated_user,
    award_points,
    cookie_samesite,
    get_level,
    get_user_profile,
    require_same_user,
    serialize_row,
)
from message_crypto import decrypt_message, encrypt_message, validate_encryption_key
from portal_routes import router as portal_router
from safety_assistant import answer as answer_safety_question
from safety_assistant import nearby_stations
from schemas import (
    ChatMessageCreate,
    AdminLogin,
    DriverTripComplete,
    DriverTripStart,
    ObservationCreate,
    ObservationDecision,
    ObservationReviewRequest,
    PasswordResetComplete,
    PasswordResetRequest,
    RoleTransitionRequest,
    UserLogin,
    UserRegister,
    UserRole,
)
from security import (
    RESET_TOKEN_SECONDS,
    clear_login_failures,
    email_delivery_configured,
    ensure_login_allowed,
    password_reset_link,
    record_device_login,
    record_login_failure,
    send_email,
    verify_totp,
)

LOGGER = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    validate_encryption_key()
    if os.environ.get("APP_ENV") == "production":
        if not email_delivery_configured():
            raise RuntimeError("SMTP settings are required in production for account security email.")
        admin_email, admin_password_hash = admin_configuration()
        if admin_email and admin_password_hash and not admin_totp_secret():
            raise RuntimeError("SMARTTRANSIT_ADMIN_TOTP_SECRET is required for production admin access.")
    yield


app = FastAPI(
    title="SmartTransit AI API",
    description=(
        "Decoupled FastAPI backend for SmartTransit User Portal and Admin Control Center."
    ),
    version="2.0.0",
    lifespan=lifespan,
)

DEFAULT_CORS_ORIGINS = (
    "http://127.0.0.1:5173,"
    "http://localhost:5173,"
    "http://127.0.0.1:5174,"
    "http://localhost:5174"
)
cors_origins = [
    origin.strip()
    for origin in os.environ.get("SMARTTRANSIT_CORS_ORIGINS", DEFAULT_CORS_ORIGINS).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers_and_csrf(request: Request, call_next):
    origin = request.headers.get("origin")
    if (
        request.url.path.startswith("/api/")
        and request.method not in {"GET", "HEAD", "OPTIONS"}
        and origin
        and origin not in cors_origins
    ):
        response = JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={"detail": "Request origin is not allowed."},
        )
    else:
        response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(self)"
    if request.url.path.startswith("/api/"):
        response.headers["Content-Security-Policy"] = (
            "default-src 'none'; frame-ancestors 'none'"
        )
    if os.environ.get("APP_ENV") == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


app.include_router(admin_router)
app.include_router(portal_router)


@app.exception_handler(OperationalError)
async def handle_database_unavailable(_, exc: OperationalError):
    LOGGER.exception("Database request failed: %s", exc.__class__.__name__)
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={
            "detail": (
                "MySQL is unavailable. Start MySQL in XAMPP and verify DATABASE_URL."
            )
        },
    )


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key="smarttransit_session",
        value=token,
        max_age=TOKEN_LIFETIME_SECONDS,
        httponly=True,
        secure=os.environ.get("APP_ENV") == "production",
        samesite=cookie_samesite(),
        path="/",
    )


def set_admin_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=ADMIN_COOKIE_NAME,
        value=token,
        max_age=TOKEN_LIFETIME_SECONDS,
        httponly=True,
        secure=os.environ.get("APP_ENV") == "production",
        samesite=cookie_samesite(),
        path="/",
    )


def find_police_contacts(db: Session, message: str) -> list[dict]:
    stop_words = {
        "the", "and", "for", "from", "phone", "number", "contact", "police",
        "station", "thana", "duty", "officer", "oc", "please", "tell", "me",
    }
    terms = [
        term
        for term in re.findall(r"[a-z0-9]+", message.casefold())
        if len(term) >= 3 and term not in stop_words
    ][:5]
    if not terms:
        return []

    predicates = []
    parameters = {}
    for index, term in enumerate(terms):
        predicates.append(f"station_name LIKE :term_{index}")
        parameters[f"term_{index}"] = f"%{term}%"
    parameters["source_url"] = (
        "https://www.police.gov.bd/en/contacts_of_bangladesh_police_-pdf"
    )
    rows = db.execute(
        text(
            """
            SELECT unit_name, station_name, designation, official_phone,
                   listed_phone, new_phone, source_published_on
            FROM police_contacts
            WHERE source_url = :source_url
              AND ("""
            + " OR ".join(predicates)
            + """)
            ORDER BY station_name
            LIMIT 5
            """
        ),
        parameters,
    ).mappings().all()
    return [dict(row) for row in rows]


@app.get("/", include_in_schema=False)
def api_root():
    return {
        "service": "SmartTransit AI Backend API",
        "status": "running",
        "docs": "/docs",
        "health": "/api/v1/health",
    }


@app.get("/api/v1/health")
def health_check(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    email, password_hash = admin_configuration()
    return {
        "status": "ok",
        "database": "connected",
        "admin_configured": bool(email and password_hash),
        "email_configured": email_delivery_configured(),
    }


@app.post("/api/v1/admin/login")
def login_admin(
    user_data: AdminLogin,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    email, password_hash = admin_configuration()
    if email is None or password_hash is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Admin login is not configured. Run configure_admin.py locally.",
        )
    totp_secret = admin_totp_secret()
    if not totp_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Admin two-factor authentication is not configured. Run configure_admin.py.",
        )
    login_key = ensure_login_allowed(db, email, request)
    password_valid = verify_password(
        user_data.password,
        password_hash
        if str(user_data.email).casefold() == email.casefold()
        else DUMMY_PASSWORD_HASH,
    )
    second_factor_valid = verify_totp(totp_secret, user_data.totp_code)
    if (
        not password_valid
        or str(user_data.email).casefold() != email.casefold()
        or not second_factor_valid
    ):
        record_login_failure(db, login_key)
        ensure_login_allowed(db, email, request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Email, password, or authenticator code is incorrect.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    clear_login_failures(db, login_key)
    set_admin_session_cookie(response, create_access_token(admin_subject(email)))
    return {"status": "success", "admin_email": email}


@app.get("/api/v1/admin/session")
def read_admin_session(request: Request):
    email, password_hash = admin_configuration()
    if email is None or password_hash is None:
        return {"configured": False, "admin_email": None}
    try:
        authenticated_subject = decode_access_token(
            request.cookies.get(ADMIN_COOKIE_NAME, "")
        )
    except HTTPException:
        return {"configured": True, "admin_email": None}
    if authenticated_subject != admin_subject(email):
        return {"configured": True, "admin_email": None}
    return {"configured": True, "admin_email": email}


@app.post("/api/v1/admin/logout")
def logout_admin(response: Response):
    response.delete_cookie(
        ADMIN_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=os.environ.get("APP_ENV") == "production",
        samesite=cookie_samesite(),
    )
    return {"status": "success"}


@app.get("/api/v1/emergency/contacts")
def read_emergency_contacts(db: Session = Depends(get_db)):
    rows = db.execute(
        text(
            """
            SELECT code, service_name, phone_number, situations, source_url,
                   source_published_on, verified
            FROM emergency_hotlines
            WHERE active = TRUE
            ORDER BY verified DESC, service_name ASC
            """
        )
    ).mappings().all()
    return {
        "contacts": [
            {
                **dict(row),
                "source_published_on": (
                    row["source_published_on"].isoformat()
                    if row["source_published_on"]
                    else None
                ),
            }
            for row in rows
        ]
    }


@app.post("/api/v1/auth/register", status_code=status.HTTP_201_CREATED)
def register_user(
    user_data: UserRegister,
    response: Response,
    db: Session = Depends(get_db),
):
    duplicate = db.execute(
        text(
            """
            SELECT id FROM users
            WHERE email = :email
               OR phone = :phone
            LIMIT 1
            """
        ),
        {"email": user_data.email, "phone": user_data.phone},
    ).first()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email or phone number is already registered.",
        )

    user_id = uuid4()
    try:
        db.execute(
            text(
                """
                INSERT INTO users
                    (id, full_name, email, phone, profile_image_url,
                     user_role, password_hash, is_active, created_at)
                VALUES
                    (:id, :full_name, :email, :phone, :profile_image_url,
                     :user_role, :password_hash, TRUE, CURRENT_TIMESTAMP)
                """
            ),
            {
                "id": user_id,
                "full_name": user_data.full_name,
                "email": str(user_data.email),
                "phone": user_data.phone,
                "profile_image_url": (
                    str(user_data.profile_image_url)
                    if user_data.profile_image_url
                    else None
                ),
                "user_role": UserRole.CITIZEN.value,
                "password_hash": hash_password(user_data.password),
            },
        )
        db.execute(
            text(
                """
                INSERT INTO user_game_profiles
                    (user_id, total_points, current_level, is_police_eligible,
                     is_driver_trained, has_gov_license, updated_at)
                VALUES (:user_id, 0, 1, FALSE, FALSE, FALSE, CURRENT_TIMESTAMP)
                """
            ),
            {"user_id": user_id},
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email or phone number is already registered.",
        ) from exc

    profile = get_user_profile(db, user_id)
    token = create_access_token(user_id)
    set_session_cookie(response, token)
    return {
        "status": "success",
        "message": "User registered successfully.",
        "user": authenticated_user(user_id, profile),
    }


@app.post("/api/v1/auth/login")
def login_user(
    user_data: UserLogin,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    login_key = ensure_login_allowed(db, str(user_data.email), request)
    user = db.execute(
        text(
            """
            SELECT id, password_hash, is_active
            FROM users
            WHERE LOWER(email) = :email
            """
        ),
        {"email": str(user_data.email).lower()},
    ).mappings().first()
    stored_hash = user["password_hash"] if user is not None else DUMMY_PASSWORD_HASH
    if not verify_password(user_data.password, stored_hash) or user is None:
        record_login_failure(db, login_key)
        ensure_login_allowed(db, str(user_data.email), request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Email or password is incorrect.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user["is_active"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been suspended by an administrator.",
        )

    clear_login_failures(db, login_key)
    user_id = UUID(str(user["id"]))
    record_device_login(db, user_id, str(user_data.email), request)
    profile = get_user_profile(db, user_id)
    token = create_access_token(user_id)
    set_session_cookie(response, token)
    return {
        "status": "success",
        "user": authenticated_user(user_id, profile),
    }


@app.post("/api/v1/auth/password-reset/request", status_code=status.HTTP_202_ACCEPTED)
def request_password_reset(
    payload: PasswordResetRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    if not email_delivery_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Password recovery email is not configured. Contact the administrator.",
        )
    email = str(payload.email)
    reset_key = ensure_login_allowed(db, f"password-reset:{email}", request)
    record_login_failure(db, reset_key)
    ensure_login_allowed(db, f"password-reset:{email}", request)
    user = db.execute(
        text("SELECT id FROM users WHERE LOWER(email) = :email"),
        {"email": email},
    ).mappings().first()
    if user:
        raw_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(raw_token.encode("ascii")).hexdigest()
        expires_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(
            seconds=RESET_TOKEN_SECONDS
        )
        db.execute(
            text("DELETE FROM auth_password_resets WHERE user_id = :user_id"),
            {"user_id": user["id"]},
        )
        db.execute(
            text(
                "INSERT INTO auth_password_resets (token_hash, user_id, expires_at) "
                "VALUES (:token_hash, :user_id, :expires_at)"
            ),
            {
                "token_hash": token_hash,
                "user_id": user["id"],
                "expires_at": expires_at,
            },
        )
        db.commit()
        try:
            send_email(
                email,
                "Reset your SmartTransit password",
                "A password reset was requested for your SmartTransit account.\n\n"
                "Use this one-time link within 30 minutes:\n"
                f"{password_reset_link(raw_token)}\n\n"
                "If you did not request this, you can ignore this message.",
            )
        except RuntimeError:
            db.execute(
                text("DELETE FROM auth_password_resets WHERE token_hash = :token_hash"),
                {"token_hash": token_hash},
            )
            db.commit()
            LOGGER.warning("Password-reset email not sent because SMTP is not configured.")
        except (OSError, ValueError, smtplib.SMTPException):
            db.execute(
                text("DELETE FROM auth_password_resets WHERE token_hash = :token_hash"),
                {"token_hash": token_hash},
            )
            db.commit()
            LOGGER.exception("Unable to deliver password-reset email.")
    return {
        "message": (
            "If the address belongs to an account, password-reset instructions "
            "will be sent."
        )
    }


@app.post("/api/v1/auth/password-reset/complete")
def complete_password_reset(
    payload: PasswordResetComplete,
    db: Session = Depends(get_db),
):
    token_hash = hashlib.sha256(payload.token.encode("ascii")).hexdigest()
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    lock_clause = " FOR UPDATE" if db.bind.dialect.name == "mysql" else ""
    reset = db.execute(
        text(
            "SELECT user_id FROM auth_password_resets "
            "WHERE token_hash = :token_hash AND expires_at > :now" + lock_clause
        ),
        {"token_hash": token_hash, "now": now},
    ).mappings().first()
    if not reset:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This password-reset link is invalid or expired.",
        )
    db.execute(
        text("UPDATE users SET password_hash = :password_hash WHERE id = :user_id"),
        {"password_hash": hash_password(payload.password), "user_id": reset["user_id"]},
    )
    db.execute(
        text("DELETE FROM auth_password_resets WHERE token_hash = :token_hash"),
        {"token_hash": token_hash},
    )
    db.commit()
    return {"message": "Password updated. Sign in with your new password."}


@app.post("/api/v1/auth/logout")
def logout_user(response: Response):
    response.delete_cookie(
        "smarttransit_session",
        path="/",
        httponly=True,
        secure=os.environ.get("APP_ENV") == "production",
        samesite=cookie_samesite(),
    )
    return {"status": "success"}


@app.get("/api/v1/auth/me")
def read_current_user(
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    return authenticated_user(current_user_id, profile)


@app.get("/api/v1/auth/session")
def read_session(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    token = request.cookies.get("smarttransit_session")
    if token is None:
        return {"user": None}
    try:
        user_id = decode_access_token(token)
        profile = get_user_profile(db, user_id)
    except HTTPException:
        response.delete_cookie(
            "smarttransit_session",
            path="/",
            httponly=True,
            secure=os.environ.get("APP_ENV") == "production",
            samesite=cookie_samesite(),
        )
        return {"user": None}
    return {"user": authenticated_user(user_id, profile)}


@app.post("/api/v1/observations", status_code=status.HTTP_201_CREATED)
def submit_observation(
    observation: ObservationCreate,
    db: Session = Depends(get_db),
    current_user_id: UUID = Depends(get_current_user_id),
):
    require_same_user(current_user_id, observation.reporter_id)
    observation_id = uuid4()
    try:
        db.execute(
            text(
                """
                INSERT INTO bus_observations
                    (id, reporter_id, bus_number, route_name, issue_type, description,
                     image_url, latitude, longitude, status, created_at, review_note)
                VALUES
                    (:id, :reporter_id, :bus_number, :route_name, :issue_type, :description,
                     :image_url, :latitude, :longitude, 'PENDING', CURRENT_TIMESTAMP, '')
                """
            ),
            {
                "id": observation_id,
                "reporter_id": observation.reporter_id,
                "bus_number": observation.bus_number,
                "route_name": observation.route_name,
                "issue_type": observation.issue_type.value,
                "description": observation.description,
                "image_url": (
                    str(observation.image_url) if observation.image_url else None
                ),
                "latitude": observation.latitude,
                "longitude": observation.longitude,
            },
        )
        level = award_points(db, observation.reporter_id, 20)
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Reporter not found.",
        ) from exc

    return {
        "status": "success",
        "message": "Observation submitted for verification.",
        "observation_id": observation_id,
        "observation_status": "PENDING",
        "points_awarded": 20,
        "level": level,
    }


@app.post("/api/v1/user/promote-to-police")
def promote_to_police(
    request: RoleTransitionRequest,
    current_user_id: UUID = Depends(get_current_user_id),
):
    require_same_user(current_user_id, request.user_id)
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Police portal access must be assigned by an authorized administrator.",
    )


@app.post("/api/v1/driver/complete-training")
def complete_driver_training(
    request: RoleTransitionRequest,
    current_user_id: UUID = Depends(get_current_user_id),
):
    require_same_user(current_user_id, request.user_id)
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Driver portal access must be assigned by an authorized administrator.",
    )


@app.post("/api/v1/driver/issue-license")
def issue_driver_license(
    request: RoleTransitionRequest,
    current_user_id: UUID = Depends(get_current_user_id),
):
    require_same_user(current_user_id, request.user_id)
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Driver portal access must be assigned by an authorized administrator.",
    )


@app.get("/api/v1/user/profile")
def read_user_profile(
    user_id: UUID,
    db: Session = Depends(get_db),
    current_user_id: UUID = Depends(get_current_user_id),
):
    require_same_user(current_user_id, user_id)
    profile = get_user_profile(db, user_id)
    return authenticated_user(user_id, profile)


@app.get("/api/v1/observations")
def list_observations(
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user_id: UUID = Depends(get_current_user_id),
):
    rows = db.execute(
        text(
            """
            SELECT o.id, o.reporter_id,
                   o.bus_number, o.route_name, o.issue_type, o.description,
                   o.image_url, o.latitude, o.longitude, o.status, o.created_at,
                   o.review_note, o.fine_amount_bdt, o.bonus_points_awarded
            FROM bus_observations AS o
            WHERE o.reporter_id = :reporter_id
            ORDER BY o.created_at DESC
            LIMIT :limit
            """
        ),
        {"limit": limit, "reporter_id": current_user_id},
    ).mappings().all()
    return {"observations": [serialize_row(row) for row in rows]}


@app.get("/api/v1/police/observations")
def police_review_queue(
    user_id: UUID,
    status_filter: str = Query(default="PENDING"),
    db: Session = Depends(get_db),
    current_user_id: UUID = Depends(get_current_user_id),
):
    require_same_user(current_user_id, user_id)
    profile = get_user_profile(db, user_id)
    if profile["user_role"] != UserRole.POLICE.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only POLICE users can access the report review queue.",
        )

    where = "WHERE o.status = 'PENDING'"
    params: dict = {}
    if status_filter.upper() == "REVIEWED":
        where = "WHERE o.status IN ('VERIFIED', 'REJECTED')"
    elif status_filter.upper() in {"VERIFIED", "REJECTED", "PENDING"}:
        where = "WHERE o.status = :status_filter"
        params["status_filter"] = status_filter.upper()

    rows = db.execute(
        text(
            f"""
            SELECT o.id, o.reporter_id, u.full_name AS reporter_name,
                   o.bus_number, o.route_name, o.issue_type, o.description,
                   o.image_url, o.latitude, o.longitude, o.status,
                   o.review_note, o.fine_amount_bdt, o.created_at, o.reviewed_at
            FROM bus_observations AS o
            JOIN users AS u ON u.id = o.reporter_id
            {where}
            ORDER BY o.created_at DESC
            LIMIT 100
            """
        ),
        params,
    ).mappings().all()
    return {"observations": [serialize_row(row) for row in rows]}


@app.post("/api/v1/police/observations/{observation_id}/review")
def review_observation(
    observation_id: UUID,
    request: ObservationReviewRequest,
    db: Session = Depends(get_db),
    current_user_id: UUID = Depends(get_current_user_id),
):
    require_same_user(current_user_id, request.reviewer_id)
    profile = get_user_profile(db, request.reviewer_id)
    if profile["user_role"] != UserRole.POLICE.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only POLICE users can review observations.",
        )
    if request.decision == ObservationDecision.REJECTED and request.fine_amount_bdt:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A fine can only be recorded for a verified report.",
        )

    bonus_points = (
        VERIFIED_REPORT_BONUS
        if request.decision == ObservationDecision.VERIFIED
        else 0
    )
    try:
        report = db.execute(
            text(
                """
                SELECT reporter_id
                FROM bus_observations
                WHERE id = :observation_id AND status = 'PENDING'
                FOR UPDATE
                """
            ),
            {"observation_id": observation_id},
        ).first()
        if report is None:
            exists = db.execute(
                text("SELECT 1 FROM bus_observations WHERE id = :id"),
                {"id": observation_id},
            ).first()
            db.rollback()
            if exists is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Observation not found.",
                )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Observation has already been reviewed.",
            )

        reporter_id = report[0]
        db.execute(
            text(
                """
                UPDATE bus_observations
                SET status = :decision,
                    reviewed_by = :reviewer_id,
                    reviewed_at = CURRENT_TIMESTAMP,
                    review_note = :review_note,
                    fine_amount_bdt = :fine_amount_bdt,
                    bonus_points_awarded = :bonus_points
                WHERE id = :observation_id AND status = 'PENDING'
                """
            ),
            {
                "decision": request.decision.value,
                "reviewer_id": request.reviewer_id,
                "review_note": request.review_note,
                "fine_amount_bdt": str(request.fine_amount_bdt),
                "bonus_points": bonus_points,
                "observation_id": observation_id,
            },
        )
        updated_level = None
        if bonus_points:
            updated_level = award_points(db, reporter_id, bonus_points)
        db.commit()
    except HTTPException:
        db.rollback()
        raise

    return {
        "status": "success",
        "observation_id": observation_id,
        "decision": request.decision,
        "fine_amount_bdt": request.fine_amount_bdt,
        "bonus_points_awarded": bonus_points,
        "reporter_level": updated_level,
    }


def _active_route_names(db: Session) -> list[dict]:
    try:
        rows = db.execute(
            text(
                """
                SELECT route_name, checkpoints, fare_range_bdt, distance_km
                FROM transit_routes
                WHERE active = TRUE
                ORDER BY route_name ASC
                """
            )
        ).mappings().all()
        if rows:
            return [serialize_row(row) for row in rows]
    except SQLAlchemyError:
        pass
    return [
        {"route_name": route, "checkpoints": 3, "fare_range_bdt": "15 - 45 BDT", "distance_km": 12.0}
        for route in DEFAULT_DRIVER_ROUTES
    ]


@app.get("/api/v1/driver/routes")
def list_driver_routes(db: Session = Depends(get_db)):
    return {"routes": _active_route_names(db)}


@app.post("/api/v1/driver/trips", status_code=status.HTTP_201_CREATED)
def start_driver_trip(
    request: DriverTripStart,
    db: Session = Depends(get_db),
    current_user_id: UUID = Depends(get_current_user_id),
):
    require_same_user(current_user_id, request.user_id)
    profile = get_user_profile(db, request.user_id)
    if (
        profile["user_role"] != UserRole.DRIVER.value
        or not profile["has_gov_license"]
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A government-licensed DRIVER role is required to start a trip.",
        )
    valid_routes = {item["route_name"] for item in _active_route_names(db)}
    if request.route_name not in valid_routes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Choose a supported active Dhaka route.",
        )

    trip_id = uuid4()
    try:
        db.execute(
            text(
                """
                INSERT INTO driver_trips
                    (id, driver_id, active_driver_id, bus_number, route_name, status, started_at)
                VALUES
                    (:id, :driver_id, :active_driver_id, :bus_number, :route_name,
                     'IN_PROGRESS', CURRENT_TIMESTAMP)
                """
            ),
            {
                "id": trip_id,
                "driver_id": request.user_id,
                "active_driver_id": request.user_id,
                "bus_number": request.bus_number,
                "route_name": request.route_name,
            },
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Finish your active trip before starting another.",
        ) from exc
    return {
        "trip_id": trip_id,
        "status": "IN_PROGRESS",
        "route_name": request.route_name,
        "bus_number": request.bus_number,
        "checkpoints": 3,
    }


@app.post("/api/v1/driver/trips/{trip_id}/complete")
def complete_driver_trip(
    trip_id: UUID,
    request: DriverTripComplete,
    db: Session = Depends(get_db),
    current_user_id: UUID = Depends(get_current_user_id),
):
    require_same_user(current_user_id, request.user_id)
    profile = get_user_profile(db, request.user_id)
    if profile["user_role"] != UserRole.DRIVER.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only DRIVER users can complete a driving simulation.",
        )

    rating = max(
        1.0,
        round(5.0 - request.hard_brakes * 0.5 - request.speeding_events, 1),
    )
    safety_score = round(
        100 * (request.safe_actions + 0.5 * request.hard_brakes) / 3
    )
    trip = db.execute(
        text(
            """
            SELECT id FROM driver_trips
            WHERE id = :trip_id AND driver_id = :driver_id
              AND status = 'IN_PROGRESS'
            FOR UPDATE
            """
        ),
        {"trip_id": trip_id, "driver_id": request.user_id},
    ).first()
    if trip is None:
        exists = db.execute(
            text(
                "SELECT 1 FROM driver_trips WHERE id = :trip_id AND driver_id = :driver_id"
            ),
            {"trip_id": trip_id, "driver_id": request.user_id},
        ).first()
        if exists is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Driver trip not found.",
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This trip is already completed.",
        )

    db.execute(
        text(
            """
            UPDATE driver_trips
            SET status = 'COMPLETED',
                active_driver_id = NULL,
                safety_score = :safety_score,
                rating = :rating,
                completed_at = CURRENT_TIMESTAMP
            WHERE id = :trip_id
              AND driver_id = :driver_id
              AND status = 'IN_PROGRESS'
            """
        ),
        {
            "trip_id": trip_id,
            "driver_id": request.user_id,
            "safety_score": safety_score,
            "rating": rating,
        },
    )

    average_rating = db.execute(
        text(
            """
            SELECT AVG(rating) FROM driver_trips
            WHERE driver_id = :driver_id AND status = 'COMPLETED'
            """
        ),
        {"driver_id": request.user_id},
    ).scalar_one()
    db.execute(
        text(
            """
            UPDATE user_game_profiles
            SET driver_rating = :rating,
                completed_trips = completed_trips + 1,
                updated_at = CURRENT_TIMESTAMP
            WHERE user_id = :user_id
            """
        ),
        {"user_id": request.user_id, "rating": average_rating},
    )
    completed_trips = db.execute(
        text("SELECT completed_trips FROM user_game_profiles WHERE user_id = :user_id"),
        {"user_id": request.user_id},
    ).scalar_one()
    db.commit()
    return {
        "trip_id": trip_id,
        "status": "COMPLETED",
        "safety_score": safety_score,
        "trip_rating": rating,
        "driver_rating": round(float(average_rating), 1),
        "completed_trips": completed_trips,
    }


@app.get("/api/v1/game/leaderboard")
def get_leaderboard(
    db: Session = Depends(get_db),
    current_user_id: UUID = Depends(get_current_user_id),
):
    profile = get_user_profile(db, current_user_id)
    if profile["user_role"] != UserRole.CITIZEN.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The citizen leaderboard is available only in the Citizen portal.",
        )
    rows = db.execute(
        text(
            """
            SELECT u.id, p.total_points, p.current_level
            FROM users AS u
            JOIN user_game_profiles AS p ON p.user_id = u.id
            WHERE u.user_role = 'CITIZEN' AND u.is_active = TRUE
            ORDER BY p.total_points DESC, p.updated_at ASC, u.id ASC
            LIMIT 10
            """
        )
    ).mappings().all()
    leaderboard = []
    for rank, row in enumerate(rows, start=1):
        level, level_title = get_level(row["total_points"])
        is_me = str(row["id"]) == str(current_user_id)
        leaderboard.append(
            {
                "rank": rank,
                "display_name": f"নাগরিক {rank:02d}" + (" (আপনি)" if is_me else ""),
                "is_self": is_me,
                "total_points": row["total_points"],
                "current_level": level,
                "level_title": level_title,
            }
        )
    return {"status": "success", "leaderboard": leaderboard}


@app.get("/api/v1/chat/history")
def read_chat_history(
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    rows = db.execute(
        text(
            """
            SELECT id, message_role, encrypted_content, created_at
            FROM chat_messages
            WHERE user_id = :user_id AND portal_role = :portal_role
            ORDER BY id DESC
            LIMIT 100
            """
        ),
        {"user_id": current_user_id, "portal_role": profile["user_role"]},
    ).mappings().all()
    messages = [
        {
            "id": row["id"],
            "role": row["message_role"],
            "content": decrypt_message(row["encrypted_content"]),
            "created_at": row["created_at"],
        }
        for row in reversed(rows)
    ]
    return {"portal_role": profile["user_role"], "messages": messages}


@app.post("/api/v1/chat/messages", status_code=status.HTTP_201_CREATED)
def send_chat_message(
    request: ChatMessageCreate,
    current_user_id: UUID = Depends(get_current_user_id),
    db: Session = Depends(get_db),
):
    profile = get_user_profile(db, current_user_id)
    role = profile["user_role"]
    faqs = db.execute(
        text(
            """
            SELECT category, question, answer, keywords, verified
            FROM emergency_faqs
            WHERE active = TRUE
            """
        )
    ).mappings().all()
    hotlines = db.execute(
        text(
            """
            SELECT code, service_name, phone_number, situations, keywords,
                   source_url, source_published_on, verified
            FROM emergency_hotlines
            WHERE active = TRUE
            """
        )
    ).mappings().all()
    police_contacts = []
    if any(
        term in request.message.casefold()
        for term in (
            "police station",
            "thana",
            "থানার নম্বর",
            "থানার ফোন",
            "oc number",
            "duty officer",
            "police phone",
            "station number",
        )
    ):
        police_contacts = find_police_contacts(db, request.message)
    stations = []
    if request.latitude is not None and role == UserRole.CITIZEN.value:
        rows = db.execute(
            text(
                """
                SELECT name, address, area, phone, latitude, longitude
                FROM police_stations
                WHERE verified = TRUE
                """
            )
        ).mappings().all()
        stations = nearby_stations(
            request.latitude,
            request.longitude,
            [dict(row) for row in rows],
        )

    assistant_reply = answer_safety_question(
        request.message,
        role,
        stations,
        [dict(faq) for faq in faqs],
        [dict(hotline) for hotline in hotlines],
        police_contacts,
    )
    db.execute(
        text(
            """
            INSERT INTO chat_messages (user_id, portal_role, message_role, encrypted_content)
            VALUES (:user_id, :portal_role, 'USER', :content)
            """
        ),
        {
            "user_id": current_user_id,
            "portal_role": role,
            "content": encrypt_message(request.message),
        },
    )
    db.execute(
        text(
            """
            INSERT INTO chat_messages (user_id, portal_role, message_role, encrypted_content)
            VALUES (:user_id, :portal_role, 'ASSISTANT', :content)
            """
        ),
        {
            "user_id": current_user_id,
            "portal_role": role,
            "content": encrypt_message(assistant_reply),
        },
    )
    db.commit()
    return {
        "portal_role": role,
        "reply": assistant_reply,
        "nearby_stations": [
            {
                "name": station["name"],
                "address": station["address"],
                "area": station["area"],
                "phone": station["phone"],
                "distance_km": station["distance_km"],
            }
            for station in stations
        ],
    }
