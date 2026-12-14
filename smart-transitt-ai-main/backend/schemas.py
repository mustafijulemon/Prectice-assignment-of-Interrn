import re
from decimal import Decimal
from enum import Enum
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator, model_validator


class IdentityType(str, Enum):
    NID = "NID"
    PASSPORT = "PASSPORT"
    BIRTH_CERTIFICATE = "BIRTH_CERTIFICATE"


class UserRole(str, Enum):
    CITIZEN = "CITIZEN"
    POLICE = "POLICE"
    DRIVER = "DRIVER"
    AMBULANCE = "AMBULANCE"


class ObservationIssueType(str, Enum):
    OVERCROWDING = "OVERCROWDING"
    FEMALE_SEAT_VIOLATION = "FEMALE_SEAT_VIOLATION"
    FARE_BARGAINING = "FARE_BARGAINING"
    RASH_DRIVING = "RASH_DRIVING"
    RECKLESS_OVERTAKING = "RECKLESS_OVERTAKING"
    HARASSMENT = "HARASSMENT"


class AmbulanceType(str, Enum):
    BASIC = "BASIC"
    ICU = "ICU"
    NICU = "NICU"
    TRAUMA = "TRAUMA"


class AmbulanceStatus(str, Enum):
    AVAILABLE = "AVAILABLE"
    ON_DUTY = "ON_DUTY"
    MAINTENANCE = "MAINTENANCE"


class EmergencyType(str, Enum):
    AMBULANCE = "AMBULANCE"
    ROAD_ACCIDENT = "ROAD_ACCIDENT"
    MEDICAL = "MEDICAL"
    SAFETY_SOS = "SAFETY_SOS"


class EmergencyStatus(str, Enum):
    REQUESTED = "REQUESTED"
    DISPATCHED = "DISPATCHED"
    EN_ROUTE = "EN_ROUTE"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class AnnouncementSeverity(str, Enum):
    INFO = "INFO"
    WARNING = "WARNING"
    URGENT = "URGENT"


class AnnouncementTarget(str, Enum):
    ALL = "ALL"
    CITIZEN = "CITIZEN"
    POLICE = "POLICE"
    DRIVER = "DRIVER"
    AMBULANCE = "AMBULANCE"


def validate_email_address(v: str) -> str:
    v = v.strip().lower()
    pattern = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    if not re.match(pattern, v):
        raise ValueError("Invalid email format")
    return v


class UserRegister(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    full_name: str = Field(min_length=2, max_length=150)
    email: str = Field(min_length=5, max_length=255)
    phone: str = Field(min_length=7, max_length=30)
    profile_image_url: HttpUrl | None = None
    password: str = Field(min_length=12, max_length=128)

    @field_validator("email")
    @classmethod
    def check_email(cls, v: str) -> str:
        return validate_email_address(v)


class UserLogin(BaseModel):
    email: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def check_email(cls, v: str) -> str:
        return validate_email_address(v)


class AdminLogin(UserLogin):
    totp_code: str = Field(pattern=r"^[0-9]{6}$")


class PasswordResetRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)

    @field_validator("email")
    @classmethod
    def check_email(cls, v: str) -> str:
        return validate_email_address(v)


class PasswordResetComplete(BaseModel):
    token: str = Field(min_length=32, max_length=256, pattern=r"^[A-Za-z0-9_-]+$")
    password: str = Field(min_length=12, max_length=128)


class StaffAccountCreate(UserRegister):
    user_role: UserRole
    badge_number: str | None = Field(default=None, max_length=64)
    assigned_zone: str | None = Field(default=None, max_length=150)
    license_number: str | None = Field(default=None, max_length=100)
    assigned_vehicle: str | None = Field(default=None, max_length=64)

    @model_validator(mode="after")
    def require_staff_role(self):
        if self.user_role not in {UserRole.POLICE, UserRole.DRIVER, UserRole.AMBULANCE}:
            raise ValueError("Admins can create only Police, Driver, or Ambulance accounts.")
        return self


class StaffAccountUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    is_active: bool | None = None
    badge_number: str | None = Field(default=None, max_length=64)
    assigned_zone: str | None = Field(default=None, max_length=150)
    license_number: str | None = Field(default=None, max_length=100)
    assigned_vehicle: str | None = Field(default=None, max_length=64)
    has_gov_license: bool | None = None
    is_driver_trained: bool | None = None


class AmbulanceCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    registration_number: str = Field(min_length=3, max_length=64)
    ambulance_type: AmbulanceType = AmbulanceType.BASIC
    hospital_name: str = Field(min_length=2, max_length=200)
    zone: str = Field(min_length=2, max_length=150)
    contact_phone: str = Field(min_length=7, max_length=30)
    status: AmbulanceStatus = AmbulanceStatus.AVAILABLE
    driver_user_id: UUID | None = None
    create_driver_account: bool = False
    driver_full_name: str | None = Field(default=None, max_length=150)
    driver_email: str | None = Field(default=None, max_length=255)
    driver_phone: str | None = Field(default=None, max_length=30)
    driver_license_number: str | None = Field(default=None, max_length=100)
    driver_password: str | None = Field(default=None, max_length=128)

    @model_validator(mode="after")
    def validate_driver_creation(self):
        if self.create_driver_account:
            if not self.driver_full_name or len(self.driver_full_name.strip()) < 2:
                raise ValueError("Driver full name is required when creating an ambulance driver account.")
            if not self.driver_email:
                raise ValueError("Driver email is required when creating an ambulance driver account.")
            self.driver_email = validate_email_address(self.driver_email)
            if not self.driver_phone or len(self.driver_phone.strip()) < 7:
                raise ValueError("Driver phone is required when creating an ambulance driver account.")
            if not self.driver_password or len(self.driver_password) < 12:
                raise ValueError("Driver password must be at least 12 characters.")
        return self


class AmbulanceUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    ambulance_type: AmbulanceType | None = None
    hospital_name: str | None = Field(default=None, min_length=2, max_length=200)
    zone: str | None = Field(default=None, min_length=2, max_length=150)
    contact_phone: str | None = Field(default=None, min_length=7, max_length=30)
    status: AmbulanceStatus | None = None
    driver_user_id: UUID | None = None
    verified: bool | None = None


class AmbulanceSelfStatusUpdate(BaseModel):
    status: AmbulanceStatus


class EmergencyRequestCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    emergency_type: EmergencyType = EmergencyType.AMBULANCE
    pickup_address: str = Field(min_length=3, max_length=300)
    zone: str = Field(default="", max_length=150)
    contact_phone: str = Field(min_length=7, max_length=30)
    patient_note: str = Field(default="", max_length=1000)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class EmergencyDispatchUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    status: EmergencyStatus
    assigned_ambulance_id: UUID | None = None
    admin_note: str = Field(default="", max_length=500)


class ObservationCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    reporter_id: UUID
    bus_number: str = Field(min_length=1, max_length=50)
    route_name: str = Field(min_length=1, max_length=150)
    issue_type: ObservationIssueType
    description: str = Field(default="", max_length=1000)
    image_url: HttpUrl | None = None
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class LevelResponse(BaseModel):
    user_id: UUID
    total_points: int = Field(ge=0)
    current_level: int = Field(ge=1)
    level_title: str
    points_awarded: int = Field(ge=0)


class RoleTransitionRequest(BaseModel):
    user_id: UUID


class ObservationDecision(str, Enum):
    VERIFIED = "VERIFIED"
    REJECTED = "REJECTED"


class ObservationReviewRequest(BaseModel):
    reviewer_id: UUID
    decision: ObservationDecision
    review_note: str = Field(default="", max_length=1000)
    fine_amount_bdt: Decimal = Field(default=Decimal("0"), ge=0, le=5000000)


class AdminObservationReviewRequest(BaseModel):
    decision: ObservationDecision
    review_note: str = Field(default="", max_length=1000)
    fine_amount_bdt: Decimal = Field(default=Decimal("0"), ge=0, le=5000000)


class DriverTripStart(BaseModel):
    user_id: UUID
    route_name: str = Field(min_length=1, max_length=150)
    bus_number: str = Field(min_length=1, max_length=50)


class DriverTripComplete(BaseModel):
    user_id: UUID
    safe_actions: int = Field(default=0, ge=0, le=3)
    hard_brakes: int = Field(default=0, ge=0, le=3)
    speeding_events: int = Field(default=0, ge=0, le=3)

    @model_validator(mode="after")
    def require_three_checkpoints(self):
        if self.safe_actions + self.hard_brakes + self.speeding_events != 3:
            raise ValueError("Choose one driving action at each of the 3 checkpoints.")
        return self


class DriverChecklistCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    bus_number: str = Field(min_length=1, max_length=50)
    route_name: str = Field(min_length=1, max_length=150)
    brakes_ok: bool = True
    lights_horn_ok: bool = True
    first_aid_ok: bool = True
    female_seats_clear: bool = True
    fare_chart_visible: bool = True
    notes: str = Field(default="", max_length=500)


class RouteCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    route_name: str = Field(min_length=3, max_length=150)
    start_point: str = Field(min_length=2, max_length=100)
    end_point: str = Field(min_length=2, max_length=100)
    fare_range_bdt: str = Field(default="15 - 45 BDT", max_length=64)
    distance_km: float = Field(default=10.0, gt=0, le=500)
    checkpoints: int = Field(default=3, ge=1, le=20)
    active: bool = True


class RouteUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    start_point: str | None = Field(default=None, min_length=2, max_length=100)
    end_point: str | None = Field(default=None, min_length=2, max_length=100)
    fare_range_bdt: str | None = Field(default=None, max_length=64)
    distance_km: float | None = Field(default=None, gt=0, le=500)
    active: bool | None = None


class PoliceStationCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=150)
    address: str = Field(min_length=3, max_length=500)
    area: str = Field(min_length=2, max_length=150)
    phone: str | None = Field(default=None, max_length=40)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    verified: bool = True


class PoliceStationUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=2, max_length=150)
    address: str | None = Field(default=None, min_length=3, max_length=500)
    area: str | None = Field(default=None, min_length=2, max_length=150)
    phone: str | None = Field(default=None, max_length=40)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    verified: bool | None = None


class EmergencyHotlineCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    code: str = Field(min_length=2, max_length=32)
    service_name: str = Field(min_length=2, max_length=200)
    phone_number: str = Field(min_length=2, max_length=40)
    situations: str = Field(min_length=2, max_length=1000)
    keywords: str = Field(default="", max_length=1000)
    source_url: str = Field(default="https://bangladesh.gov.bd/", max_length=1000)
    verified: bool = False
    active: bool = True


class EmergencyHotlineUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    service_name: str | None = Field(default=None, min_length=2, max_length=200)
    phone_number: str | None = Field(default=None, min_length=2, max_length=40)
    situations: str | None = Field(default=None, min_length=2, max_length=1000)
    verified: bool | None = None
    active: bool | None = None


class EmergencyFaqCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    category: str = Field(min_length=2, max_length=100)
    question: str = Field(min_length=3, max_length=1000)
    answer: str = Field(min_length=3, max_length=3000)
    keywords: str = Field(min_length=2, max_length=1000)
    source_url: str = Field(default="https://bangladesh.gov.bd/", max_length=1000)
    verified: bool = True
    active: bool = True


class EmergencyFaqUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    question: str | None = Field(default=None, min_length=3, max_length=1000)
    answer: str | None = Field(default=None, min_length=3, max_length=3000)
    keywords: str | None = Field(default=None, min_length=2, max_length=1000)
    verified: bool | None = None
    active: bool | None = None


class AnnouncementCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(min_length=3, max_length=200)
    message: str = Field(min_length=3, max_length=1000)
    severity: AnnouncementSeverity = AnnouncementSeverity.INFO
    target_role: AnnouncementTarget = AnnouncementTarget.ALL
    active: bool = True


class AnnouncementUpdate(BaseModel):
    active: bool | None = None
    severity: AnnouncementSeverity | None = None


class ChatMessageCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    message: str = Field(min_length=1, max_length=2000)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)

    @model_validator(mode="after")
    def require_complete_location(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Share both latitude and longitude, or neither.")
        return self
