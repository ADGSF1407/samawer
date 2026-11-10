param(
    [ValidateSet("setup", "test", "lint", "e2e", "playwright", "dev-api", "dev-web", "build", "docker", "clean")]
    [string]$Task = "test"
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Backend = Join-Path $Root "backend"
$Frontend = Join-Path $Root "frontend"
$Python = Join-Path $Backend ".venv\Scripts\python.exe"

function Invoke-Step {
    param([string]$Name, [scriptblock]$Body)
    Write-Host "==> $Name" -ForegroundColor Cyan
    & $Body
    if ($LASTEXITCODE -ne 0) { throw "$Name failed with exit code $LASTEXITCODE" }
}

switch ($Task) {
    "setup" {
        Invoke-Step "backend venv" {
            if (-not (Test-Path $Python)) { python -m venv (Join-Path $Backend ".venv") }
            & $Python -m pip install --upgrade pip
            Push-Location $Backend
            try { & $Python -m pip install -e ".[dev]" } finally { Pop-Location }
        }
        Invoke-Step "frontend deps" {
            Push-Location $Frontend
            try { npm install --no-audit --no-fund } finally { Pop-Location }
        }
    }
    "test" {
        Invoke-Step "backend tests" {
            Push-Location $Backend
            try { & $Python -m pytest } finally { Pop-Location }
        }
        Invoke-Step "frontend tests" {
            Push-Location $Frontend
            try { npm test } finally { Pop-Location }
        }
    }
    "lint" {
        Invoke-Step "ruff" {
            Push-Location $Backend
            try {
                & $Python -m ruff check .
                & $Python -m ruff format --check .
            } finally { Pop-Location }
        }
        Invoke-Step "typescript" {
            Push-Location $Frontend
            try { npm run typecheck } finally { Pop-Location }
        }
    }
    "e2e" {
        $Database = Join-Path $env:TEMP "samawer-e2e-$PID.db"
        $Out = Join-Path $env:TEMP "samawer-e2e-$PID.out"
        $Err = Join-Path $env:TEMP "samawer-e2e-$PID.err"
        $env:SAMAWER_SECRET_KEY = "e2e-secret"
        $env:SAMAWER_DATABASE = $Database
        $Server = Start-Process -FilePath $Python -ArgumentList "-m", "samawer" -PassThru `
            -WindowStyle Hidden -RedirectStandardOutput $Out -RedirectStandardError $Err
        try {
            $Ready = $false
            for ($i = 0; $i -lt 40; $i++) {
                Start-Sleep -Milliseconds 500
                try {
                    $null = Invoke-RestMethod "http://127.0.0.1:5001/health"
                    $Ready = $true
                    break
                } catch {}
            }
            if (-not $Ready) { throw "API did not start: $(Get-Content $Err -Raw)" }
            Invoke-Step "recovery e2e" {
                Push-Location $Frontend
                try {
                    $env:SAMAWER_API = "http://127.0.0.1:5001"
                    npm run test:e2e
                } finally { Pop-Location }
            }
        } finally {
            Get-NetTCPConnection -LocalPort 5001 -State Listen -ErrorAction SilentlyContinue |
                ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
            if ($Server -and -not $Server.HasExited) {
                Stop-Process -Id $Server.Id -Force -ErrorAction SilentlyContinue
            }
            Remove-Item -Force -ErrorAction SilentlyContinue $Database, "$Database-wal", "$Database-shm", $Out, $Err
        }
    }
    "playwright" {
        Invoke-Step "frontend build" {
            Push-Location $Frontend
            try { npm run build } finally { Pop-Location }
        }
        Invoke-Step "playwright e2e" {
            Push-Location $Frontend
            try { npm run test:playwright } finally { Pop-Location }
        }
    }
    "dev-api" {
        Push-Location $Backend
        try { & $Python -m samawer } finally { Pop-Location }
    }
    "dev-web" {
        Push-Location $Frontend
        try { npm run dev } finally { Pop-Location }
    }
    "build" {
        Invoke-Step "frontend build" {
            Push-Location $Frontend
            try { npm run build } finally { Pop-Location }
        }
    }
    "docker" {
        Invoke-Step "docker compose" { docker compose up --build }
    }
    "clean" {
        Invoke-Step "clean artifacts" {
            Get-ChildItem -Path $Root -Recurse -Force -Directory -Include "__pycache__", ".pytest_cache", ".ruff_cache", ".vite" |
                Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
            Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $Backend ".coverage")
            Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $Frontend "dist")
        }
    }
}
