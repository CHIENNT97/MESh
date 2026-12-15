param(
	[string]$Target = "192.168.6.1",
	[string]$User = "root",
	[int]$Port = 22,
	[switch]$Rebuild
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ipkFile = Join-Path $scriptDir "luci-app-wifimesh_2.1.1-1_all.ipk"

if ($Rebuild -or -not (Test-Path $ipkFile)) {
	Write-Host "[deploy] Building IPK package..." -ForegroundColor Cyan
	python (Join-Path $scriptDir "build-ipk.py")
	if ($LASTEXITCODE -ne 0) { throw "build-ipk.py failed" }
}

if (-not (Test-Path $ipkFile)) {
	throw "IPK not found: $ipkFile"
}

$remote = "${User}@${Target}"
$remoteIpk = "/tmp/luci-app-wifimesh_2.1.1-1_all.ipk"

Write-Host "[deploy] Uploading IPK to ${remote}:${Port}..." -ForegroundColor Cyan
scp -P $Port -o StrictHostKeyChecking=accept-new $ipkFile "${remote}:${remoteIpk}"
if ($LASTEXITCODE -ne 0) { throw "scp upload failed" }

Write-Host "[deploy] Installing on ${Target}..." -ForegroundColor Cyan
$remoteCmd = @"
set -e
DEPS='luci-base rpcd-mod-ucode ucode ucode-mod-fs ucode-mod-log ucode-mod-socket ucode-mod-ubus ucode-mod-uci ucode-mod-uloop'
MISSING=''
for p in `$DEPS; do
  opkg list-installed | grep -q "^`$p - " || MISSING="`$MISSING `$p"
done
if [ -n "`$MISSING" ]; then
  opkg update || true
  opkg install `$MISSING
fi
opkg install --force-reinstall $remoteIpk
rm -f $remoteIpk /etc/config/wifimesh-opkg
rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache/
/etc/init.d/rpcd restart >/dev/null 2>&1 || true
echo "Service: `$(/etc/init.d/wifimesh status 2>&1 || true)"
opkg list-installed | grep wifimesh
"@

$remoteCmd | ssh -p $Port -o StrictHostKeyChecking=accept-new $remote "tr -d '\r' | sh -s"
if ($LASTEXITCODE -ne 0) { throw "Remote install failed (exit code $LASTEXITCODE)" }

Write-Host "[deploy] Done! Open http://${Target} -> Network -> WiFi Mesh" -ForegroundColor Green
