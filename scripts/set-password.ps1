# Sets a new password for your Lumen (Supabase) user.
# Run from the ReadingApp folder:  powershell -ExecutionPolicy Bypass -File scripts\set-password.ps1
# It uses your existing `npx supabase login` to fetch the project's secret key,
# asks for your email and a new password, and updates the user. Nothing is saved to disk.

$ErrorActionPreference = "Stop"
$ref = "ibvkkvqvzsxlbkvtmupb"
$base = "https://$ref.supabase.co/auth/v1/admin"

Write-Host "Fetching the project's secret key via the Supabase CLI..."
# Run through cmd so the CLI's harmless warnings don't stop Windows PowerShell.
$keys = (cmd /c "npx supabase projects api-keys --project-ref $ref -o json 2>nul") | Out-String | ConvertFrom-Json
$svc = ($keys | Where-Object { $_.name -eq "service_role" } | Select-Object -First 1).api_key
if (-not $svc) { $svc = ($keys | Where-Object { $_.type -eq "secret" } | Select-Object -First 1).api_key }
if (-not $svc) { throw "Could not get the secret key. Run 'npx supabase login' first." }

$headers = @{ apikey = $svc; "Content-Type" = "application/json" }
if ($svc.StartsWith("eyJ")) { $headers.Authorization = "Bearer $svc" }

$email = Read-Host "Your Lumen email"
$users = (Invoke-RestMethod -Uri "$base/users?per_page=1000" -Headers $headers).users
$user = $users | Where-Object { $_.email -eq $email.Trim() } | Select-Object -First 1
if (-not $user) { throw "No user with that email. Users in this project: $(($users | ForEach-Object email) -join ', ')" }

$p1 = Read-Host "New password (min 6 characters)" -AsSecureString
$p2 = Read-Host "Type it again" -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p1))
$plain2 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p2))
if ($plain -ne $plain2) { throw "The passwords don't match. Nothing was changed." }
if ($plain.Length -lt 6) { throw "Too short. Nothing was changed." }

$body = @{ password = $plain; email_confirm = $true } | ConvertTo-Json
Invoke-RestMethod -Method Put -Uri "$base/users/$($user.id)" -Headers $headers -Body $body | Out-Null
$plain = $null; $plain2 = $null
Write-Host "Done. Sign in to Lumen with $email and your new password." -ForegroundColor Green
