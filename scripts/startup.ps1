<#
.SYNOPSIS
  Installs or removes the Windows scheduled task that starts Leafly in the background at login.

.DESCRIPTION
  The task runs scripts/start.mjs with no console window (conhost --headless). It runs only
  while you're logged in, so the hourly Sync runs whenever the PC is on and awake.
  The URL Leafly chose (first free port from 3000) is written to data/url.txt.

.EXAMPLE
  pnpm startup:install
  pnpm startup:uninstall
#>
param(
  [switch]$Install,
  [switch]$Uninstall,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$TaskName = 'Leafly'
$Repo = Split-Path -Parent $PSScriptRoot

if ($Uninstall) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Output "Removed the '$TaskName' startup task."
  } else {
    Write-Output "No '$TaskName' startup task is installed."
  }
  exit 0
}

if (-not $Install) {
  Write-Output 'Use -Install or -Uninstall.'
  exit 1
}

# Resolve node's real path: version managers like fnm hand out temporary per-shell paths.
$Node = (& node -p "require('fs').realpathSync(process.execPath)").Trim()
if (-not (Test-Path $Node)) { throw "Couldn't find node.exe (got '$Node')." }
$Start = Join-Path $Repo 'scripts\start.mjs'

$Action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless `"$Node`" `"$Start`"" -WorkingDirectory $Repo
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew

if ($DryRun) {
  Write-Output "Would register '$TaskName':"
  Write-Output "  run:     conhost.exe $($Action.Arguments)"
  Write-Output "  in:      $Repo"
  Write-Output "  trigger: at log on of $env:USERDOMAIN\$env:USERNAME"
  exit 0
}

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings `
  -Description 'Starts Leafly (personal finance) in the background and keeps it syncing hourly.' -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Output "Installed '$TaskName'. It's starting now and will start at every login."
Write-Output "Its address will be in $(Join-Path $Repo 'data\url.txt'); logs in data\leafly.log."
