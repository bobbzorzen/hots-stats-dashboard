# Removes what Install.bat added. The project files and your replays are left alone.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$statePath = Join-Path $root 'install-state.json'
$state = if (Test-Path $statePath) { Get-Content $statePath -Raw | ConvertFrom-Json }

Write-Host 'This removes the scheduled task, the stats database, your settings and anything Install added.'
if ((Read-Host 'Continue? (y/N)') -notmatch '^y') { return }

if ($state.task -and (Get-ScheduledTask -TaskName $state.task -ErrorAction SilentlyContinue)) {
    Stop-ScheduledTask -TaskName $state.task
    Unregister-ScheduledTask -TaskName $state.task -Confirm:$false
    Write-Host "Removed scheduled task $($state.task)."
}

$items = @('data', 'config.json')
if ($state.installedModules) { $items += 'node_modules' }
foreach ($item in $items) {
    if (Test-Path $item) {
        try { Remove-Item $item -Recurse -Force }
        catch { throw "Could not delete $item. Close the dashboard window and run Uninstall again." }
        Write-Host "Removed $item."
    }
}

if ($state.installedNode) {
    Write-Host 'Removing Node.js, which Install added...'
    winget uninstall --id OpenJS.NodeJS.LTS --exact
    if ($LASTEXITCODE -ne 0) { throw 'Could not remove Node.js. Remove it from Windows Settings > Apps.' }
}
if (Test-Path $statePath) { Remove-Item $statePath }
Write-Host 'Uninstalled. You can now delete this folder.'
