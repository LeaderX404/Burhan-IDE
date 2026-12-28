param([string]$IdeRoot = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$w = Join-Path $IdeRoot 'سطح_المكتب/ويندوز'
$exe = Join-Path $w 'معاينة/محرر.exe'
foreach ($line in Get-Content (Join-Path $w 'SHA256SUMS')) {
  $fields = $line -split '  ', 2
  $asset = Join-Path $w $fields[1]
  if ((Get-FileHash $asset -Algorithm SHA256).Hash.ToLowerInvariant() -ne $fields[0]) {
    throw "Native asset checksum mismatch: $asset"
  }
}
$utf8 = [Text.UTF8Encoding]::new($false, $true)
$root = Join-Path ([IO.Path]::GetTempPath()) ('برهان-' + [Guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $root | Out-Null
function Invoke-NativeFixture([string]$name, [byte[]]$inputBytes, [int]$expectedExit, [bool]$preexisting = $false, [bool]$bom = $false) {
  $dir = Join-Path $root $name
  New-Item -ItemType Directory -Path $dir | Out-Null
  $inputPath = Join-Path $dir 'input.برهان'
  $outputPath = Join-Path $dir 'output.برهان'
  $conflictPath = Join-Path $dir 'conflict.برهان'
  [IO.File]::WriteAllBytes($inputPath, $inputBytes)
  $before = (Get-FileHash $inputPath).Hash
  if ($expectedExit -eq 0) {
    $nested = Join-Path $dir 'متداخل'
    New-Item -ItemType Directory -Path $nested | Out-Null
    for ($i = 0; $i -lt 210; $i++) {
      [IO.File]::WriteAllText((Join-Path $nested ('مصدر-{0:D3}.برهان' -f $i)), 'اطبع 8', $utf8)
    }
    [IO.File]::WriteAllText((Join-Path $nested 'مصدر-000.برهان'), "دالة قيمة()`nأرجع 42`nنهاية", $utf8)
    $git = Join-Path $dir '.git' 
    New-Item -ItemType Directory -Path $git | Out-Null
    [IO.File]::WriteAllText((Join-Path $git 'input.برهان'), 'ignored', $utf8)
  }
  if ($preexisting) { [IO.File]::WriteAllText($outputPath, 'preserve', $utf8) }
  $env:BURHAN_IDE_SELF_TEST_DIR = $dir
  $p = Start-Process -FilePath $exe -PassThru
  if (-not $p.WaitForExit(420000)) { $p.Kill($true); throw "Native test timed out: $name" }
  if ($p.ExitCode -ne $expectedExit) { throw "Native test $name exited $($p.ExitCode), expected $expectedExit" }
  if ((Get-FileHash $inputPath).Hash -ne $before) { throw 'Input was modified' }
  if ($expectedExit -eq 0) {
    [byte[]]$expected = $utf8.GetBytes('اطبع 42')
    if ($bom) { $expected = [byte[]](@(239,187,191) + $expected) }
    if ([Convert]::ToHexString([IO.File]::ReadAllBytes($outputPath)) -ne [Convert]::ToHexString($expected)) { throw 'Output mismatch' }
    if ([IO.File]::ReadAllText($conflictPath, $utf8) -ne 'external') { throw 'External edit not preserved' }
    $wasm = Join-Path $dir 'compiled.wasm'
    if ((Get-FileHash $wasm -Algorithm SHA256).Hash.ToLowerInvariant() -ne '35dec8927124013ad50f22bc15c5b082713248e858e48df69c72d63a115b9104') { throw 'Compiler output differs from pinned Linux compiler' }
    $project = Join-Path $dir 'project.wasm'
    if ((Get-FileHash $project -Algorithm SHA256).Hash.ToLowerInvariant() -ne 'bf60b2ef613e463b5ff91a1670a3666e028b4ffd183c876e30e01456c9359f59') { throw 'Linked project differs from pinned Linux compiler' }
  } elseif ($preexisting) {
    if ([IO.File]::ReadAllText($outputPath, $utf8) -ne 'preserve') { throw 'Existing file overwritten' }
  } elseif (Test-Path $outputPath) { throw 'Unexpected output from rejected source' }
  if ($expectedExit -ne 0 -and (Test-Path (Join-Path $dir 'compiled.wasm'))) { throw 'Unexpected compiled output' }
  if (Get-ChildItem $dir -Filter '*.burhan-*-tmp') { throw 'Staging file left behind' }
  Write-Host "PASS actual Windows fixture (including Mazal and mapped project diagnostics for successful source): $name"
}
try {
  Invoke-NativeFixture 'lf' ($utf8.GetBytes("اطبع 1`nاطبع 2`n")) 0
  Invoke-NativeFixture 'crlf' ($utf8.GetBytes("اطبع 1`r`nاطبع 2`r`n")) 0
  Invoke-NativeFixture 'bom' ([byte[]](@(239,187,191) + $utf8.GetBytes("اطبع 1`r`n"))) 0 $false $true
  Invoke-NativeFixture 'invalid' ([byte[]]@(255,254)) 81
  Invoke-NativeFixture 'nul' ([byte[]]@(97,0,98)) 81
  Invoke-NativeFixture 'mixed' ($utf8.GetBytes("a`nb`r`n")) 81
  Invoke-NativeFixture 'oversize' ([byte[]]::new(1048577)) 81
  Invoke-NativeFixture 'existing' ($utf8.GetBytes("اطبع 1`n")) 84 $true
} finally {
  Remove-Item Env:BURHAN_IDE_SELF_TEST_DIR -ErrorAction SilentlyContinue
  Remove-Item $root -Recurse -Force
}
