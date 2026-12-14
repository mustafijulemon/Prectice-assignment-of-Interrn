import base64
import os
import secrets
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from auth import hash_password

os.environ.setdefault("SMARTTRANSIT_SECRET_KEY", secrets.token_urlsafe(48))
os.environ.setdefault(
    "SMARTTRANSIT_ENCRYPTION_KEY",
    base64.urlsafe_b64encode(secrets.token_bytes(32)).decode("ascii"),
)

from database import adapt_mysql_uuids, get_db
from main import app
from security import totp_code


class AdminAndPortalsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        event.listen(cls.engine, "before_cursor_execute", adapt_mysql_uuids, retval=True)
        with cls.engine.begin() as conn:
            conn.execute(
                text(
                    """
                    CREATE TABLE users (
                        id TEXT PRIMARY KEY, full_name TEXT NOT NULL,
                        email TEXT NOT NULL UNIQUE, phone TEXT NOT NULL UNIQUE,
                        profile_image_url TEXT, identity_type TEXT,
                        nid_passport_number TEXT, user_role TEXT NOT NULL,
                        password_hash TEXT NOT NULL,
                        is_active BOOLEAN NOT NULL DEFAULT TRUE,
                        badge_number TEXT, assigned_zone TEXT,
                        license_number TEXT, assigned_vehicle TEXT,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE auth_login_attempts (
                        login_key TEXT PRIMARY KEY, failed_attempts INTEGER NOT NULL,
                        locked_until TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE auth_password_resets (
                        token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL,
                        expires_at TIMESTAMP NOT NULL,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE auth_known_devices (
                        user_id TEXT NOT NULL, device_hash TEXT NOT NULL,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        PRIMARY KEY (user_id, device_hash)
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE user_game_profiles (
                        user_id TEXT PRIMARY KEY, total_points INTEGER NOT NULL,
                        current_level INTEGER NOT NULL, is_police_eligible BOOLEAN NOT NULL,
                        is_driver_trained BOOLEAN NOT NULL, has_gov_license BOOLEAN NOT NULL,
                        driver_rating NUMERIC, completed_trips INTEGER NOT NULL DEFAULT 0,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE bus_observations (
                        id TEXT PRIMARY KEY, reporter_id TEXT,
                        bus_number TEXT, route_name TEXT, issue_type TEXT,
                        description TEXT DEFAULT '', image_url TEXT,
                        latitude FLOAT, longitude FLOAT, status TEXT,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        reviewed_by TEXT, reviewed_at TIMESTAMP,
                        review_note TEXT DEFAULT '', fine_amount_bdt NUMERIC DEFAULT 0,
                        bonus_points_awarded INTEGER DEFAULT 0
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE ambulances (
                        id TEXT PRIMARY KEY, registration_number TEXT NOT NULL UNIQUE,
                        ambulance_type TEXT NOT NULL, hospital_name TEXT NOT NULL,
                        zone TEXT NOT NULL, contact_phone TEXT NOT NULL,
                        driver_user_id TEXT, status TEXT NOT NULL DEFAULT 'AVAILABLE',
                        verified BOOLEAN NOT NULL DEFAULT TRUE,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE emergency_requests (
                        id TEXT PRIMARY KEY, requester_id TEXT NOT NULL,
                        emergency_type TEXT NOT NULL, pickup_address TEXT NOT NULL,
                        zone TEXT DEFAULT '', contact_phone TEXT NOT NULL,
                        patient_note TEXT DEFAULT '', latitude FLOAT NOT NULL,
                        longitude FLOAT NOT NULL, status TEXT NOT NULL DEFAULT 'REQUESTED',
                        assigned_ambulance_id TEXT, assigned_driver_id TEXT,
                        admin_note TEXT DEFAULT '',
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE transit_routes (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        route_name TEXT NOT NULL UNIQUE,
                        start_point TEXT NOT NULL, end_point TEXT NOT NULL,
                        fare_range_bdt TEXT DEFAULT '15 - 45 BDT',
                        distance_km FLOAT DEFAULT 12.0,
                        checkpoints INTEGER DEFAULT 3,
                        active BOOLEAN NOT NULL DEFAULT TRUE,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE driver_checklists (
                        id TEXT PRIMARY KEY, driver_id TEXT NOT NULL,
                        bus_number TEXT NOT NULL, route_name TEXT NOT NULL,
                        brakes_ok BOOLEAN, lights_horn_ok BOOLEAN,
                        first_aid_ok BOOLEAN, female_seats_clear BOOLEAN,
                        fare_chart_visible BOOLEAN, notes TEXT DEFAULT '',
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE police_stations (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        name TEXT, address TEXT, area TEXT, phone TEXT,
                        latitude FLOAT, longitude FLOAT, verified BOOLEAN
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE emergency_hotlines (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        code TEXT UNIQUE, service_name TEXT, phone_number TEXT,
                        situations TEXT, keywords TEXT, source_url TEXT,
                        source_published_on DATE, verified BOOLEAN, active BOOLEAN
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE emergency_faqs (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        category TEXT, question TEXT, answer TEXT, keywords TEXT,
                        source_url TEXT, verified BOOLEAN, active BOOLEAN
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE driver_trips (
                        id TEXT PRIMARY KEY, driver_id TEXT, bus_number TEXT,
                        route_name TEXT, status TEXT, active_driver_id TEXT,
                        safety_score INTEGER, rating NUMERIC,
                        started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        completed_at TIMESTAMP
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TABLE system_announcements (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        title TEXT, message TEXT, severity TEXT, target_role TEXT,
                        active BOOLEAN, created_by TEXT,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                    """
                )
            )
        cls.Session = sessionmaker(bind=cls.engine, expire_on_commit=False)

    @classmethod
    def tearDownClass(cls):
        app.dependency_overrides.clear()
        cls.engine.dispose()

    def setUp(self):
        def override_get_db():
            db = self.Session()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        self.admin_client = TestClient(app)
        self.user_client = TestClient(app)
        self.amb_client = TestClient(app)

    def tearDown(self):
        self.admin_client.close()
        self.user_client.close()
        self.amb_client.close()
        with self.engine.begin() as conn:
            for tbl in ("auth_known_devices", "auth_password_resets", "auth_login_attempts"):
                conn.execute(text(f"DELETE FROM {tbl}"))
            for tbl in (
                "system_announcements",
                "driver_checklists",
                "driver_trips",
                "emergency_requests",
                "ambulances",
                "bus_observations",
                "transit_routes",
                "police_stations",
                "user_game_profiles",
                "users",
            ):
                conn.execute(text(f"DELETE FROM {tbl}"))

    def test_admin_registers_ambulance_driver_and_dispatches_citizen_sos(self):
        admin_env = {
            "SMARTTRANSIT_ADMIN_EMAIL": "admin@example.com",
            "SMARTTRANSIT_ADMIN_PASSWORD_HASH": hash_password("super-secret-admin-pw"),
            "SMARTTRANSIT_ADMIN_TOTP_SECRET": "JBSWY3DPEHPK3PXP",
        }
        with patch.dict(os.environ, admin_env):
            login = self.admin_client.post(
                "/api/v1/admin/login",
                json={
                    "email": "admin@example.com",
                    "password": "super-secret-admin-pw",
                    "totp_code": totp_code(admin_env["SMARTTRANSIT_ADMIN_TOTP_SECRET"]),
                },
            )
            self.assertEqual(login.status_code, 200, login.text)

            # Admin registers an ambulance + ambulance driver account together
            amb_res = self.admin_client.post(
                "/api/v1/admin/ambulances",
                json={
                    "registration_number": "DHAKA-AMB-991",
                    "ambulance_type": "ICU",
                    "hospital_name": "DMCH",
                    "zone": "Shahbagh",
                    "contact_phone": "+8801711000991",
                    "status": "AVAILABLE",
                    "create_driver_account": True,
                    "driver_full_name": "Karim Ambulance",
                    "driver_email": "amb.karim@example.com",
                    "driver_phone": "+8801711000992",
                    "driver_license_number": "BRTA-AMB-101",
                    "driver_password": "ambulance-secret-pw",
                },
            )
            self.assertEqual(amb_res.status_code, 201, amb_res.text)
            self.assertEqual(amb_res.json()["driver"]["user_role"], "AMBULANCE")

            # Admin registers a bus driver and a police officer
            drv_res = self.admin_client.post(
                "/api/v1/admin/staff",
                json={
                    "user_role": "DRIVER",
                    "full_name": "Rafiq Driver",
                    "email": "drv@example.com",
                    "phone": "+8801711000881",
                    "password": "driver-secret-pw",
                    "license_number": "BRTA-BUS-881",
                    "assigned_vehicle": "DHAKA-BUS-11",
                },
            )
            self.assertEqual(drv_res.status_code, 201, drv_res.text)

            pol_res = self.admin_client.post(
                "/api/v1/admin/staff",
                json={
                    "user_role": "POLICE",
                    "full_name": "Mahbub Police",
                    "email": "pol@example.com",
                    "phone": "+8801711000771",
                    "password": "police-secret-pw",
                    "badge_number": "DMP-101",
                    "assigned_zone": "Farmgate",
                },
            )
            self.assertEqual(pol_res.status_code, 201, pol_res.text)

            # Citizen registers and creates an emergency SOS
            cit_reg = self.user_client.post(
                "/api/v1/auth/register",
                json={
                    "full_name": "Citizen One",
                    "email": "cit1@example.com",
                    "phone": "+8801711000661",
                    "password": "citizen-secret-pw",
                },
            )
            self.assertEqual(cit_reg.status_code, 201, cit_reg.text)

            sos_res = self.user_client.post(
                "/api/v1/emergency/requests",
                json={
                    "emergency_type": "AMBULANCE",
                    "pickup_address": "Shahbagh Intersection",
                    "zone": "Shahbagh",
                    "contact_phone": "+8801711000661",
                    "patient_note": "Road injury",
                    "latitude": 23.7389,
                    "longitude": 90.3958,
                },
            )
            self.assertEqual(sos_res.status_code, 201, sos_res.text)
            req_id = sos_res.json()["request_id"]

            # Ambulance operator signs in and dispatches the request
            amb_login = self.amb_client.post(
                "/api/v1/auth/login",
                json={"email": "amb.karim@example.com", "password": "ambulance-secret-pw"},
            )
            self.assertEqual(amb_login.status_code, 200, amb_login.text)
            self.assertEqual(amb_login.json()["user"]["user_role"], "AMBULANCE")

            accept = self.amb_client.post(
                f"/api/v1/ambulance/requests/{req_id}/status?new_status=DISPATCHED"
            )
            self.assertEqual(accept.status_code, 200, accept.text)

            my_sos = self.user_client.get("/api/v1/emergency/requests/my")
            self.assertEqual(my_sos.status_code, 200)
            self.assertEqual(my_sos.json()["requests"][0]["status"], "DISPATCHED")
            self.assertEqual(my_sos.json()["requests"][0]["ambulance_reg"], "DHAKA-AMB-991")

            # Admin overview reflects everything
            overview = self.admin_client.get("/api/v1/admin/overview")
            self.assertEqual(overview.status_code, 200)
            self.assertEqual(overview.json()["metrics"]["ambulances_total"], 1)
            self.assertEqual(overview.json()["metrics"]["police"], 1)
            self.assertEqual(overview.json()["metrics"]["drivers"], 1)


if __name__ == "__main__":
    unittest.main()
