$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location (Join-Path $root "backend")
& (Join-Path $root ".venv\Scripts\python.exe") -m uvicorn main:app --reload --host 127.0.0.1 --port 8000 --env-file (Join-Path $root ".env")
