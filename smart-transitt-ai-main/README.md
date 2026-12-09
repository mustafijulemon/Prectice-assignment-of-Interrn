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

4. Apply MySQL migrations (`001`, `002`, `003`):

   ```powershell
   .\.venv\Scripts\python.exe backend\apply_migrations.py
   ```

5. Configure Admin password (once):

   ```powershell
   .\.venv\Scripts\python.exe backend\configure_admin.py
   ```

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
