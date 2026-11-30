// Verifica se o site continua íntegro antes de publicar.
// Uso: node ferramentas/verificar.js   (rodar na pasta raiz do projeto)
// Não altera nenhum arquivo: só lê e informa.
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const raiz = path.resolve(__dirname, "..");
let falhas = 0;
const falha = (msg) => { falhas++; console.log("  ERRO: " + msg); };

// 1) Sintaxe de todos os .js da raiz (o navegador os carrega como <script> comum).
for (const f of fs.readdirSync(raiz).filter((n) => n.endsWith(".js"))) {
  try { new vm.Script(fs.readFileSync(path.join(raiz, f), "utf8"), { filename: f }); }
  catch (e) { falha(f + " tem erro de sintaxe: " + e.message); }
}

// 2) Todo .json da raiz precisa ser JSON válido.
for (const f of fs.readdirSync(raiz).filter((n) => n.endsWith(".json"))) {
  try { JSON.parse(fs.readFileSync(path.join(raiz, f), "utf8")); }
  catch (e) { falha(f + " não é JSON válido: " + e.message); }
}

// 3) Arquivos locais citados nas páginas HTML (src="..." e href="...") precisam existir.
for (const pagina of fs.readdirSync(raiz).filter((n) => n.endsWith(".html"))) {
  const html = fs.readFileSync(path.join(raiz, pagina), "utf8");
  for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"'#?]+)[^"']*["']/gi)) {
    const ref = m[1].trim();
    if (!ref || /^(https?:|data:|mailto:|tel:|javascript:|\/\/)/i.test(ref)) continue;
    if (!fs.existsSync(path.join(raiz, decodeURI(ref)))) falha(pagina + " aponta para \"" + ref + "\", que não existe.");
  }
}

if (falhas) { console.log("Verificação FALHOU (" + falhas + " problema(s)). Nada foi publicado."); process.exit(1); }
console.log("  Verificação OK: JavaScript, JSON e arquivos das páginas estão íntegros.");
