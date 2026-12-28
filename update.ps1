# Installs Wish Prompt, or updates it to the latest release on GitHub.
#   irm https://raw.githubusercontent.com/yuuseixd/Wish-Prompt/main/update.ps1 | iex
# It downloads the same installer as the Releases page, checks its SHA-256 and runs it for your user only.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # the progress bar makes Windows PowerShell download much slower
  $repo = 'yuuseixd/Wish-Prompt'
  $file = $null

  function Get-InstalledVersion {
    $keys = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
    $app = Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Wish Prompt*' } | Select-Object -First 1
    if ($app) { [version]$app.DisplayVersion }
  }

  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $release = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest"
    $latest = [version]($release.tag_name -replace '^v')
    $current = Get-InstalledVersion

    if ($current -and $current -ge $latest) {
      Write-Host "Wish Prompt $current is up to date."
      return
    }

    # The installer would close the app by force, and unsaved text would be lost.
    if (Get-Process 'Wish Prompt' -ErrorAction SilentlyContinue) {
      Write-Host "Wish Prompt $latest is available. Close the app, then run this command again." -ForegroundColor Yellow
      return
    }

    $name = "Wish-Prompt-Setup-$latest.exe"
    $asset = $release.assets | Where-Object { $_.name -eq $name }
    if (-not $asset -or $asset.digest -notlike 'sha256:*') { throw "Release $latest has no installer that can be checked." }

    Write-Host "Downloading Wish Prompt $latest ($([math]::Round($asset.size / 1MB)) MB)..."
    $file = Join-Path ([IO.Path]::GetTempPath()) "$([guid]::NewGuid())-$name"
    Invoke-WebRequest "https://github.com/$repo/releases/download/$($release.tag_name)/$name" -OutFile $file -UseBasicParsing
    if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $asset.digest.Substring(7)) { throw 'The download does not match the SHA-256 published on GitHub.' }

    Write-Host 'Installing...'
    $options = @('/S', '--force-run')
    if ($current) { $options = @('--updated') + $options }
    $setup = Start-Process $file -ArgumentList $options -PassThru
    $null = $setup.Handle # without this, Windows PowerShell loses the exit code
    $setup.WaitForExit()
    if ($setup.ExitCode -ne 0) { throw "The installer stopped with code $($setup.ExitCode)." }
    if ((Get-InstalledVersion) -ne $latest) { throw 'The installer finished, but the version did not change.' }
    Write-Host "Wish Prompt $latest is installed and opening." -ForegroundColor Green
  } catch {
    Write-Host "Wish Prompt was not updated: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "You can download the installer at https://github.com/$repo/releases/latest"
  } finally {
    if ($file) { Remove-Item $file -Force -ErrorAction SilentlyContinue }
  }
}
