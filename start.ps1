param([switch]$Production)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Test-Path -LiteralPath '.venv\Scripts\python.exe')) {
    throw '请先按 README 安装 Python 依赖：uv venv .venv --python 3.12'
}
Push-Location -LiteralPath 'frontend'
try {
    if (-not (Test-Path -LiteralPath 'node_modules')) { npm install; if ($LASTEXITCODE -ne 0) { throw 'npm install 失败' } }
    # Local preview never invents a production canonical URL.
    if ($Production) { npm run build } else { npm run build:local }
    if ($LASTEXITCODE -ne 0) { throw '前端构建失败' }
} finally { Pop-Location }
& '.\.venv\Scripts\python.exe' -m uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000
