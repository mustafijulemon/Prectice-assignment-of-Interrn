$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location (Join-Path $root "admin-panel")
npm.cmd run dev
