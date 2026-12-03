# Обновление локальной установки SQLAM с GitHub.
# Папку и имена контейнеров скрипт не переименовывает. Тома Docker не удаляет.
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }

function Stop-Update([string]$Message) {
    Write-Host $Message -ForegroundColor Red
    exit 1
}

Write-Host 'SQLAM: обновление локальной установки.'
Write-Host 'Тома Docker не удаляются. Содержимое .env на экран не выводится.'

$root = $null
$fromScript = Join-Path $PSScriptRoot '..'
if (Test-Path (Join-Path $fromScript 'docker-compose.yml')) {
    $root = (Resolve-Path $fromScript).Path
} elseif (Test-Path 'C:\Users\Amser\socoles-grader\docker-compose.yml') {
    $root = 'C:\Users\Amser\socoles-grader'
} else {
    Stop-Update 'Не найдена папка с docker-compose.yml. Запускайте скрипт из установки SQLAM.'
}
Set-Location $root
Write-Host "Папка: $root"

Write-Host 'Проверка Docker Desktop...'
docker info 1>$null 2>$null
if ($LASTEXITCODE -ne 0) {
    Stop-Update 'Docker Desktop не запущен. Запустите Docker Desktop, дождитесь готовности и повторите обновление.'
}

if (-not (Test-Path -LiteralPath (Join-Path $root '.env'))) {
    Stop-Update 'В папке нет файла .env. Обновление остановлено.'
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupRoot = 'C:\Users\Amser\socoles-backups'
if (-not (Test-Path 'C:\Users\Amser')) {
    $backupRoot = Join-Path $env:USERPROFILE 'socoles-backups'
}
$dest = Join-Path $backupRoot $stamp
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Write-Host "Запасная копия: $dest"

function Save-Dump([string]$Database, [string]$FileName) {
    $out = Join-Path $dest $FileName
    $proc = Start-Process -FilePath 'docker' -ArgumentList @('compose', 'exec', '-T', 'db', 'pg_dump', '-U', 'socoles-web', $Database) -WorkingDirectory $root -Wait -PassThru -NoNewWindow -RedirectStandardOutput $out
    if ($proc.ExitCode -ne 0) {
        Stop-Update "Не удалось снять дамп базы $Database. Обновление остановлено, файлы программы не менялись."
    }
    $len = (Get-Item -LiteralPath $out).Length
    if ($len -le 0) {
        Stop-Update "Дамп $FileName пустой. Обновление остановлено."
    }
    Write-Host "$FileName сохранён, размер $len байт."
}

Save-Dump 'manageclass' 'backup-manageclass.sql'
Save-Dump 'grader' 'backup-grader.sql'
Save-Dump 'keycloak' 'backup-keycloak.sql'
Copy-Item -LiteralPath (Join-Path $root '.env') -Destination (Join-Path $dest '.env')
Write-Host 'Копия .env сохранена. Содержимое не показывается.'

Write-Host 'Проверка локальных изменений git...'
$dirty = git status --porcelain
if ($LASTEXITCODE -ne 0) {
    Stop-Update 'Не удалось прочитать состояние git.'
}
if ($dirty) {
    Stop-Update 'Есть незафиксированные локальные изменения. Обновление остановлено. Принудительный сброс не выполняется.'
}

Write-Host 'Получение ветки с GitHub...'
git fetch https://github.com/amser6926-ui/socoles-grader.git cursor/saqml-academy-product-8bf4
if ($LASTEXITCODE -ne 0) {
    Stop-Update 'Не удалось получить ветку с GitHub. Локальные тома не трогались.'
}
git checkout -B cursor/saqml-academy-product-8bf4 FETCH_HEAD
if ($LASTEXITCODE -ne 0) {
    Stop-Update 'git checkout не выполнен. Если мешают локальные изменения, остановитесь и не делайте принудительный сброс.'
}

function Add-MissingEnvLine([string]$Name, [string]$Value) {
    $path = Join-Path $root '.env'
    $raw = [System.IO.File]::ReadAllText($path)
    if ($raw -notmatch ("(?m)^" + [regex]::Escape($Name) + "=")) {
        $utf8 = New-Object System.Text.UTF8Encoding $false
        [System.IO.File]::AppendAllText($path, "`r`n$Name=$Value`r`n", $utf8)
        Write-Host "В .env добавлена недостающая строка $Name."
    }
}
Add-MissingEnvLine 'KEYCLOAK_LOGOUT_REDIRECT_URI' 'http://localhost:3000/'
Add-MissingEnvLine 'KEYCLOAK_INSTRUCTOR_USERNAME' ''
Add-MissingEnvLine 'KEYCLOAK_INSTRUCTOR_EMAIL' ''
Add-MissingEnvLine 'KEYCLOAK_INSTRUCTOR_PASSWORD' ''

Write-Host 'Сборка образов. Дождитесь окончания.'
docker compose build
if ($LASTEXITCODE -ne 0) {
    Stop-Update 'Сборка образов не удалась.'
}
Write-Host 'Запуск контейнеров. Тома с данными не удаляются.'
docker compose up -d --force-recreate
if ($LASTEXITCODE -ne 0) {
    Stop-Update 'Запуск контейнеров не удался.'
}

Write-Host 'Журнал keycloak-bootstrap:'
docker compose logs keycloak-bootstrap
Write-Host 'Готово. Откройте в браузере только http://localhost:3000'
Write-Host 'Адрес http://127.0.0.1:3000 для входа не используйте.'
