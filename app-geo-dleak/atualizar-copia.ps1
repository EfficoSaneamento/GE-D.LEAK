# Copia a versão atual do app GEO D.LEAK (PC 392) para esta pasta do repositório.
# Rode antes de cada commit:  powershell -ExecutionPolicy Bypass -File .\app-geo-dleak\atualizar-copia.ps1
# Só copia código e configuração. Planilhas, backups, relatórios e logs ficam de fora (.gitignore).

$ErrorActionPreference = 'Stop'
$destino  = $PSScriptRoot
$exb      = 'C:\exb'
$projeto  = Join-Path $env:USERPROFILE 'OneDrive - EFFICO SANEAMENTO\Área de Trabalho\VS CODE\Aplicações externas\PC 392 - GERENCIAMENTO DV EXTREMO NORTE II (SABESP) 1'
$testes   = $env:PC392_TESTES   # opcional: pasta dos testes automáticos, se estiverem fora do repositório

function Copy-Pasta($origem, $alvo) {
  if (-not (Test-Path $origem)) { Write-Host "  (não encontrado: $origem)"; return }
  if (Test-Path $alvo) { Remove-Item $alvo -Recurse -Force }
  New-Item -ItemType Directory -Force $alvo | Out-Null
  robocopy $origem $alvo /E /XD node_modules dist __pycache__ /XF *.log *.pyc | Out-Null
}

Write-Host 'Widgets PC 392…'
$wOrig = Join-Path $exb 'client\your-extensions\widgets'
Get-ChildItem $wOrig -Directory -Filter '*-pc392' | ForEach-Object {
  Copy-Pasta $_.FullName (Join-Path $destino "widgets\$($_.Name)")
}
Write-Host 'Código compartilhado…'
$sc = Join-Path $destino 'widgets\shared-code'
New-Item -ItemType Directory -Force $sc | Out-Null
foreach ($f in 'pc392.ts', 'mapa-pc392.tsx', 'configurar.tsx', 'diagnostico-mapa.tsx', 'indicadores.tsx') {
  Copy-Item (Join-Path $wOrig "shared-code\$f") $sc -Force
}
Write-Host 'Configuração do app (id 2)…'
New-Item -ItemType Directory -Force (Join-Path $destino 'config') | Out-Null
Copy-Item (Join-Path $exb 'server\public\apps\2\resources\config\config.json') (Join-Path $destino 'config\config.json') -Force

Write-Host 'Contele e sync da planilha…'
foreach ($p in 'contele', 'sync_os') {
  $alvo = Join-Path $destino $p
  New-Item -ItemType Directory -Force $alvo | Out-Null
  Get-ChildItem (Join-Path $projeto $p) -File -Include *.py, *.ipynb, *.md -Recurse -ErrorAction SilentlyContinue | ForEach-Object { Copy-Item $_.FullName $alvo -Force }
}
if ($testes -and (Test-Path $testes)) {
  Write-Host 'Testes automáticos…'
  Copy-Pasta $testes (Join-Path $destino 'testes')
}

# segurança: nada de chave da Contele no que vai para o Git
$achou = Get-ChildItem $destino -Recurse -File -Include *.py, *.ipynb, *.ts, *.tsx, *.json, *.js | Select-String -Pattern 'CONTELE_KEY\s*=\s*\\?"(?!COLE_AQUI)[^"\\]+\\?"'
if ($achou) { throw "ATENÇÃO: encontrei uma chave da Contele em $($achou.Path). Troque pelo texto COLE_AQUI antes do commit." }
Write-Host 'Pronto.'
