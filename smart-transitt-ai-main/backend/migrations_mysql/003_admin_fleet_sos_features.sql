ALTER TABLE users DROP CONSTRAINT ck_users_role;
ALTER TABLE users
    ADD CONSTRAINT ck_users_role CHECK (user_role IN ('CITIZEN', 'POLICE', 'DRIVER', 'AMBULANCE'));

ALTER TABLE users
    ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN badge_number VARCHAR(64) NULL,
    ADD COLUMN assigned_zone VARCHAR(150) NULL,
    ADD COLUMN license_number VARCHAR(100) NULL,
    ADD COLUMN assigned_vehicle VARCHAR(64) NULL;

ALTER TABLE chat_messages DROP CONSTRAINT ck_chat_portal;
ALTER TABLE chat_messages
    ADD CONSTRAINT ck_chat_portal CHECK (portal_role IN ('CITIZEN', 'POLICE', 'DRIVER', 'AMBULANCE'));

ALTER TABLE bus_observations
    ADD COLUMN description VARCHAR(1000) NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS ambulances (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    registration_number VARCHAR(64) NOT NULL UNIQUE,
    ambulance_type VARCHAR(24) NOT NULL DEFAULT 'BASIC',
    hospital_name VARCHAR(200) NOT NULL,
    zone VARCHAR(150) NOT NULL,
    contact_phone VARCHAR(30) NOT NULL,
    driver_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'AVAILABLE',
    verified BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_ambulance_driver FOREIGN KEY (driver_user_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT ck_ambulance_type CHECK (ambulance_type IN ('BASIC', 'ICU', 'NICU', 'TRAUMA')),
    CONSTRAINT ck_ambulance_status CHECK (status IN ('AVAILABLE', 'ON_DUTY', 'MAINTENANCE')),
    INDEX ix_ambulance_status_zone (status, zone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS emergency_requests (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    requester_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    emergency_type VARCHAR(32) NOT NULL DEFAULT 'AMBULANCE',
    pickup_address VARCHAR(300) NOT NULL,
    zone VARCHAR(150) NOT NULL DEFAULT '',
    contact_phone VARCHAR(30) NOT NULL,
    patient_note VARCHAR(1000) NOT NULL DEFAULT '',
    latitude DOUBLE NOT NULL,
    longitude DOUBLE NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'REQUESTED',
    assigned_ambulance_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    assigned_driver_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    admin_note VARCHAR(500) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_emergency_requester FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_emergency_ambulance FOREIGN KEY (assigned_ambulance_id) REFERENCES ambulances(id) ON DELETE SET NULL,
    CONSTRAINT fk_emergency_driver FOREIGN KEY (assigned_driver_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT ck_emergency_type CHECK (emergency_type IN ('AMBULANCE', 'ROAD_ACCIDENT', 'MEDICAL', 'SAFETY_SOS')),
    CONSTRAINT ck_emergency_status CHECK (status IN ('REQUESTED', 'DISPATCHED', 'EN_ROUTE', 'COMPLETED', 'CANCELLED')),
    CONSTRAINT ck_emergency_coordinates CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180),
    INDEX ix_emergency_status_created (status, created_at),
    INDEX ix_emergency_requester (requester_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS transit_routes (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    route_name VARCHAR(150) NOT NULL UNIQUE,
    start_point VARCHAR(100) NOT NULL,
    end_point VARCHAR(100) NOT NULL,
    fare_range_bdt VARCHAR(64) NOT NULL DEFAULT '15 - 45 BDT',
    distance_km DECIMAL(5, 1) NOT NULL DEFAULT 12.0,
    checkpoints INT NOT NULL DEFAULT 3,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX ix_route_active (active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO transit_routes
    (route_name, start_point, end_point, fare_range_bdt, distance_km, checkpoints, active)
VALUES
    ('Mirpur 1 – Farmgate', 'Mirpur 1', 'Farmgate', '15 - 30 BDT', 9.5, 3, TRUE),
    ('Mirpur 1 – Motijheel', 'Mirpur 1', 'Motijheel', '20 - 45 BDT', 14.2, 3, TRUE),
    ('Uttara – Shahbagh', 'Uttara House Building', 'Shahbagh', '25 - 55 BDT', 18.0, 3, TRUE),
    ('Mohammadpur – Gulistan', 'Mohammadpur Bus Stand', 'Gulistan', '15 - 35 BDT', 10.8, 3, TRUE),
    ('Jatrabari – Gabtoli', 'Jatrabari', 'Gabtoli', '25 - 60 BDT', 19.5, 3, TRUE),
    ('Abdullahpur – Sadarghat', 'Abdullahpur', 'Sadarghat', '30 - 70 BDT', 24.0, 3, TRUE)
ON DUPLICATE KEY UPDATE
    start_point = VALUES(start_point),
    end_point = VALUES(end_point),
    fare_range_bdt = VALUES(fare_range_bdt),
    distance_km = VALUES(distance_km);

CREATE TABLE IF NOT EXISTS driver_checklists (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    driver_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    bus_number VARCHAR(50) NOT NULL,
    route_name VARCHAR(150) NOT NULL,
    brakes_ok BOOLEAN NOT NULL DEFAULT TRUE,
    lights_horn_ok BOOLEAN NOT NULL DEFAULT TRUE,
    first_aid_ok BOOLEAN NOT NULL DEFAULT TRUE,
    female_seats_clear BOOLEAN NOT NULL DEFAULT TRUE,
    fare_chart_visible BOOLEAN NOT NULL DEFAULT TRUE,
    notes VARCHAR(500) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_checklist_driver FOREIGN KEY (driver_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX ix_checklist_driver_created (driver_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS system_announcements (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    message VARCHAR(1000) NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'INFO',
    target_role VARCHAR(16) NOT NULL DEFAULT 'ALL',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by VARCHAR(255) NOT NULL DEFAULT 'admin',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_announcement_severity CHECK (severity IN ('INFO', 'WARNING', 'URGENT')),
    CONSTRAINT ck_announcement_target CHECK (target_role IN ('ALL', 'CITIZEN', 'POLICE', 'DRIVER', 'AMBULANCE')),
    INDEX ix_announcement_active_target (active, target_role, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
