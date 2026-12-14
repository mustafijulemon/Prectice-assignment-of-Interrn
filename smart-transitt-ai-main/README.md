# SmartTransit

SmartTransit is now structured as **3 completely separated applications**:
1. **Backend API (`backend/`)** — FastAPI + MySQL (`http://127.0.0.1:8000`)
2. **Main User Frontend (`frontend/`)** — Citizen, Traffic Police, Bus Driver & Ambulance Portals (`http://127.0.0.1:5173`)
3. **Standalone Admin Control Panel (`admin-panel/`)** — System Control Center for Police, Driver & Ambulance registration, SOS Dispatch, Routes, Stations, Hotlines, FAQs & Announcements (`http://127.0.0.1:5174`)

## Local Setup: Windows + XAMPP

1. In XAMPP Control Panel, start **MySQL**. In phpMyAdmin, ensure database `smarttransit_db` (`utf8mb4`) exists.
2. Install Python and frontend dependencies:

   ```powershell
   .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
   Set-Location frontend
   npm.cmd install
   Set-Location ..\admin-panel
   npm.cmd install
   Set-Location ..
   ```

3. Copy `.env.example` to `.env` if you don't already have `.env`, and generate secrets:

   ```powershell
   Copy-Item .env.example .env
   .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(48))"
   .\.venv\Scripts\python.exe -c "import base64,secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
   ```

4. Configure SMTP for password recovery and new-browser alerts by setting
   `SMARTTRANSIT_SMTP_HOST`, `SMARTTRANSIT_SMTP_PORT` (normally `587`),
   `SMARTTRANSIT_SMTP_FROM`, `SMARTTRANSIT_SMTP_USERNAME`, and
   `SMARTTRANSIT_SMTP_PASSWORD` in `.env`. Use a mail-provider app password;
   never commit live credentials. Set `SMARTTRANSIT_USER_FRONTEND_URL` to the
   public portal URL when deploying.

5. Apply MySQL migrations (`001` through `004`):

   ```powershell
   .\.venv\Scripts\python.exe backend\apply_migrations.py
   ```

6. Configure the Admin password and authenticator (once):

   ```powershell
   .\.venv\Scripts\python.exe backend\configure_admin.py
   ```

   The command stores a PBKDF2 password hash and a new TOTP secret in `.env`,
   then prints an `otpauth://` URI. Add that URI to an authenticator app before
   signing in. Keep the URI private; rerunning the setup rotates both the admin
   password and second factor. Admin sign-in locks for 15 minutes after three
   failed attempts.

## Account security

- Citizen and staff passwords must be at least 12 characters; admin passwords
  must be at least 14. Passwords are stored as PBKDF2-HMAC-SHA256 hashes.
- Sign-in is temporarily locked for 15 minutes after three failed attempts
  from the same client address for that account.
- Admin access requires a current six-digit TOTP authenticator code.
- Citizen password-reset links are single-use and expire after 30 minutes.
  SMTP must be configured for password recovery and new-browser email alerts.
- Session cookies are HttpOnly and SameSite=Strict; production cookies are
  Secure. Unsafe API requests with an untrusted browser Origin are rejected.
- API and Vercel-hosted frontend responses include security headers, including
  a content security policy. Database operations use bound parameters, and
  React renders user-provided text as escaped content.
- Production startup fails fast if SMTP delivery is not configured, or if an
  enabled admin account has no TOTP secret.

## Running the 3 Separated Services (2 Frontend URLs + 1 API Backend)

Open 3 PowerShell terminals in the project root:

- **Terminal 1 (Backend API — `http://127.0.0.1:8000`)**:
  ```powershell
  .\start-backend.ps1
  ```
- **Terminal 2 (User Frontend URL 1 — `http://127.0.0.1:5173`)**:
  ```powershell
  .\start-frontend.ps1
  ```
- **Terminal 3 (Admin Panel URL 2 — `http://127.0.0.1:5174`)**:
  ```powershell
  .\start-admin.ps1
  ```

## Backend Tests

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
Set-Location backend
..\.venv\Scripts\python.exe -m unittest discover -s tests -v
```
