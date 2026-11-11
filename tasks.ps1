param(
    [ValidateSet("setup", "test", "lint", "e2e", "playwright", "dev-api", "dev-web", "build", "docker", "backup", "clean")]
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

function Get-DockerCli {
    $Cmd = Get-Command docker -ErrorAction SilentlyContinue
    if ($Cmd) { return $Cmd.Source }
    $WinGet = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\docker.exe"
    if (Test-Path $WinGet) { return $WinGet }
    throw "docker CLI not found; install Docker or add it to PATH"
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
        Invoke-Step "docker compose" {
            $Docker = Get-DockerCli
            Push-Location $Root
            try { & $Docker compose up --build } finally { Pop-Location }
        }
    }
    "backup" {
        $Docker = Get-DockerCli
        $Backups = Join-Path $Root "backups"
        New-Item -ItemType Directory -Force -Path $Backups | Out-Null
        Start-Transcript -Path (Join-Path $Backups "backup.log") -Append | Out-Null
        try {
            function Get-SamawerContainer {
                & $Docker ps -q --filter "label=com.docker.compose.project=samawer" --filter "label=com.docker.compose.service=samawer"
            }
            function Test-DockerEngine {
                $Job = Start-Job -ScriptBlock {
                    param($Exe)
                    & $Exe info *> $null
                    return $LASTEXITCODE
                } -ArgumentList $Docker
                if (-not (Wait-Job $Job -Timeout 15)) {
                    Stop-Job $Job -ErrorAction SilentlyContinue
                    Remove-Job $Job -Force -ErrorAction SilentlyContinue
                    return $false
                }
                $Code = Receive-Job $Job | Select-Object -Last 1
                Remove-Job $Job -Force -ErrorAction SilentlyContinue
                if ("$Code" -eq "0") {
                    & $Docker context show | Out-Null
                    return $true
                }
                return $false
            }

            Invoke-Step "docker engine" {
                if (Test-DockerEngine) { return }
                $WslTask = Get-ScheduledTask -TaskName "Samawer Docker WSL" -ErrorAction SilentlyContinue
                if ($WslTask -and $WslTask.State -ne "Running") { Start-ScheduledTask -TaskName "Samawer Docker WSL" }
                $Ubuntu = $null
                if (Get-Command wsl -ErrorAction SilentlyContinue) {
                    $ErrorActionPreference = "Continue"
                    $List = wsl --list --quiet
                    $ErrorActionPreference = "Stop"
                    $Ubuntu = $List | ForEach-Object { $_ -replace "`0", "" } | Where-Object { $_ -match "^Ubuntu" } | Select-Object -First 1
                }
                if ($Ubuntu) {
                    $env:DOCKER_HOST = "tcp://127.0.0.1:2375"
                    wsl -d Ubuntu -u root -- systemctl restart docker
                } elseif ($WslTask) {
                    $env:DOCKER_HOST = "tcp://127.0.0.1:2375"
                } else {
                    throw "Docker engine is not reachable"
                }
                for ($i = 0; $i -lt 45; $i++) {
                    Start-Sleep -Seconds 2
                    if (Test-DockerEngine) { return }
                }
                throw "Docker engine did not become reachable"
            }
            Invoke-Step "samawer stack" {
                $Id = Get-SamawerContainer
                if (-not $Id) {
                    Push-Location $Root
                    try { & $Docker compose up -d } finally { Pop-Location }
                    for ($i = 0; $i -lt 45; $i++) {
                        $Id = Get-SamawerContainer
                        if ($Id) { break }
                        Start-Sleep -Seconds 2
                    }
                }
                if (-not $Id) { throw "samawer container did not start" }
                for ($i = 0; $i -lt 60; $i++) {
                    $Health = & $Docker inspect --format "{{.State.Health.Status}}" $Id
                    if ($Health -eq "healthy") { break }
                    Start-Sleep -Seconds 2
                }
                if ($Health -ne "healthy") { throw "samawer container is not healthy" }
            }

            $Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
            $Local = Join-Path $Backups "samawer-$Stamp.db"
            Invoke-Step "sqlite backup" {
                $Id = Get-SamawerContainer
                & $Docker exec $Id python -c "import sqlite3; src = sqlite3.connect('/data/samawer.db'); dst = sqlite3.connect('/tmp/samawer-backup.db'); src.backup(dst); dst.close(); src.close()"
            }
            Invoke-Step "copy backup" {
                $Id = Get-SamawerContainer
                & $Docker cp "${Id}:/tmp/samawer-backup.db" "$Local"
            }
            Invoke-Step "verify backup" {
                & $Python -c "import sqlite3, sys; con = sqlite3.connect(sys.argv[1]); result = con.execute('PRAGMA integrity_check').fetchone()[0]; con.close(); sys.exit(0 if result == 'ok' else 1)" "$Local"
            }
            Invoke-Step "cleanup container" {
                $Id = Get-SamawerContainer
                & $Docker exec $Id rm -f /tmp/samawer-backup.db
            }
            Invoke-Step "prune backups" {
                Get-ChildItem -Path $Backups -Filter "samawer-*.db" |
                    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } |
                    Remove-Item -Force
            }
            Write-Host "backup written: $Local" -ForegroundColor Green
        } finally {
            Stop-Transcript | Out-Null
        }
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
