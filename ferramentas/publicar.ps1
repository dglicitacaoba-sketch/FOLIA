# Publica as alterações do F.O.L.I.A. no GitHub com segurança.
# Uso (no terminal do VS Code, na pasta do projeto):
#   .\ferramentas\publicar.ps1 "descrição do que mudou"
# Ou: menu Terminal > Run Task... > "Publicar no GitHub"
param([string]$Mensagem)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location (Split-Path $PSScriptRoot -Parent)

function Parar($texto) { Write-Host ""; Write-Host "PARADO: $texto" -ForegroundColor Red; exit 1 }
function Etapa($texto) { Write-Host ""; Write-Host "== $texto" -ForegroundColor Cyan }

# 1) Ativa a trava de segurança (uma vez por computador; repetir não faz mal).
git config core.hooksPath ferramentas/hooks

# 2) Só publica a partir do ramo main.
$ramo = (git branch --show-current).Trim()
if ($ramo -ne "main") { Parar "você está no ramo '$ramo'. Volte para o main: git switch main" }

# 3) Traz o que houver de novo no GitHub antes de enviar (sem mesclar nada à força).
Etapa "Buscando novidades do GitHub"
git pull --ff-only
if ($LASTEXITCODE -ne 0) { Parar "o GitHub tem alterações que conflitam com as suas. Peça ajuda antes de continuar." }

# 4) Mostra o que vai subir.
Etapa "Alterações encontradas"
$mudancas = git status --porcelain
if (-not $mudancas) { Write-Host "Nada para publicar: está tudo igual ao GitHub."; exit 0 }
git status --short

# 5) Confere a integridade do site.
Etapa "Verificando o site"
node ferramentas/verificar.js
if ($LASTEXITCODE -ne 0) { Parar "corrija os erros acima antes de publicar." }

# 6) Confirmação.
if (-not $Mensagem) { $Mensagem = Read-Host "Descreva em poucas palavras o que mudou" }
if (-not $Mensagem.Trim()) { Parar "a descrição não pode ficar vazia." }
$ok = Read-Host "Publicar estas alterações no GitHub? (s/n)"
if ($ok -notmatch '^[sS]') { Parar "publicação cancelada por você. Nada foi enviado." }

# 7) Commit (a trava bloqueia PDFs e credenciais) e envio.
Etapa "Gravando e enviando"
git add -A
git commit -m $Mensagem
if ($LASTEXITCODE -ne 0) { git reset -q; Parar "o commit foi bloqueado (veja a mensagem acima). Nada foi enviado." }
git push
if ($LASTEXITCODE -ne 0) { Parar "o commit foi feito no seu computador, mas o envio falhou. Confira o login no GitHub e rode o script de novo." }

Write-Host ""
Write-Host "Publicado. O GitHub Pages atualiza o site em 1 a 2 minutos." -ForegroundColor Green
