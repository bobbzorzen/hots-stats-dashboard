# Installs what is missing, parses your replays and optionally schedules the parser.
# Everything it adds is recorded in install-state.json so Uninstall can undo it.
param([int]$Limit = 0)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$statePath = Join-Path $root 'install-state.json'
$taskName = 'HotsStatsParser'

$state = @{ installedNode = $false; installedModules = $false; task = $null }
if (Test-Path $statePath) {
    $saved = Get-Content $statePath -Raw | ConvertFrom-Json
    foreach ($key in @($state.Keys)) { $state[$key] = $saved.$key }
}
function Save-State { [IO.File]::WriteAllText($statePath, ($state | ConvertTo-Json)) }

Write-Host "`n== 1/4 Node.js"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host 'Node.js is not installed. Installing it with winget...'
    winget install --id OpenJS.NodeJS.LTS --exact --accept-source-agreements --accept-package-agreements
    if ($LASTEXITCODE -ne 0) { throw 'Could not install Node.js. Install it from https://nodejs.org and run this again.' }
    $state.installedNode = $true
    Save-State
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
$version = [version](node -p 'process.versions.node')
if ($version -lt [version]'22.18.0') { throw "Node.js $version is too old. Please update to 22.18 or newer, then run this again." }
Write-Host "Using Node.js $version"

Write-Host "`n== 2/4 Dependencies"
if (-not (Test-Path 'node_modules')) { $state.installedModules = $true; Save-State }
& npm.cmd ci --omit=dev --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'npm could not install the dependencies.' }

Write-Host "`n== 3/4 Replay folders"
if (Test-Path 'config.json') {
    Write-Host 'Keeping your existing config.json.'
} else {
    $accounts = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Heroes of the Storm\Accounts'
    $found = @(Get-ChildItem "$accounts\*\*\Replays\Multiplayer" -Directory -ErrorAction SilentlyContinue |
        ForEach-Object { [pscustomobject]@{ Path = $_.FullName; Count = @(Get-ChildItem $_.FullName -Filter *.StormReplay).Count } } |
        Where-Object Count -gt 0 | Sort-Object Count -Descending)
    if (-not $found) { throw "No replays found under $accounts. See README.md to set the folder by hand." }
    for ($i = 0; $i -lt $found.Count; $i++) {
        Write-Host ("  [{0}] {1,6} replays  {2}" -f ($i + 1), $found[$i].Count, $found[$i].Path.Substring($accounts.Length + 1))
    }
    $answer = Read-Host 'Which accounts are yours? Numbers separated by commas, "all", or Enter for 1'
    if ($answer -eq 'all') { $picked = $found }
    elseif (-not $answer) { $picked = @($found[0]) }
    else {
        $picked = @($answer -split ',' | ForEach-Object {
            $n = [int]$_.Trim()
            if ($n -lt 1 -or $n -gt $found.Count) { throw "There is no account number $n." }
            $found[$n - 1]
        })
    }
    $config = @{ replayDirs = @($picked | ForEach-Object Path); port = 8787 }
    [IO.File]::WriteAllText((Join-Path $root 'config.json'), ($config | ConvertTo-Json))
}

Write-Host "`n== 4/4 Parsing replays (a few minutes the first time)"
if ($Limit -gt 0) { node src\parse.ts --limit $Limit } else { node src\parse.ts }
if ($LASTEXITCODE -ne 0) { throw 'Parsing failed.' }

$answer = Read-Host "`nParse new replays automatically in the background? (y/N)"
if ($answer -match '^y') {
    $minutes = Read-Host 'How often, in minutes? (Enter for 30)'
    if (-not $minutes) { $minutes = 30 }
    $node = (Get-Command node).Source
    # conhost --headless keeps a console window from flashing up on every run.
    $action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless `"$node`" src\parse.ts" -WorkingDirectory $root
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes([int]$minutes) -RepetitionInterval (New-TimeSpan -Minutes ([int]$minutes))
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
    $state.task = $taskName
    Write-Host "Scheduled every $minutes minutes (Task Scheduler: $taskName)."
}
Save-State
Write-Host "`nDone. Double-click Start-Dashboard.bat to see your stats."
