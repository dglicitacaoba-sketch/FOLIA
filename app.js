// F.O.L.I.A. — Interface com login, perfis, pedidos na nuvem, consolidação, atas, usuários, histórico e planilhas.
// Depende de: dados.js (FOLIA_DADOS), calc.js (FoliaCalc), xlsx.full.min.js (XLSX) e nuvem.js (FoliaNuvem).

(function () {
  "use strict";

  var D = FOLIA_DADOS;
  var R = D.regras;
  var IDX = {};
  function normalizarTexto(t) { return String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function curta(d) {
    var s = String(d || "");
    s = s.replace(/^FORNECIMENTO,\s*(?:MONTAGEM|DESMONTAGEM)[^-]{0,60}-\s*/, "");
    s = s.replace(/^FORNECIMENTO, MONTAGEM, INSTALAÇÃO E DESMONTAGEM DE\s+/, "");
    return s || String(d || "");
  }
  D.itens.forEach(function (i) { i.curta = curta(i.descricao); i.busca = normalizarTexto(i.codigo + " " + i.descricao); IDX[i.codigo] = i; });

  var STATUS = {
    rascunho: "Rascunho", enviado: "Enviado para aprovação", aprovado: "Aprovado",
    em_fiscalizacao: "Em fiscalização", encerrado: "Encerrado", cancelado: "Cancelado"
  };
  var CONTA_NO_SAQUE = ["enviado", "aprovado", "em_fiscalizacao", "encerrado"];
  var PERFIS = { unidade: "Unidade demandante", gestor: "Gestor (CLIC/CPLAM)", fiscal: "Fiscal", consulta: "Consulta", governanca: "Governança (somente leitura)" };
  function somenteLeitura() { return !!eu && eu.perfil === "governanca"; }

  // ---------- utilidades ----------
  var fmt = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function rs(v) { return "R$ " + fmt.format(v || 0); }
  function pct(f) { return fmt.format((f || 0) * 100) + "%"; }
  function num(v) { return fmt.format(v || 0); }
  function numCurto(v) { return num(v).replace(/,00$/, ""); }
  function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function clonar(o) { return JSON.parse(JSON.stringify(o)); }
  function lerNumero(v) { var s = String(v).trim(); if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", "."); return Number(s) || 0; }
  // Segurança: só formata AAAA-MM-DD; qualquer outro texto perde os caracteres que poderiam virar HTML.
  function dataBR(iso) { if (!iso) return ""; var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso)); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(iso).replace(/[<>&"']/g, ""); }
  function dataHora(ts) {
    if (!ts) return "";
    var d = ts.toDate ? ts.toDate() : (ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts));
    return isNaN(d) ? "" : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  }
  function hoje() { return new Date().toISOString().slice(0, 10); }
  function carregar(chave, padrao) { try { var v = localStorage.getItem(chave); return v ? JSON.parse(v) : padrao; } catch (e) { return padrao; } }
  function gravar(chave, valor) { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch (e) { /* sem armazenamento local */ } }
  function toast(msg) {
    var t = document.getElementById("toast");
    t.textContent = msg; t.classList.add("visivel");
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("visivel"); }, 3200);
  }
  function selStatus(s) { return '<span class="status st-' + esc(s) + '">' + esc(STATUS[s] || s) + "</span>"; }
  function nomeLote(n) {
    var l = lotes.filter(function (x) { return x.numero === Number(n); })[0] || D.lotesIniciais.filter(function (x) { return x.numero === Number(n); })[0];
    return l ? l.nome : "";
  }
  function nn(n) { var s = String(n); return /^\d+$/.test(s) ? s.padStart(2, "0") : s.replace(/[<>&"']/g, ""); }
  function opOrgaos(sel) {
    return '<option value="">Selecione…</option>' + D.orgaos.map(function (o) {
      return '<option value="' + o.sigla + '"' + (sel === o.sigla ? " selected" : "") + ">" + o.sigla + " — " + esc(o.nome) + "</option>";
    }).join("");
  }
  function ocupado(botao, sim) { if (!botao) return; botao.disabled = sim; botao.style.opacity = sim ? 0.6 : 1; }

  // ---------- campo de busca com lista (combobox) ----------
  // itens: [{ valor, titulo, detalhe, busca }]; aoEscolher(valor)
  function montarBusca(alvo, cfg) {
    alvo.innerHTML = '<div class="combo"><input type="search" autocomplete="off" placeholder="' + esc(cfg.placeholder || "Digite para buscar…") + '"' +
      (cfg.valorInicial ? ' value="' + esc(cfg.valorInicial) + '"' : "") + '><div class="combo-lista" hidden></div></div>';
    var campo = alvo.querySelector("input"), lista = alvo.querySelector(".combo-lista"), ativo = -1, filtrados = [];
    cfg.itens.forEach(function (i) { i._b = normalizarTexto(i.busca || (i.titulo + " " + (i.detalhe || ""))); });
    function desenhar() {
      var partes = normalizarTexto(campo.value === cfg.valorInicial ? "" : campo.value.trim()).split(/\s+/).filter(Boolean);
      filtrados = cfg.itens.filter(function (i) { return partes.every(function (pt) { return i._b.indexOf(pt) >= 0; }); });
      ativo = filtrados.length ? 0 : -1;
      lista.innerHTML = filtrados.length ? filtrados.map(function (i, k) {
        return '<div class="combo-op' + (k === ativo ? " ativo" : "") + '" data-k="' + k + '"><b>' + esc(i.titulo) + "</b>" + (i.detalhe ? "<small>" + esc(i.detalhe) + "</small>" : "") + "</div>";
      }).join("") : '<div class="combo-vazio">' + esc(cfg.vazio || "Nada encontrado.") + "</div>";
      lista.hidden = false;
    }
    function marcar(k) {
      var ops = lista.querySelectorAll(".combo-op"); if (!ops.length) return;
      ativo = (k + ops.length) % ops.length;
      ops.forEach(function (o, j) { o.classList.toggle("ativo", j === ativo); });
      ops[ativo].scrollIntoView({ block: "nearest" });
    }
    function escolher(k) { var i = filtrados[k]; if (!i) return; lista.hidden = true; campo.blur(); cfg.aoEscolher(i.valor); }
    campo.addEventListener("focus", function () { if (campo.value === cfg.valorInicial) campo.select(); desenhar(); });
    campo.addEventListener("input", desenhar);
    campo.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { e.preventDefault(); marcar(ativo + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); marcar(ativo - 1); }
      else if (e.key === "Enter") { e.preventDefault(); escolher(ativo); }
      else if (e.key === "Escape") { lista.hidden = true; campo.blur(); }
    });
    lista.addEventListener("mousedown", function (e) { var o = e.target.closest(".combo-op"); if (o) { e.preventDefault(); escolher(Number(o.dataset.k)); } });
    campo.addEventListener("blur", function () { setTimeout(function () { lista.hidden = true; if (cfg.valorInicial !== undefined && campo.value !== cfg.valorInicial) campo.value = cfg.valorInicial || ""; }, 150); });
  }

  // ---------- estado ----------
  var N = null;              // FoliaNuvem
  var eu = null;             // cadastro do usuário logado
  var atas = [];
  var lotes = [];
  var pedidos = [];
  var usuarios = [];
  var rascunho = null;
  var abaAtual = null;
  var buscaCatalogo = { termo: "", grupo: "", calculo: "" };

  function chaveRascunho() { return "folia.rascunho." + eu.uid; }
  function salvarRascunho() { gravar(chaveRascunho(), rascunho); }
  function novoRascunho() {
    return { id: null, numero: null, status: "rascunho", orgao: eu.perfil === "unidade" ? eu.orgao : "", unidade: eu.perfil === "unidade" ? eu.unidade : "",
      evento: "", municipio: "", local: "", inicio: "", fim: "", dias: 3, responsavel: "", contato: "", loteId: "", estruturas: [], fiscais: [], regraCalculo: FoliaCalc.REGRA_ATUAL };
  }
  // Regra de cálculo (calc.js): pedidos salvos antes desta versão não têm "regraCalculo" e seguem a regra anterior
  // (Grupo II sem desconto) para que nenhum valor salvo mude sozinho. Ao abrir um desses pedidos para editar,
  // o editor já mostra os valores pela regra do TR e guarda o total antigo só para exibir o aviso; vale ao salvar.
  function regraAnterior(p) { return FoliaCalc.regraDoPedido(p) < FoliaCalc.REGRA_ATUAL; }
  function prepararEdicao(r) {
    if (!r || !podeEditar(r) || !regraAnterior(r)) return r;
    if (r.id) r._regraAnterior = { total: FoliaCalc.calcularPedido(r, fonteDesconto(r), IDX, R).total };
    r.regraCalculo = FoliaCalc.REGRA_ATUAL;
    return r;
  }
  function rotuloRegra(res) { return res.descontoGrupoII ? "Sim — regra do TR (5.6.1.1 e 5.6.1.3)" : "Não — regra anterior"; }
  function atasAtivas() { return atas.filter(function (a) { return a.ativa !== false; }); }
  function acharAta(id) { return atas.filter(function (a) { return a.id === id; })[0] || null; }
  function acharLote(id) { return lotes.filter(function (l) { return l.id === id; })[0] || null; }
  function lotesOrdenados() { return lotes.slice().sort(function (a, b) { return a.numero - b.numero; }); }
  // Regra: só lote HOMOLOGADO pode ser incluído em pedido
  var STATUS_PEDIDO = "HOMOLOGADO";
  function loteHomologado(l) { return !!l && l.status === STATUS_PEDIDO; }
  // Ata ativa que contém o lote (cada lote pertence a no máximo uma ata ativa)
  function ataDoLote(loteId) { return atasAtivas().filter(function (a) { return (a.lotes || []).indexOf(loteId) >= 0; })[0] || null; }
  function rotuloLote(l) { return "Lote " + nn(l.numero) + " — " + l.nome + " · " + (l.fornecedor || "sem fornecedor") + " · desconto " + pct(l.desconto) + " · " + (l.status || ""); }
  // Fonte do desconto de um pedido salvo (pedidos antigos, anteriores aos lotes, usavam a ata)
  function fonteDesconto(p) { return p.lote || p.ata || null; }
  function rotuloLoteAta(p) {
    if (p.lote) return "Lote " + nn(p.lote.numero) + (p.ata && p.ata.numero ? " · ARP " + p.ata.numero : " · sem ata");
    if (p.ata) return "ARP " + p.ata.numero + " · L" + p.ata.lote;
    return "—";
  }
  function nomeUsuario(id) { var u = usuarios.filter(function (x) { return x.uid === id; })[0]; return u ? u.nome : ""; }
  // nomes dos fiscais do pedido (gravados junto com a designação, para que todos os perfis os vejam)
  function nomesFiscaisDe(p) {
    var info = p.fiscaisInfo || [];
    return (p.fiscais || []).map(function (id) { var i = info.filter(function (x) { return x.uid === id; })[0]; return i ? i.nome : nomeUsuario(id); }).filter(Boolean);
  }
  // A unidade demandante registra a OS e designa os fiscais depois que o pedido é aprovado (CLIC/CPLAM)
  function podeRegistrarOS(p) {
    return !!eu && eu.perfil === "unidade" && p.orgao === eu.orgao && p.unidade === eu.unidade && ["aprovado", "em_fiscalizacao"].indexOf(p.status) >= 0;
  }

  function podeEditar(p) {
    if (!eu) return false;
    if (eu.perfil === "gestor") return p.status !== "encerrado" && p.status !== "cancelado";
    if (eu.perfil === "unidade") return (!p.id || p.autorUid === eu.uid) && (p.status === "rascunho" || p.status === "enviado" || !p.status);
    return false;
  }
  function abasDoPerfil() {
    var p = eu.perfil;
    var a = [];
    if (p === "gestor" || p === "governanca" || p === "consulta") a.push(["dashboard", "Dashboard"]);
    if (p === "unidade" || p === "gestor") a.push(["pedido", "Novo pedido"]);
    a.push(["pedidos", p === "unidade" ? "Pedidos da unidade" : p === "fiscal" ? "Pedidos designados" : "Pedidos"]);
    if (p === "unidade" || p === "fiscal") a.push(["dashboard", "Dashboard"]);
    if (p === "gestor" || p === "consulta" || p === "governanca") a.push(["consolidacao", "Consolidação"]);
    if (p === "gestor" || p === "governanca") { a.push(["lotes", "Lotes"]); a.push(["atas", "Atas de RP"]); a.push(["usuarios", "Usuários"]); a.push(["historico", "Histórico"]); }
    a.push(["catalogo", "Catálogo"]);
    return a;
  }

  // =====================================================================
  // INÍCIO E SESSÃO
  // =====================================================================
  function iniciar() {
    N = window.FoliaNuvem;
    N.observarSessao(aoMudarSessao);
  }
  if (window.FoliaNuvem) iniciar(); else window.addEventListener("folia-nuvem-pronta", iniciar);
  setTimeout(function () {
    if (!N) document.getElementById("acesso").innerHTML = '<div class="card"><h2>Não foi possível conectar</h2><p class="aviso erro">O módulo de acesso (nuvem.js) não carregou. Verifique a conexão com a internet e se o arquivo nuvem.js está no repositório.</p></div>';
  }, 10000);

  function aoMudarSessao(s) {
    var app = document.getElementById("app"), acesso = document.getElementById("acesso");
    if (s.estado !== "ativo") {
      eu = null; app.style.display = "none"; acesso.style.display = "block";
      document.getElementById("menu").innerHTML = ""; document.getElementById("caixa-usuario").innerHTML = "";
      renderAcesso(s);
      return;
    }
    eu = s.usuario;
    acesso.style.display = "none"; app.style.display = "block";
    var bt0 = document.getElementById("barra-total"); if (bt0) bt0.innerHTML = "";
    document.getElementById("caixa-usuario").innerHTML = "<b>" + esc(eu.nome) + "</b><br>" + esc(PERFIS[eu.perfil]) +
      (eu.orgao ? " · " + esc(eu.orgao) + (eu.unidade ? " / " + esc(eu.unidade) : "") : "") + '<br><button id="btn-sair">Sair</button>';
    document.getElementById("btn-sair").onclick = function () { N.sair(); };
    document.getElementById("menu").innerHTML = abasDoPerfil().map(function (a) { return '<button data-aba="' + a[0] + '">' + a[1] + "</button>"; }).join("");
    rascunho = prepararEdicao(carregar(chaveRascunho(), null)) || novoRascunho();
    carregarDados().then(function () { abrirAba(abasDoPerfil()[0][0]); });
  }

  function carregarDados() {
    var tarefas = [N.listarAtas().then(function (l) { atas = l; }), N.listarLotes().then(function (l) { lotes = l; }), N.listarPedidos().then(function (l) { pedidos = l; })];
    if (eu.perfil === "gestor" || eu.perfil === "governanca") tarefas.push(N.listarUsuarios().then(function (l) { usuarios = l; }));
    return Promise.all(tarefas).catch(function (e) { toast("Erro ao carregar dados: " + e.message); });
  }

  // ---------- tela de acesso ----------
  var modoAcesso = "entrar";
  function renderAcesso(s) {
    var el = document.getElementById("acesso");
    if (s.estado === "nao_verificado") {
      el.innerHTML = '<div class="card"><h2>Confirme seu e-mail</h2><p class="dica">Enviamos um link de confirmação para <b>' + esc(s.email) +
        "</b>. Abra o e-mail (veja também a caixa de spam), clique no link e depois clique em \"Já confirmei\".</p>" +
        '<div class="linha-acoes"><button class="btn" id="ac-recarregar">Já confirmei</button><button class="btn sec" id="ac-reenviar">Reenviar e-mail</button><button class="btn sec" id="ac-sair">Sair</button></div></div>';
      document.getElementById("ac-recarregar").onclick = function () { N.recarregarSessao(); };
      document.getElementById("ac-reenviar").onclick = function () { N.reenviarVerificacao().then(function () { toast("E-mail reenviado."); }, function (e) { toast(e.message); }); };
      document.getElementById("ac-sair").onclick = function () { N.sair(); };
      return;
    }
    if (s.estado === "pendente") {
      el.innerHTML = '<div class="card"><h2>Cadastro aguardando aprovação</h2><p class="dica">Seu cadastro foi recebido. O gestor (CLIC/CPLAM) precisa aprová-lo e definir seu perfil de acesso. Depois disso, entre novamente.</p>' +
        '<div class="linha-acoes"><button class="btn" id="ac-recarregar">Verificar novamente</button><button class="btn sec" id="ac-sair">Sair</button></div></div>';
      document.getElementById("ac-recarregar").onclick = function () { location.reload(); };
      document.getElementById("ac-sair").onclick = function () { N.sair(); };
      return;
    }
    if (s.estado === "sem_cadastro") {
      el.innerHTML = '<div class="card"><h2>Complete seu cadastro</h2><p class="dica">Conta: ' + esc(s.email) + "</p>" +
        '<form id="f-completar"><label>Nome completo<input name="nome" required></label><label>Órgão<select name="orgao" required>' + opOrgaos("") + "</select></label>" +
        '<label>Unidade<input name="unidade" required placeholder="Ex.: CENAR, 1º GBM, DEPOM"></label><button class="btn">Enviar cadastro</button></form>' +
        '<p><button class="btn sec" id="ac-sair">Sair</button></p></div>';
      document.getElementById("ac-sair").onclick = function () { N.sair(); };
      document.getElementById("f-completar").onsubmit = function (e) {
        e.preventDefault(); var f = e.target;
        N.completarCadastro({ nome: f.nome.value, orgao: f.orgao.value, unidade: f.unidade.value }).then(function () { location.reload(); }, function (er) { toast(er.message); });
      };
      return;
    }
    if (s.estado === "erro") {
      el.innerHTML = '<div class="card"><h2>Não foi possível carregar seu cadastro</h2><p class="aviso erro">' + esc(s.erro) + '</p><button class="btn sec" id="ac-sair">Sair</button></div>';
      document.getElementById("ac-sair").onclick = function () { N.sair(); };
      return;
    }
    // anônimo
    var form;
    if (modoAcesso === "entrar") {
      form = '<form id="f-acesso"><label>E-mail<input name="email" type="email" autocomplete="username" required></label>' +
        '<label>Senha<input name="senha" type="password" autocomplete="current-password" required></label><button class="btn">Entrar</button></form>';
    } else if (modoAcesso === "cadastrar") {
      form = '<form id="f-acesso"><label>Nome completo<input name="nome" required></label><label>E-mail<input name="email" type="email" autocomplete="username" required></label>' +
        '<label>Senha (mínimo 6 caracteres)<input name="senha" type="password" minlength="6" autocomplete="new-password" required></label>' +
        '<label>Órgão<select name="orgao" required>' + opOrgaos("") + "</select></label>" +
        '<label>Unidade<input name="unidade" required placeholder="Ex.: CENAR, 1º GBM, DEPOM"></label>' +
        '<p class="dica" style="margin:0">Use o nome da unidade como os colegas usam: quem tiver a mesma unidade verá os mesmos pedidos. O gestor pode corrigir depois.</p>' +
        '<button class="btn">Criar conta</button></form>';
    } else {
      form = '<form id="f-acesso"><label>E-mail cadastrado<input name="email" type="email" required></label><button class="btn">Enviar link para redefinir a senha</button></form>';
    }
    el.innerHTML = '<div class="card"><h2 style="margin-bottom:12px">Acesso ao F.O.L.I.A.</h2><div class="abas-acesso">' +
      [["entrar", "Entrar"], ["cadastrar", "Criar conta"], ["senha", "Esqueci a senha"]].map(function (m) {
        return '<button data-modo="' + m[0] + '" class="' + (modoAcesso === m[0] ? "ativo" : "") + '">' + m[1] + "</button>";
      }).join("") + "</div>" + form + "</div>";
    el.querySelectorAll("[data-modo]").forEach(function (b) { b.onclick = function () { modoAcesso = b.dataset.modo; renderAcesso(s); }; });
    document.getElementById("f-acesso").onsubmit = function (e) {
      e.preventDefault(); var f = e.target; var b = f.querySelector("button"); ocupado(b, true);
      var acao;
      if (modoAcesso === "entrar") acao = N.entrar(f.email.value, f.senha.value);
      else if (modoAcesso === "cadastrar") {
        if (!f.orgao.value) { ocupado(b, false); return toast("Selecione o órgão."); }
        acao = N.cadastrar({ nome: f.nome.value, email: f.email.value, senha: f.senha.value, orgao: f.orgao.value, unidade: f.unidade.value })
          .then(function () { toast("Conta criada. Confirme o e-mail que enviamos."); });
      } else acao = N.redefinirSenha(f.email.value).then(function () { toast("Se o e-mail estiver cadastrado, você receberá o link."); modoAcesso = "entrar"; renderAcesso(s); });
      acao.catch(function (er) { toast(er.message); }).then(function () { ocupado(b, false); });
    };
  }

  // ---------- navegação ----------
  document.getElementById("menu").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-aba]"); if (b) abrirAba(b.dataset.aba);
  });
  function abrirAba(nome) {
    // Só abre abas do perfil logado (defesa extra: os dados já são protegidos pelas regras do Firestore).
    if (!eu || !abasDoPerfil().some(function (a) { return a[0] === nome; })) return;
    if (abaAtual === "lotes" && nome !== "lotes" && lotesAlterados().length &&
      !confirm("Há lotes com alterações não salvas. Sair da aba e descartá-las?")) {
      document.querySelectorAll("#menu button").forEach(function (b) { b.classList.toggle("ativo", b.dataset.aba === "lotes"); });
      return;
    }
    abaAtual = nome;
    document.body.classList.toggle("com-barra", nome === "pedido");
    document.querySelectorAll("#menu button").forEach(function (b) { b.classList.toggle("ativo", b.dataset.aba === nome); if (b.dataset.aba === nome && b.scrollIntoView) b.scrollIntoView({ block: "nearest", inline: "center" }); });
    document.querySelectorAll(".aba").forEach(function (s) { s.classList.toggle("ativa", s.id === "aba-" + nome); });
    ({ dashboard: renderDashboard, pedido: renderPedido, pedidos: renderPedidos, consolidacao: renderConsolidacao, lotes: renderLotes, atas: renderAtas, usuarios: renderUsuarios,
      historico: renderHistorico, catalogo: renderCatalogo })[nome]();
    window.scrollTo(0, 0);
  }

  // =====================================================================
  // ABA: PEDIDO (criar / editar / visualizar)
  // =====================================================================
  function renderPedido() {
    var el = document.getElementById("aba-pedido");
    var leitura = !podeEditar(rascunho);
    var dis = leitura ? " disabled" : "";
    var lote = acharLote(rascunho.loteId);
    var ataLote = lote ? ataDoLote(lote.id) : null;
    var homologados = lotesOrdenados().filter(loteHomologado);
    // um pedido já salvo com lote que deixou de estar homologado continua visível, marcado
    if (lote && !loteHomologado(lote)) homologados = homologados.concat([lote]);
    var opLotes = '<option value="">' + (homologados.length ? "Selecione o lote homologado…" : "Nenhum lote homologado até o momento") + "</option>" +
      homologados.map(function (l) { return '<option value="' + l.id + '"' + (l.id === rascunho.loteId ? " selected" : "") + ">" + esc(rotuloLote(l)) + (loteHomologado(l) ? "" : " — NÃO HOMOLOGADO") + "</option>"; }).join("");

    var orgaoFixo = eu.perfil !== "gestor";

    el.innerHTML =
      (rascunho.id ? '<div class="faixa-leitura">Pedido <b>' + esc(rascunho.numero) + "</b> · " + selStatus(rascunho.status) +
        (rascunho.autorNome ? " · criado por " + esc(rascunho.autorNome) : "") + (rascunho.os && rascunho.os.numero ? " · OS nº " + esc(rascunho.os.numero) : "") +
        (leitura ? " · <b>somente leitura</b>" + (eu.perfil === "unidade" ? " (só o autor edita, e apenas até a aprovação do pedido)" : "") : "") + "</div>" : "") +
      '<div class="layout-pedido"><div>' +
      '<div class="card"><h2>1. Identificação do pedido</h2><p class="dica">Dados da unidade e do evento, usados na Ordem de Serviço e na planilha de fiscalização.</p>' +
      '<div class="grade">' +
      (orgaoFixo ? '<label>Órgão<input value="' + esc(rascunho.orgao) + '" readonly></label><label>Unidade<input value="' + esc(rascunho.unidade) + '" readonly></label>'
        : '<label>Órgão<select data-campo="orgao"' + dis + ">" + opOrgaos(rascunho.orgao) + "</select></label>" +
          '<label>Unidade<input data-campo="unidade" value="' + esc(rascunho.unidade) + '" placeholder="Ex.: CENAR"' + dis + "></label>") +
      campo("Evento / operação", "evento", "Ex.: Carnaval 2027", "largo", "", dis) +
      campo("Município", "municipio", "Ex.: Salvador", "", "", dis) +
      campo("Local / endereço", "local", "Ex.: Campo Grande", "largo", "", dis) +
      campo("Início do evento", "inicio", "", "", "date", dis) +
      campo("Fim do evento", "fim", "", "", "date", dis) +
      campo("Dias de realização do evento", "dias", "", "", "number", dis) +
      campo("Responsável local", "responsavel", "Nome e posto/cargo", "", "", dis) +
      campo("Telefone / e-mail", "contato", "", "", "", dis) +
      '</div><p class="dica" style="margin-top:10px">Dias de realização: só os dias do evento. Montagem e desmontagem já estão nas 85 unidades fixas (TR 7.1.1.1.2.3). Abaixo de 3 dias, a medição considera 3 (TR 7.1.1.1.2.7).</p></div>' +

      '<div class="card"><h2>2. Lote</h2><p class="dica">Só aparecem os lotes <b>homologados</b>. O desconto vem do lote e incide só sobre composições de unidade física; diárias e turnos não recebem desconto. A ata é identificada automaticamente a partir do lote.</p>' +
      (leitura ? '<label>Lote<input readonly value="' + esc(lote ? rotuloLote(lote) : (rascunho.lote ? "Lote " + nn(rascunho.lote.numero) + " — " + rascunho.lote.nome : "")) + '"></label>'
        : '<label>Lote (digite número, região, fornecedor ou CNPJ)<div id="busca-lote"></div></label>') +
      (lote ? '<div class="ata-info"><b>Lote ' + nn(lote.numero) + " — " + esc(lote.nome) + "</b>" +
        "<br>Fornecedor: " + esc(lote.fornecedor || "—") + (lote.cnpj ? " · CNPJ " + esc(lote.cnpj) : "") +
        "<br>Desconto: <b>" + pct(lote.desconto) + "</b> · Situação: " + esc(lote.status || "—") +
        "<br>Ata: " + (ataLote ? "<b>ARP " + esc(ataLote.numero) + "</b>" : '<b style="color:var(--laranja)">lote ainda sem ata cadastrada</b>') + "</div>" : "") + "</div>" +

      (leitura ? "" : '<div class="card"><h2>3. Estruturas e composições</h2><p class="dica">Adicione uma estrutura-modelo e ajuste as quantidades, ou crie uma estrutura nova com composições do catálogo.</p>' +
        '<div class="linha-acoes"><label style="flex:1 1 420px">Estrutura-modelo (digite o nome: ex. PCBOM, PEO, vestiário, toldo)<div id="busca-modelo"></div></label>' +
        '<button class="btn sec" data-acao="add-vazia">Criar nova estrutura</button></div></div>') +
      '<div id="lista-estruturas"></div></div><aside class="resumo" id="resumo"></aside></div>';
    if (!leitura) {
      montarBusca(document.getElementById("busca-lote"), {
        placeholder: homologados.length ? "Buscar lote homologado…" : "Nenhum lote homologado até o momento",
        valorInicial: lote ? rotuloLote(lote) : "",
        vazio: homologados.length ? "Nenhum lote homologado corresponde à busca." : "Nenhum lote homologado até o momento.",
        itens: lotesOrdenados().filter(loteHomologado).map(function (l) {
          var at = ataDoLote(l.id);
          return { valor: l.id, titulo: "Lote " + nn(l.numero) + " — " + l.nome, detalhe: (l.fornecedor || "") + " · CNPJ " + (l.cnpj || "—") + " · desconto " + pct(l.desconto) + " · " + (at ? "ARP " + at.numero : "sem ata"),
            busca: "lote " + l.numero + " " + nn(l.numero) + " " + l.nome + " " + (l.fornecedor || "") + " " + (l.cnpj || "") + " " + (at ? at.numero : "") };
        }),
        aoEscolher: function (id) { rascunho.loteId = id; salvarRascunho(); renderPedido(); }
      });
      montarBusca(document.getElementById("busca-modelo"), {
        placeholder: "Buscar estrutura-modelo pelo nome…",
        itens: D.modelos.map(function (m) {
          return { valor: m.id, titulo: m.nome, detalhe: m.itens.length + " composições · orçamento original " + rs(m.total_orcamento) + (m.ausentes.length ? " · " + m.ausentes.length + " item(ns) pendente(s) de validação" : ""),
            busca: m.nome + " " + m.fonte };
        }),
        aoEscolher: function (id) { adicionarModelo(id); }
      });
    }
    renderEstruturas();
  }
  function campo(rotulo, nome, ph, classe, tipo, dis) {
    return '<label class="' + (classe || "") + '">' + rotulo + '<input type="' + (tipo || "text") + '" data-campo="' + nome + '" value="' + esc(rascunho[nome]) +
      '" placeholder="' + esc(ph || "") + '"' + (tipo === "number" ? ' min="1" step="1"' : "") + (dis || "") + "></label>";
  }
  function calcularRascunho() { return FoliaCalc.calcularPedido(rascunho, acharLote(rascunho.loteId) || rascunho.lote || null, IDX, R); }

  function renderEstruturas() {
    var res = calcularRascunho();
    var leitura = !podeEditar(rascunho);
    var alvo = document.getElementById("lista-estruturas");
    alvo.innerHTML = rascunho.estruturas.length ? res.estruturas.map(function (r, ei) { return htmlEstrutura(r, ei, leitura); }).join("")
      : '<div class="card vazio">Nenhuma estrutura adicionada ainda.</div>';
    renderResumo(res, leitura);
  }

  function htmlEstrutura(r, ei, leitura) {
    var est = r.estrutura; var linhas = ""; var secaoAtual = null; var dis = leitura ? " disabled" : "";
    r.linhas.forEach(function (l, ii) {
      if ((l.item.secao || "") !== secaoAtual) { secaoAtual = l.item.secao || ""; if (secaoAtual) linhas += '<tr class="secao"><td colspan="11">' + esc(secaoAtual) + "</td></tr>"; }
      var c = l.calc, comp = l.comp;
      linhas += '<tr class="linha-item"><td class="cod c-cod">' + esc(l.item.codigo) + "</td>" +
        '<td class="desc c-desc"' + (comp ? ' title="' + esc(comp.descricao) + '"' : "") + '><div class="clamp">' + (comp ? esc(comp.curta) : '<b style="color:var(--vermelho)">Código não encontrado no catálogo</b>') + "</div></td>" +
        '<td class="c-und">' + (comp ? esc(comp.unidade) : "") + "</td>" +
        '<td class="c-tipo">' + (comp ? '<span class="tag ' + comp.grupo_calculo + '">' + ({ I: "Física", II: "Tempo", PENDENTE: "Pendente" })[comp.grupo_calculo] + "</span>" : "") + "</td>" +
        '<td class="num c-qtd"><input class="qtd" inputmode="decimal" aria-label="Quantidade" data-qtd="' + ei + ":" + ii + '" value="' + numCurto(l.item.quantidade) + '"' + dis + '><span class="so-cel"> ' + (comp ? esc(comp.unidade) : "") + "</span></td>" +
        '<td class="num c-pu">' + (comp ? num(comp.valor_com_bdi) : "") + "</td>" +
        '<td class="num c-dsc">' + (c && c.calculado ? pct(c.desconto) : "—") + "</td>" +
        '<td class="num c-puc">' + (c && c.calculado ? num(c.puContratado) : "—") + "</td>" +
        '<td class="num c-uni">' + (c && c.grupo === "I" ? c.unidades : c && c.grupo === "II" ? "diária" : "—") + "</td>" +
        '<td class="num c-val"><b>' + (c && c.calculado ? (window.innerWidth <= 700 ? "R$ " : "") + num(c.valor) : "—") + "</b></td>" +
        '<td class="c-acao">' + (leitura ? "" : '<button class="btn perigo peq" title="Remover composição" aria-label="Remover composição" data-acao="rem-item" data-ei="' + ei + '" data-ii="' + ii + '">✕</button>') + "</td></tr>";
    });
    return '<div class="estrutura card" style="padding:0"><div class="estrutura-topo">' +
      '<label class="nome">Nome da estrutura<input data-est-nome="' + ei + '" value="' + esc(est.nome) + '"' + dis + "></label>" +
      '<label>Qtd. desta estrutura<input type="number" min="1" step="1" style="width:110px" data-est-unid="' + ei + '" value="' + (est.unidades || 1) + '"' + dis + "></label>" +
      '<div class="subtotal">' + rs(r.subtotal) + "<small>" + r.linhas.length + " composições" + (r.multiplicador > 1 ? " · ×" + r.multiplicador : "") + "</small></div>" +
      (function () { var lc = localDe(rascunho, est, ei); var pm = podeMarcarLocal(rascunho);
        return '<button class="btn sec peq' + (lc ? " local-ok" : "") + '" data-acao="local-est" data-ei="' + ei + '" title="' + esc(descreverLocal(lc)) + '">' + (lc ? "📍 Local marcado" : (pm ? "📍 Marcar no mapa" : "📍 Sem local")) + "</button>"; })() +
      '<button class="btn sec peq" data-acao="recolher" data-ei="' + ei + '">' + (est.recolhida ? "▸ Mostrar itens" : "▾ Recolher") + "</button>" +
      (leitura ? "" : '<button class="btn perigo peq" data-acao="rem-est" data-ei="' + ei + '">Remover</button>') + "</div>" +
      (est.recolhida ? "" : ((est.ausentes && est.ausentes.length ? '<div class="aviso" style="margin:10px 14px"><b>Itens do orçamento original fora da tabela consolidada (não incluídos, aguardando validação da CEIRF):</b> ' +
        est.ausentes.map(function (a) { return esc(a.codigo) + (a.descricao ? " (" + esc(curta(a.descricao).slice(0, 50)) + ")" : "") + (a.sugestao ? " → possível equivalente " + esc(a.sugestao) : ""); }).join("; ") +
        ". Se necessário, adicione o item equivalente pela busca.</div>" : "") +
        (est.repetidos && est.repetidos.length ? '<div class="aviso" style="margin:10px 14px">O orçamento original repete o(s) código(s) ' + est.repetidos.map(esc).join(", ") + ". As linhas foram mantidas como estão no documento; confira se a repetição é intencional.</div>" : "") +
        '<div class="rolagem"><table class="tabela tabela-itens"><thead><tr><th>Código</th><th>Descrição</th><th>Und</th><th>Tipo</th><th class="num">Quantidade</th><th class="num">PU ref. c/ BDI</th>' +
        '<th class="num">Desconto</th><th class="num">PU contratado</th><th class="num">Unidades</th><th class="num">Valor (R$)</th><th></th></tr></thead><tbody>' +
        (linhas || '<tr><td colspan="11" class="vazio">Sem composições.</td></tr>') + "</tbody></table></div>" +
        (leitura ? "" : '<div class="add-item"><button class="btn" data-acao="abrir-busca" data-ei="' + ei + '">＋ Adicionar composições</button>' +
          '<span class="dica-inline">Busque por palavra (ex.: "tomada", "toldo", "vigilante") ou pelo código.</span></div>'))) + "</div>";
  }

  function renderResumo(res, leitura) {
    var lote = acharLote(rascunho.loteId) || rascunho.lote || null;
    var avisos = [];
    if (!lote && !leitura) avisos.push("Selecione o lote para herdar o desconto.");
    if (lote && !leitura && lote.id && !ataDoLote(lote.id)) avisos.push("O lote escolhido ainda não está em nenhuma ata cadastrada.");
    if (lote && !leitura && lote.id && !loteHomologado(acharLote(lote.id))) avisos.push("O lote " + nn(lote.numero) + " não está homologado (" + (acharLote(lote.id) || lote).status + "). O pedido não poderá ser salvo com este lote.");
    if (!(Number(rascunho.dias) >= 1)) avisos.push("Informe os dias de realização do evento.");
    if (res.pendentes) avisos.push(res.pendentes + " composição(ões) CHP/CHI com classificação pendente: não somadas.");
    if (res.estruturas.some(function (e) { return e.linhas.some(function (l) { return l.calc && l.calc.grupo === "II"; }); }))
      avisos.push("Itens de tempo (diárias/turnos): confira se a quantidade corresponde às diárias do evento. Eles recebem o desconto do lote, mas não usam a fórmula 50 + dias + 35 (TR 7.1.1.1.2.11).");
    if (rascunho._regraAnterior && !leitura)
      avisos.push("Este pedido foi salvo pela regra anterior, sem desconto nos itens de tempo (total salvo: " + rs(rascunho._regraAnterior.total) + "). Os valores acima já estão pela regra do TR, com o desconto do lote em todos os itens, e passam a valer quando você salvar o pedido.");
    var nIt = rascunho.estruturas.reduce(function (s, e) { return s + e.itens.length; }, 0);
    var passos = [["Identificação", !!(rascunho.orgao && rascunho.unidade && rascunho.evento && Number(rascunho.dias) >= 1)], ["Lote", !!lote && loteHomologado(acharLote(lote.id))], ["Estruturas", nIt > 0]];
    var botoes = "";
    if (!leitura) {
      if (eu.perfil === "unidade") {
        botoes = '<button class="btn" data-acao="enviar">' + (rascunho.status === "enviado" ? "Salvar alterações (já enviado)" : "Enviar para aprovação") + "</button>" +
          (rascunho.status !== "enviado" ? '<button class="btn sec" data-acao="salvar">Salvar rascunho</button>' : "");
      } else botoes = '<button class="btn" data-acao="salvar">' + (rascunho.id ? "Salvar alterações" : "Salvar pedido") + "</button>";
    }
    botoes += '<button class="btn sec" data-acao="novo-pedido">' + (rascunho.id ? "Fechar / novo pedido" : "Limpar") + "</button>";
    if (rascunho.id) botoes += '<button class="btn sec" data-acao="xlsx-atual">Planilha de fiscalização</button>';

    var barra = document.getElementById("barra-total");
    if (!barra) { barra = document.createElement("div"); barra.id = "barra-total"; document.body.appendChild(barra);
      barra.addEventListener("click", function (e) { if (e.target.closest("[data-ir-resumo]")) document.getElementById("resumo").scrollIntoView({ behavior: "smooth" }); }); }
    barra.innerHTML = "<div><small>Total do pedido</small><b>" + rs(res.total) + '</b></div><button class="btn" data-ir-resumo>Resumo e envio ▾</button>';
    document.getElementById("resumo").innerHTML = '<div class="card"><h2>Resumo do pedido</h2><div class="passos">' +
      passos.map(function (p, i) { return '<span class="passo' + (p[1] ? " feito" : "") + '">' + (p[1] ? "✓" : i + 1) + " " + p[0] + "</span>"; }).join("") + "</div><dl>" +
      "<dt>Desconto do lote</dt><dd>" + (lote ? pct(lote.desconto) : "—") + "</dd>" +
      "<dt>Dias informados</dt><dd>" + (Number(rascunho.dias) || 0) + "</dd>" +
      "<dt>Dias para medição</dt><dd>" + res.diasMedicao + "</dd>" +
      "<dt>Unidades (50 + dias + 35)</dt><dd>" + res.unidadesGrupoI + "</dd>" +
      "<dt>Desconto no Grupo II</dt><dd>" + rotuloRegra(res) + "</dd>" +
      "<dt>Estruturas</dt><dd>" + rascunho.estruturas.length + "</dd>" +
      "<dt>Grupo I — física</dt><dd>" + rs(res.totalI) + "</dd><dt>Grupo II — tempo</dt><dd>" + rs(res.totalII) + "</dd>" +
      '<dt class="total">Total do pedido</dt><dd class="total">' + rs(res.total) + "</dd></dl>" +
      avisos.map(function (a) { return '<div class="aviso">' + esc(a) + "</div>"; }).join("") +
      '<div class="linha-acoes" style="margin-top:12px">' + botoes + "</div></div>";
  }

  var abaPedido = document.getElementById("aba-pedido");
  abaPedido.addEventListener("change", function (e) {
    var t = e.target; if (!podeEditar(rascunho)) return;
    if (t.dataset.campo) {
      rascunho[t.dataset.campo] = t.dataset.campo === "dias" ? Math.max(0, parseInt(t.value, 10) || 0) : (t.dataset.campo === "unidade" ? t.value.trim().toUpperCase() : t.value);
      salvarRascunho(); if (t.dataset.campo === "loteId") renderPedido(); else renderEstruturas(); return;
    }
    if (t.dataset.qtd) { var p = t.dataset.qtd.split(":"); rascunho.estruturas[p[0]].itens[p[1]].quantidade = lerNumero(t.value); salvarRascunho(); renderEstruturas(); return; }
    if (t.dataset.estNome !== undefined) { rascunho.estruturas[t.dataset.estNome].nome = t.value; salvarRascunho(); return; }
    if (t.dataset.estUnid !== undefined) { rascunho.estruturas[t.dataset.estUnid].unidades = Math.max(1, parseInt(t.value, 10) || 1); salvarRascunho(); renderEstruturas(); }
  });
  abaPedido.addEventListener("click", function (e) {
    var b = e.target.closest("[data-acao]"); if (!b) return;
    var a = b.dataset.acao;
    if (a === "recolher") { var e2 = rascunho.estruturas[b.dataset.ei]; e2.recolhida = !e2.recolhida; salvarRascunho(); renderEstruturas(); return; }
    if (a === "novo-pedido") {
      if (!rascunho.id && rascunho.estruturas.length && !confirm("Limpar o formulário? O que não foi salvo será perdido.")) return;
      rascunho = novoRascunho(); salvarRascunho(); renderPedido(); return;
    }
    if (a === "xlsx-atual") { gerarPlanilhaFiscalizacao(rascunho); return; }
    if (a === "local-est") { abrirMapaLocal(rascunho, Number(b.dataset.ei), function () { renderEstruturas(); }); return; }
    if (!podeEditar(rascunho)) return;
    if (a === "add-vazia") {
      rascunho.estruturas.push({ uid: uid(), nome: "Nova estrutura " + (rascunho.estruturas.length + 1), modeloId: null, unidades: 1, itens: [] });
      salvarRascunho(); renderEstruturas(); abrirBusca(rascunho.estruturas.length - 1);
    } else if (a === "rem-est") {
      if (confirm("Remover esta estrutura do pedido?")) { rascunho.estruturas.splice(Number(b.dataset.ei), 1); salvarRascunho(); renderEstruturas(); }
    } else if (a === "rem-item") {
      rascunho.estruturas[b.dataset.ei].itens.splice(Number(b.dataset.ii), 1); salvarRascunho(); renderEstruturas();
    } else if (a === "abrir-busca") abrirBusca(Number(b.dataset.ei));
    else if (a === "salvar") salvarPedido(false, b);
    else if (a === "enviar") salvarPedido(true, b);
  });

  function adicionarModelo(id) {
    if (!podeEditar(rascunho)) return;
    var m = D.modelos.filter(function (x) { return x.id === id; })[0]; if (!m) return;
    rascunho.estruturas.push({ uid: uid(), nome: m.nome, modeloId: m.id, unidades: 1, itens: clonar(m.itens), ausentes: clonar(m.ausentes), repetidos: clonar(m.repetidos || []) });
    salvarRascunho(); renderEstruturas(); toast("Estrutura " + m.nome + " adicionada.");
    var ult = document.querySelectorAll("#lista-estruturas .estrutura"); if (ult.length) ult[ult.length - 1].scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function salvarPedido(enviar, botao) {
    var lote = acharLote(rascunho.loteId);
    var erros = [];
    if (!rascunho.orgao) erros.push("órgão");
    if (!rascunho.unidade) erros.push("unidade");
    if (!rascunho.evento) erros.push("evento");
    if (!(Number(rascunho.dias) >= 1)) erros.push("dias de realização");
    if (!lote) erros.push("lote");
    if (lote && !loteHomologado(lote)) return toast("Só é possível incluir no pedido um lote homologado. O lote " + nn(lote.numero) + " está como " + lote.status + ".");
    if (!rascunho.estruturas.reduce(function (s, e) { return s + e.itens.length; }, 0)) erros.push("ao menos uma composição");
    if (erros.length) return toast("Falta preencher: " + erros.join(", ") + ".");
    if (!lote.fornecedor) return toast("O lote escolhido ainda não tem fornecedor cadastrado pelo gestor (CLIC/CPLAM).");
    if (enviar && rascunho.status !== "enviado" && !confirm("Enviar o pedido para aprovação? Você ainda poderá editá-lo até a aprovação.")) return;

    var res = calcularRascunho();
    var p = clonar(rascunho);
    delete p.recolhida;
    p.estruturas.forEach(function (e) { delete e.recolhida; });
    var novo = !p.id;
    if (novo) {
      p.autorUid = eu.uid; p.autorNome = eu.nome; p.fiscais = [];
      p.numero = p.orgao + "-" + new Date().getFullYear() + "-" + uid().slice(-6).toUpperCase();
    }
    if (eu.perfil === "unidade") { p.orgao = eu.orgao; p.unidade = eu.unidade; if (enviar && p.status !== "enviado") p.enviadoEm = new Date().toISOString(); p.status = enviar ? "enviado" : (p.status || "rascunho"); }
    else if (!p.status) p.status = "enviado";
    var ataL = ataDoLote(lote.id);
    p.lote = { id: lote.id, numero: lote.numero, nome: lote.nome, fornecedor: lote.fornecedor || "", cnpj: lote.cnpj || "", desconto: lote.desconto };
    p.ata = ataL ? { id: ataL.id, numero: ataL.numero } : null;
    delete p.ataId;
    var migrou = p._regraAnterior ? p._regraAnterior.total : null; delete p._regraAnterior;
    p.regraCalculo = FoliaCalc.REGRA_ATUAL;
    p.totais = { grupoI: res.totalI, grupoII: res.totalII, total: res.total };
    // pedido já existente: os locais são gravados um a um (marcarLocal) e não podem ser sobrescritos por uma cópia antiga
    var locaisAntes = p.locais; if (!novo) delete p.locais;
    ocupado(botao, true);
    N.salvarPedido(p).then(function (id) {
      p.id = id; if (locaisAntes) p.locais = locaisAntes;
      var i = pedidos.findIndex(function (x) { return x.id === id; });
      if (i >= 0) pedidos[i] = Object.assign(pedidos[i], p); else pedidos.push(p);
      rascunho = p; salvarRascunho();
      N.registrar(novo ? "pedido_criado" : (enviar ? "pedido_enviado" : "pedido_alterado"), p.numero, rs(res.total) + " · " + STATUS[p.status] +
        (migrou !== null ? " · recalculado pela regra do TR (antes " + rs(migrou) + ")" : ""));
      renderPedido();
      toast("Pedido " + p.numero + (enviar ? " enviado para aprovação" : " salvo") + ": " + rs(res.total));
    }, function (er) { toast("Não foi possível salvar: " + er.message); }).then(function () { ocupado(botao, false); });
  }

  // =====================================================================
  // JANELA DE BUSCA DE COMPOSIÇÕES
  // =====================================================================
  var busca = { ei: null, termo: "", grupo: "", tipo: "" };
  var modalEl = document.getElementById("modal");
  function abrirBusca(ei) {
    var est = rascunho.estruturas[ei];
    busca = { ei: ei, termo: "", grupo: "", tipo: "" };
    var secoes = [];
    est.itens.forEach(function (it) { if (it.secao && secoes.indexOf(it.secao) < 0) secoes.push(it.secao); });
    var opG = '<option value="">Todos os grupos</option>' + Object.keys(D.grupos).map(function (g) { return '<option value="' + g + '">' + esc(D.grupos[g]) + "</option>"; }).join("");
    modalEl.innerHTML = '<div class="modal-caixa" role="dialog" aria-modal="true">' +
      '<div class="modal-topo"><div><h2>Adicionar composições</h2><p class="dica" style="margin:0">Estrutura: <b>' + esc(est.nome) + "</b></p></div>" +
      '<button class="btn sec" data-acao="fechar-modal">Concluir</button></div>' +
      '<div class="filtros" style="padding:0 20px"><input id="m-busca" type="search" placeholder="Digite palavras ou código: ex. tomada 20a, toldo, SSP-DIV-003" autocomplete="off">' +
      '<select id="m-grupo">' + opG + '</select><select id="m-tipo"><option value="">Física e tempo</option><option value="I">Só física</option><option value="II">Só tempo</option></select>' +
      '<input id="m-secao" list="m-secoes" placeholder="Seção (opcional)" style="flex:0 1 220px"><datalist id="m-secoes">' +
      secoes.map(function (s) { return '<option value="' + esc(s) + '">'; }).join("") + "</datalist></div>" +
      '<p class="dica" id="m-cont" style="padding:0 20px;margin:4px 0 8px"></p><div id="m-res" class="m-res"></div></div>';
    modalEl.dataset.tipo = "busca";
    modalEl.classList.add("aberto"); document.body.style.overflow = "hidden";
    desenharBusca(); setTimeout(function () { document.getElementById("m-busca").focus(); }, 30);
  }
  function fecharModal() {
    var tipo = modalEl.dataset.tipo;
    modalEl.classList.remove("aberto"); modalEl.innerHTML = ""; document.body.style.overflow = "";
    if (tipo === "busca") renderEstruturas();
  }
  function desenharBusca() {
    var est = rascunho.estruturas[busca.ei]; var ja = {};
    est.itens.forEach(function (it) { ja[it.codigo] = (ja[it.codigo] || 0) + (Number(it.quantidade) || 0); });
    var partes = normalizarTexto(busca.termo.trim()).split(/\s+/).filter(Boolean);
    var lista = D.itens.filter(function (i) {
      return (!busca.grupo || i.grupo === busca.grupo) && (!busca.tipo || i.grupo_calculo === busca.tipo) && partes.every(function (p) { return i.busca.indexOf(p) >= 0; });
    });
    var max = 60;
    document.getElementById("m-cont").textContent = lista.length + " composições encontradas" + (lista.length > max ? " — mostrando as " + max + " primeiras; refine a busca." : "");
    document.getElementById("m-res").innerHTML = lista.slice(0, max).map(function (i) {
      return '<div class="m-item' + (ja[i.codigo] ? " ja" : "") + '"><div class="m-info"><div class="m-linha1"><span class="cod">' + esc(i.codigo) + '</span><span class="tag ' + i.grupo_calculo + '">' +
        ({ I: "Física", II: "Tempo", PENDENTE: "Pendente" })[i.grupo_calculo] + '</span><span class="m-grupo">' + esc(D.grupos[i.grupo] || "") + "</span>" +
        (ja[i.codigo] ? '<span class="tag I">já na estrutura: ' + numCurto(ja[i.codigo]) + "</span>" : "") + "</div>" +
        '<div class="m-desc" title="' + esc(i.descricao) + '">' + esc(i.curta) + '</div></div><div class="m-preco"><b>' + rs(i.valor_com_bdi) + "</b><small>por " + esc(i.unidade) + "</small></div>" +
        '<input class="qtd" inputmode="decimal" placeholder="Qtd (' + esc(i.unidade) + ')" data-mq="' + esc(i.codigo) + '">' +
        '<button class="btn peq" data-acao="m-add" data-cod="' + esc(i.codigo) + '">Adicionar</button></div>';
    }).join("") || '<div class="vazio">Nenhuma composição encontrada. Tente outra palavra.</div>';
  }
  function adicionarDaBusca(cod) {
    var campoQ = modalEl.querySelector('[data-mq="' + cod + '"]'); var qtd = lerNumero(campoQ.value);
    if (!(qtd > 0)) { campoQ.focus(); return toast("Informe a quantidade antes de adicionar."); }
    var sec = (document.getElementById("m-secao").value || "").trim().toUpperCase() || "COMPOSIÇÕES ADICIONADAS";
    rascunho.estruturas[busca.ei].itens.push({ secao: sec, codigo: cod, quantidade: qtd });
    salvarRascunho(); renderEstruturas(); desenharBusca();
    toast(cod + " adicionada (" + numCurto(qtd) + " " + IDX[cod].unidade + ").");
    var b = document.getElementById("m-busca"); b.focus(); b.select();
  }
  modalEl.addEventListener("input", function (e) {
    if (e.target.id === "m-busca") { busca.termo = e.target.value; desenharBusca(); }
    if (e.target.id === "o-busca") { var t = normalizarTexto(e.target.value.trim()); modalEl.querySelectorAll("#o-lista label").forEach(function (l) { l.style.display = !t || l.dataset.busca.indexOf(t) >= 0 ? "" : "none"; }); }
  });
  modalEl.addEventListener("change", function (e) {
    if (e.target.id === "m-grupo") { busca.grupo = e.target.value; desenharBusca(); }
    if (e.target.id === "m-tipo") { busca.tipo = e.target.value; desenharBusca(); }
  });
  modalEl.addEventListener("click", function (e) {
    if (e.target === modalEl) return fecharModal();
    var b = e.target.closest("[data-acao]"); if (!b) return;
    if (b.dataset.acao === "fechar-modal") fecharModal();
    else if (b.dataset.acao === "m-add") adicionarDaBusca(b.dataset.cod);
    else if (b.dataset.acao === "gerir-salvar") salvarGestao(b);
    else if (b.dataset.acao === "gerir-recalcular") recalcularRegra(b);
    else if (b.dataset.acao === "os-salvar") salvarOsFiscais(b);
    else if (b.dataset.acao === "ver-local") { var pv = pedidoVisto; abrirMapaLocal(pv, Number(b.dataset.idx), function () { abrirVisualizacao(pv); }); }
  });
  modalEl.addEventListener("keydown", function (e) {
    if (e.key === "Escape") fecharModal();
    if (e.key === "Enter" && e.target.dataset.mq) { e.preventDefault(); adicionarDaBusca(e.target.dataset.mq); }
    if (e.key === "Enter" && e.target.id === "m-busca") { e.preventDefault(); var q = modalEl.querySelector("[data-mq]"); if (q) q.focus(); }
  });


  // =====================================================================
  // MAPA (Leaflet + OpenStreetMap)
  // =====================================================================
  var CENTRO_BA = [-12.6, -41.7];
  function camadaBase(mapa) {
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; colaboradores do OpenStreetMap" }).addTo(mapa);
  }
  // ---------- local de cada estrutura ----------
  // Os locais ficam no campo "locais" do pedido: { chave da estrutura: { lat, lng, origem, precisao, porUid, porNome, perfil, em } }
  function chaveEst(est, idx) { return est.uid || ("idx" + idx); }
  function localDe(p, est, idx) {
    var l = p.locais && p.locais[chaveEst(est, idx)];
    if (l) return l;
    if (est.geo) return { lat: est.geo.lat, lng: est.geo.lng, origem: "mapa" }; // marcações antigas
    return null;
  }
  function podeMarcarLocal(p) {
    if (!eu) return false;
    if (eu.perfil === "gestor") return p.status !== "encerrado" && p.status !== "cancelado";
    if (eu.perfil === "unidade") return (!p.id || p.autorUid === eu.uid) && (!p.status || p.status === "rascunho" || p.status === "enviado");
    if (eu.perfil === "fiscal") return !!p.id && (p.fiscais || []).indexOf(eu.uid) >= 0 && ["enviado", "aprovado", "em_fiscalizacao"].indexOf(p.status) >= 0;
    return false;
  }
  var ORIGEM = { mapa: "toque no mapa", gps: "GPS do aparelho", manual: "coordenadas digitadas" };
  function descreverLocal(l) {
    if (!l) return "Sem local marcado";
    return "Lat " + Number(l.lat).toFixed(6) + " · Long " + Number(l.lng).toFixed(6) + (l.origem ? " · " + ORIGEM[l.origem] : "") +
      (l.precisao ? " (±" + Math.round(l.precisao) + " m)" : "") + (l.porNome ? " · por " + l.porNome + (l.perfil ? " (" + (PERFIS[l.perfil] || l.perfil) + ")" : "") : "") + (l.em ? " em " + dataHora(l.em) : "");
  }
  // Aceita "-12.9849, -38.5245", "-12,9849; -38,5245" ou "-12.9849 -38.5245"
  function lerCoordenadas(txt) {
    var t = String(txt || "").trim(); if (!t) return null;
    var partes = /[;\t]/.test(t) || (t.match(/,/g) || []).length !== 1 ? t.split(/\s*[;\t]\s*|\s+/) : t.split(/\s*,\s*/);
    partes = partes.filter(Boolean);
    if (partes.length !== 2) return null;
    var lat = Number(partes[0].replace(",", ".")), lng = Number(partes[1].replace(",", "."));
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat: lat, lng: lng };
  }
  function foraDaBahia(lat, lng) { return lat > -8.3 || lat < -18.5 || lng < -46.8 || lng > -37.2; }

  // p: pedido (rascunho ou salvo); idx: índice da estrutura; aoFechar: função chamada ao sair
  function abrirMapaLocal(p, idx, aoFechar) {
    if (typeof L === "undefined") return toast("O módulo de mapa não carregou. Verifique a conexão.");
    var est = p.estruturas[idx]; var chave = chaveEst(est, idx);
    var pode = podeMarcarLocal(p);
    var atual = localDe(p, est, idx);
    var novo = atual ? Object.assign({}, atual) : null; var alterado = false;
    modalEl.dataset.tipo = "mapa";
    modalEl.innerHTML = '<div class="modal-caixa"><div class="modal-topo"><div><h2>Local da estrutura</h2><p class="dica" style="margin:0"><b>' + esc(est.nome) + "</b> · pedido " + esc(p.numero || "(novo)") +
      (pode ? " · toque no mapa, use o GPS ou digite as coordenadas" : " · somente visualização") + "</p></div>" +
      '<div class="linha-acoes">' + (pode ? '<button class="btn" id="mapa-salvar">Salvar local</button>' : "") + '<button class="btn sec" id="mapa-fechar">' + (pode ? "Cancelar" : "Fechar") + "</button></div></div>" +
      (pode ? '<div class="linha-acoes mapa-ferr"><button class="btn sec peq" id="mapa-gps">📡 Usar minha localização</button>' +
        '<input id="mapa-coord-in" placeholder="Digite ou cole: -12.984900, -38.524500" inputmode="decimal" autocomplete="off"><button class="btn sec peq" id="mapa-ir">Aplicar coordenadas</button>' +
        '<button class="btn perigo peq" id="mapa-limpar">Remover local</button></div>' : "") +
      '<p class="dica mapa-info" id="mapa-coord">' + esc(descreverLocal(atual)) + "</p>" +
      '<div id="mapa-est" class="mapa"></div></div>';
    modalEl.classList.add("aberto"); document.body.style.overflow = "hidden";
    var ponto = atual ? [atual.lat, atual.lng] : null;
    var mapa = L.map("mapa-est").setView(ponto || CENTRO_BA, ponto ? 16 : 6); camadaBase(mapa);
    var marca = null;
    function desenharMarca(lat, lng) {
      if (marca) marca.setLatLng([lat, lng]);
      else marca = L.circleMarker([lat, lng], { radius: 9, color: "#fff", weight: 2, fillColor: "#145da0", fillOpacity: 1 }).addTo(mapa);
    }
    if (ponto) desenharMarca(ponto[0], ponto[1]);
    function definir(lat, lng, origem, precisao) {
      novo = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, origem: origem, porUid: eu.uid, porNome: eu.nome, perfil: eu.perfil, em: new Date().toISOString() };
      if (precisao) novo.precisao = Math.round(precisao);
      alterado = true; desenharMarca(novo.lat, novo.lng);
      document.getElementById("mapa-coord").textContent = descreverLocal(novo) + " · ainda não salvo";
      if (foraDaBahia(novo.lat, novo.lng)) toast("Atenção: o ponto está fora da Bahia. Confira as coordenadas.");
    }
    function fechar() { modalEl.classList.remove("aberto"); modalEl.innerHTML = ""; document.body.style.overflow = ""; mapa.remove(); if (aoFechar) aoFechar(); }
    document.getElementById("mapa-fechar").onclick = function () { if (alterado && !confirm("Descartar a marcação feita?")) return; fechar(); };
    if (pode) {
      mapa.on("click", function (e) { definir(e.latlng.lat, e.latlng.lng, "mapa"); });
      document.getElementById("mapa-gps").onclick = function () {
        if (!navigator.geolocation) return toast("Este aparelho não informa a localização.");
        toast("Obtendo a localização…");
        navigator.geolocation.getCurrentPosition(function (pos) {
          definir(pos.coords.latitude, pos.coords.longitude, "gps", pos.coords.accuracy); mapa.setView([pos.coords.latitude, pos.coords.longitude], 18);
          if (pos.coords.accuracy > 50) toast("Precisão baixa (±" + Math.round(pos.coords.accuracy) + " m). Se puder, ajuste tocando no mapa.");
        }, function (e) {
          toast(e && e.code === 1 ? "Permissão de localização negada. Libere nas configurações do navegador." : "Não foi possível obter a localização. Tente ao ar livre ou digite as coordenadas.");
        }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
      };
      var aplicar = function () {
        var c = lerCoordenadas(document.getElementById("mapa-coord-in").value);
        if (!c) return toast("Coordenadas inválidas. Use o formato: -12.984900, -38.524500");
        definir(c.lat, c.lng, "manual"); mapa.setView([c.lat, c.lng], 17);
      };
      document.getElementById("mapa-ir").onclick = aplicar;
      document.getElementById("mapa-coord-in").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); aplicar(); } });
      document.getElementById("mapa-limpar").onclick = function () {
        novo = null; alterado = true; if (marca) { mapa.removeLayer(marca); marca = null; }
        document.getElementById("mapa-coord").textContent = "Local será removido ao salvar";
      };
      document.getElementById("mapa-salvar").onclick = function () {
        var b = this;
        if (!alterado) return fechar();
        var nomeAlvo = (p.numero || "pedido novo") + " · " + est.nome;
        if (!p.id) { // pedido ainda não salvo: fica no rascunho e vai junto no primeiro salvamento
          p.locais = p.locais || {}; if (novo) p.locais[chave] = novo; else delete p.locais[chave];
          delete est.geo; salvarRascunho(); toast("Local registrado. Ele será gravado quando o pedido for salvo."); return fechar();
        }
        ocupado(b, true);
        N.marcarLocal(p.id, chave, novo).then(function () {
          p.locais = p.locais || {}; if (novo) p.locais[chave] = novo; else delete p.locais[chave];
          [rascunho].concat(pedidos).forEach(function (x) { if (x && x.id === p.id && x !== p) { x.locais = x.locais || {}; if (novo) x.locais[chave] = novo; else delete x.locais[chave]; } });
          if (rascunho && rascunho.id === p.id) salvarRascunho();
          N.registrar(novo ? "local_marcado" : "local_removido", p.numero, est.nome + (novo ? " · " + novo.lat + ", " + novo.lng + " · " + ORIGEM[novo.origem] : ""));
          toast("Local de " + est.nome + " salvo."); fechar();
        }, function (er) { toast("Não foi possível salvar o local: " + er.message); ocupado(b, false); });
      };
    }
    setTimeout(function () { mapa.invalidateSize(); }, 60);
  }

  // =====================================================================
  // DASHBOARD (todos os perfis; cada um vê os pedidos que pode ler)
  // =====================================================================
  var filtroDash = { orgao: "", lote: "", situacao: "andamento", municipio: "", de: "", ate: "" };
  var mapaDash = null;
  var DIAS_ALERTA = 5;
  function diasDesde(ts) { if (!ts) return null; var d = ts.toDate ? ts.toDate() : (ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts)); return isNaN(d) ? null : Math.floor((Date.now() - d.getTime()) / 864e5); }
  function pedidosDash() {
    return pedidos.filter(function (p) {
      var sit = filtroDash.situacao;
      var okSit = !sit || (sit === "andamento" ? CONTA_NO_SAQUE.indexOf(p.status) >= 0 : p.status === sit);
      var ini = p.inicio || "";
      return okSit && (!filtroDash.orgao || p.orgao === filtroDash.orgao) && (!filtroDash.lote || (p.lote && p.lote.id === filtroDash.lote)) &&
        (!filtroDash.municipio || normalizarTexto(p.municipio || "") === filtroDash.municipio) && (!filtroDash.de || (ini && ini >= filtroDash.de)) && (!filtroDash.ate || (ini && ini <= filtroDash.ate));
    });
  }
  // Barras horizontais de uma série: rótulo à esquerda, valor escrito à direita (identidade nunca só pela cor)
  function barras(titulo, dados, fmtValor, nota) {
    var max = dados.reduce(function (m, d) { return Math.max(m, d.valor); }, 0) || 1;
    return '<div class="card dash-card"><h3>' + esc(titulo) + "</h3>" + (nota ? '<p class="dica">' + esc(nota) + "</p>" : "") +
      (dados.length ? '<div class="barras" role="table">' + dados.map(function (d) {
        var w = Math.max(1.5, d.valor / max * 100);
        return '<div class="barra-linha" role="row" title="' + esc(d.rotulo + ": " + fmtValor(d.valor) + (d.extra ? " · " + d.extra : "")) + '"><span class="barra-rot" role="cell">' + esc(d.rotulo) + "</span>" +
          '<span class="barra-trilho"><span class="barra' + (d.alerta ? " alerta" : "") + '" style="width:' + w.toFixed(1) + '%"></span></span><span class="barra-val" role="cell">' + (d.alerta ? "⚠ " : "") + esc(fmtValor(d.valor)) + "</span></div>";
      }).join("") + "</div>" : '<div class="vazio">Sem dados para os filtros escolhidos.</div>') + "</div>";
  }
  function somar(lista, chave, valorFn) {
    var m = {}; lista.forEach(function (x) { var k = chave(x); if (k === null || k === undefined || k === "") return; m[k] = (m[k] || 0) + valorFn(x); });
    return Object.keys(m).map(function (k) { return { rotulo: k, valor: m[k] }; }).sort(function (x, y) { return y.valor - x.valor; });
  }
  function linhasEstruturas(lista) {
    var out = [];
    lista.forEach(function (p) {
      var r = calcularSalvo(p);
      r.estruturas.forEach(function (e, idx) { out.push({ p: p, est: e.estrutura, qtd: e.multiplicador, valor: e.subtotal, local: localDe(p, e.estrutura, idx) }); });
    });
    return out;
  }
  // Cópia de segurança (Gestor e Governança): lê de novo tudo do banco e baixa em JSON. Não grava nada no banco,
  // exceto o registro da exportação no histórico.
  function exportarCopiaSeguranca(botao) {
    ocupado(botao, true);
    Promise.all([N.listarPedidos(), N.listarLotes(), N.listarAtas(), N.listarUsuarios()]).then(function (r) {
      var copia = { sistema: "F.O.L.I.A.", geradoEm: new Date().toISOString(), geradoPor: { uid: eu.uid, nome: eu.nome, perfil: eu.perfil },
        aviso: "Cópia de segurança somente para consulta e recuperação. Contém dados pessoais (nomes e e-mails): guarde em local restrito.",
        contagem: { pedidos: r[0].length, lotes: r[1].length, atas: r[2].length, usuarios: r[3].length },
        pedidos: r[0], lotes: r[1], atas: r[2], usuarios: r[3] };
      var blob = new Blob([JSON.stringify(copia, null, 2)], { type: "application/json" });
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob);
      a.download = "FOLIA_copia_seguranca_" + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "") + ".json";
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      N.registrar("copia_seguranca", "Banco", r[0].length + " pedidos · " + r[1].length + " lotes · " + r[2].length + " atas · " + r[3].length + " usuários");
      toast("Cópia de segurança baixada: " + r[0].length + " pedido(s).");
    }, function (er) { toast("Não foi possível gerar a cópia: " + er.message); }).then(function () { ocupado(botao, false); });
  }
  function renderDashboard() {
    var el = document.getElementById("aba-dashboard");
    var lista = pedidosDash();
    var calc = lista.map(function (p) { return { p: p, r: calcularSalvo(p) }; });
    var ests = linhasEstruturas(lista);
    var total = calc.reduce(function (s, x) { return FoliaCalc.arred(s + x.r.total); }, 0);
    var aprovado = calc.filter(function (x) { return ["aprovado", "em_fiscalizacao", "encerrado"].indexOf(x.p.status) >= 0; }).reduce(function (s, x) { return FoliaCalc.arred(s + x.r.total); }, 0);
    var nEst = ests.reduce(function (s, e) { return s + e.qtd; }, 0);
    var municipios = {}; lista.forEach(function (p) { if (p.municipio) municipios[normalizarTexto(p.municipio)] = p.municipio; });
    var semLocal = ests.filter(function (e) { return !e.local; }).length;

    // consumo por lote (todos os pedidos em andamento visíveis, sem filtro de data)
    var consumo = {};
    pedidos.filter(function (p) { return p.lote && CONTA_NO_SAQUE.indexOf(p.status) >= 0; }).forEach(function (p) { consumo[p.lote.id] = FoliaCalc.arred((consumo[p.lote.id] || 0) + calcularSalvo(p).total); });
    var dadosLote = Object.keys(consumo).map(function (id) {
      var l = acharLote(id); var vf = valorFinalLote(l) || 0; var pc = vf ? consumo[id] / vf * 100 : 0;
      return { rotulo: l ? "Lote " + nn(l.numero) + " — " + l.nome : id, valor: pc, alerta: pc >= 80, extra: rs(consumo[id]) + " de " + rs(vf) };
    }).sort(function (x, y) { return y.valor - x.valor; });

    // alertas de governança
    var alertas = [];
    var parados = lista.filter(function (p) { var d = diasDesde(p.enviadoEm || p.atualizadoEm); return p.status === "enviado" && d !== null && d > DIAS_ALERTA; });
    if (parados.length) alertas.push(["serious", parados.length + " pedido(s) enviado(s) há mais de " + DIAS_ALERTA + " dias sem aprovação", parados.map(function (p) { return p.numero; })]);
    var semFiscal = lista.filter(function (p) { return ["aprovado", "em_fiscalizacao"].indexOf(p.status) >= 0 && !(p.fiscais || []).length; });
    if (semFiscal.length) alertas.push(["serious", semFiscal.length + " pedido(s) aprovado(s) sem fiscal designado", semFiscal.map(function (p) { return p.numero; })]);
    var lotes80 = dadosLote.filter(function (d) { return d.alerta; });
    if (lotes80.length) alertas.push(["critical", lotes80.length + " lote(s) com 80% ou mais do valor registrado comprometido", lotes80.map(function (d) { return d.rotulo.split(" — ")[0]; })]);
    var homSemAta = lotes.filter(function (l) { return loteHomologado(l) && !ataDoLote(l.id); });
    if (homSemAta.length && (eu.perfil === "gestor" || eu.perfil === "governanca")) alertas.push(["warning", homSemAta.length + " lote(s) homologado(s) ainda sem ata cadastrada", homSemAta.map(function (l) { return "Lote " + nn(l.numero); })]);
    if (semLocal) alertas.push(["warning", semLocal + " estrutura(s) sem local marcado no mapa", []]);
    var regraAnt = pedidos.filter(function (p) { return p.status !== "cancelado" && regraAnterior(p); }); // todos, independentemente dos filtros
    if (regraAnt.length && (eu.perfil === "gestor" || eu.perfil === "governanca"))
      alertas.push(["warning", regraAnt.length + " pedido(s) calculado(s) pela regra anterior, sem desconto nos itens de tempo (Grupo II). O autor recalcula ao salvar; o gestor, em \"Gerir\".", regraAnt.map(function (p) { return p.numero; })]);
    var ROT = { critical: "Crítico", serious: "Atenção", warning: "Aviso" };

    var opO = '<option value="">Todos os órgãos</option>' + D.orgaos.map(function (o) { return '<option value="' + o.sigla + '"' + (filtroDash.orgao === o.sigla ? " selected" : "") + ">" + o.sigla + "</option>"; }).join("");
    var opL = '<option value="">Todos os lotes</option>' + lotesOrdenados().map(function (l) { return '<option value="' + l.id + '"' + (filtroDash.lote === l.id ? " selected" : "") + ">Lote " + nn(l.numero) + " — " + esc(l.nome) + "</option>"; }).join("");
    var opS = '<option value="andamento"' + (filtroDash.situacao === "andamento" ? " selected" : "") + ">Em andamento (enviados a encerrados)</option><option value=\"\"" + (filtroDash.situacao === "" ? " selected" : "") + ">Todas as situações</option>" +
      Object.keys(STATUS).map(function (s) { return '<option value="' + s + '"' + (filtroDash.situacao === s ? " selected" : "") + ">" + STATUS[s] + "</option>"; }).join("");
    var todosMun = {}; pedidos.forEach(function (p) { if (p.municipio) todosMun[normalizarTexto(p.municipio)] = p.municipio; });
    var opM = '<option value="">Todos os municípios</option>' + Object.keys(todosMun).sort().map(function (k) { return '<option value="' + esc(k) + '"' + (filtroDash.municipio === k ? " selected" : "") + ">" + esc(todosMun[k]) + "</option>"; }).join("");

    el.innerHTML =
      '<div class="card"><h2>Dashboard</h2><p class="dica">' + (({ unidade: "Dados dos pedidos da sua unidade.", fiscal: "Dados dos pedidos para os quais você foi designado." })[eu.perfil] || "Dados de todos os pedidos.") +
      " O período considera a data de início do evento.</p>" +
      '<div class="filtros dash-filtros"><select id="d-orgao">' + opO + '</select><select id="d-lote">' + opL + '</select><select id="d-sit">' + opS + '</select><select id="d-mun">' + opM + "</select>" +
      '<label class="inline">De <input type="date" id="d-de" value="' + esc(filtroDash.de) + '"></label><label class="inline">Até <input type="date" id="d-ate" value="' + esc(filtroDash.ate) + '"></label>' +
      '<button class="btn sec" data-acao="d-limpar">Limpar filtros</button></div>' +
      (eu.perfil === "gestor" || eu.perfil === "governanca" ? '<div class="linha-acoes" style="margin-top:10px"><button class="btn sec" data-acao="d-backup" title="Baixa um arquivo com todos os pedidos, lotes, atas e usuários, como estão agora no banco">💾 Exportar cópia de segurança</button>' +
        '<span class="dica-inline">Só leitura: baixa um arquivo .json, sem alterar nada no banco.</span></div>' : "") + "</div>" +
      '<div class="kpis">' +
      kpi("Pedidos", lista.length) + kpi("Estruturas", nEst) + kpi("Valor dos pedidos", rs(total)) + kpi("Aprovado", rs(aprovado)) + kpi("Municípios", Object.keys(municipios).length) +
      kpi("Lotes ≥ 80% comprometidos", lotes80.length, lotes80.length ? "critical" : "") + "</div>" +
      (alertas.length ? '<div class="card"><h3>Alertas de governança</h3><ul class="alertas">' + alertas.map(function (al) {
        return '<li class="al-' + al[0] + '"><span class="al-tag">' + ROT[al[0]] + "</span> " + esc(al[1]) + (al[2].length ? '<small>' + esc(al[2].slice(0, 12).join(", ")) + (al[2].length > 12 ? "…" : "") + "</small>" : "") + "</li>";
      }).join("") + "</ul></div>" : '<div class="card"><h3>Alertas de governança</h3><p class="dica" style="margin:0">✓ Nenhum alerta para os filtros escolhidos.</p></div>') +
      '<div class="card"><h3>Mapa das estruturas</h3><p class="dica">' + (ests.length - semLocal) + " de " + ests.length + " estrutura(s) com local marcado. Toque num ponto para ver os detalhes.</p>" +
      '<div id="mapa-dash" class="mapa mapa-dash"></div></div>' +
      '<div class="dash-grade">' +
      barras("Valor dos pedidos por órgão", somar(calc, function (x) { return x.p.orgao; }, function (x) { return x.r.total; }), rs) +
      barras("Estruturas mais demandadas (quantidade)", somar(ests, function (e) { return e.est.nome; }, function (e) { return e.qtd; }).slice(0, 10), function (v) { return String(v); }) +
      barras("Valor dos pedidos por município (10 maiores)", somar(calc, function (x) { return x.p.municipio || "(não informado)"; }, function (x) { return x.r.total; }).slice(0, 10), rs) +
      barras("Comprometimento do valor registrado por lote", dadosLote, function (v) { return fmt.format(v) + "%"; }, "Pedidos em andamento ÷ valor registrado do lote. ⚠ = 80% ou mais.") +
      "</div>" +
      '<div class="card"><h3>Mapeamento das estruturas</h3><div class="linha-acoes" style="margin-bottom:10px"><button class="btn sec" data-acao="d-xlsx">Baixar mapeamento (.xlsx)</button></div>' +
      (ests.length ? '<div class="rolagem"><table class="tabela"><thead><tr><th>Estrutura</th><th class="num">Qtd</th><th>Pedido</th><th>Situação</th><th>Órgão / unidade</th><th>Evento</th><th>Município</th><th>Período</th><th>Lote</th><th class="num">Valor</th><th>Local</th></tr></thead><tbody>' +
        ests.map(function (e) {
          return "<tr><td>" + esc(e.est.nome) + '</td><td class="num">' + e.qtd + '</td><td class="cod">' + esc(e.p.numero) + "</td><td>" + selStatus(e.p.status) + "</td><td>" + esc(e.p.orgao + " / " + e.p.unidade) + "</td><td>" + esc(e.p.evento) +
            "</td><td>" + esc(e.p.municipio || "") + "</td><td>" + dataBR(e.p.inicio) + (e.p.fim ? " a " + dataBR(e.p.fim) : "") + "</td><td>" + (e.p.lote ? nn(e.p.lote.numero) : "") + '</td><td class="num">' + num(e.valor) + '</td><td title="' + esc(descreverLocal(e.local)) + '">' +
            (e.local ? "📍 " + esc(e.local.perfil ? (e.local.perfil === "fiscal" ? "fiscal" : e.local.perfil === "gestor" ? "gestor" : "unidade") : "") : "—") + "</td></tr>";
        }).join("") + "</tbody></table></div>" : '<div class="vazio">Nenhuma estrutura para os filtros escolhidos.</div>') + "</div>";

    // mapa
    if (mapaDash) { mapaDash.remove(); mapaDash = null; }
    if (typeof L !== "undefined") {
      mapaDash = L.map("mapa-dash").setView(CENTRO_BA, 6); camadaBase(mapaDash);
      var pts = [];
      ests.filter(function (e) { return e.local; }).forEach(function (e) {
        var ll = [e.local.lat, e.local.lng]; pts.push(ll);
        L.circleMarker(ll, { radius: 8, color: "#fff", weight: 2, fillColor: "#145da0", fillOpacity: 1 }).addTo(mapaDash)
          .bindPopup("<b>" + esc(e.est.nome) + (e.qtd > 1 ? " ×" + e.qtd : "") + "</b><br>" + esc(e.p.numero) + " · " + esc(STATUS[e.p.status]) + "<br>" + esc(e.p.orgao + " / " + e.p.unidade) + "<br>" + esc(e.p.evento) +
            (e.p.inicio ? "<br>" + dataBR(e.p.inicio) + (e.p.fim ? " a " + dataBR(e.p.fim) : "") : "") + "<br>" + rs(e.valor) +
            '<br><small style="color:#5b6675">Local: ' + esc(ORIGEM[e.local.origem] || "") + (e.local.porNome ? " · " + esc(e.local.porNome) + " (" + esc(PERFIS[e.local.perfil] || "") + ")" : "") + (e.local.em ? " · " + dataHora(e.local.em) : "") + "</small>");
      });
      if (pts.length) mapaDash.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
      setTimeout(function () { if (mapaDash) mapaDash.invalidateSize(); }, 60);
    } else document.getElementById("mapa-dash").innerHTML = '<div class="vazio">O módulo de mapa não carregou.</div>';
  }
  function kpi(rot, val, st) { return '<div class="kpi' + (st ? " kpi-" + st : "") + '"><small>' + esc(rot) + "</small><b>" + esc(String(val)) + "</b></div>"; }
  var abaDash = document.getElementById("aba-dashboard");
  abaDash.addEventListener("change", function (e) {
    var m = { "d-orgao": "orgao", "d-lote": "lote", "d-sit": "situacao", "d-mun": "municipio", "d-de": "de", "d-ate": "ate" }[e.target.id];
    if (m) { filtroDash[m] = e.target.value; renderDashboard(); }
  });
  abaDash.addEventListener("click", function (e) {
    var b = e.target.closest("[data-acao]"); if (!b) return;
    if (b.dataset.acao === "d-backup") { exportarCopiaSeguranca(b); return; }
    if (b.dataset.acao === "d-limpar") { filtroDash = { orgao: "", lote: "", situacao: "andamento", municipio: "", de: "", ate: "" }; renderDashboard(); }
    if (b.dataset.acao === "d-xlsx") {
      var ests = linhasEstruturas(pedidosDash());
      var L1 = [["MAPEAMENTO DAS ESTRUTURAS — gerado em " + dataBR(hoje())], [], ["Estrutura", "Qtd", "Pedido", "Situação", "OS", "Órgão", "Unidade", "Evento", "Município", "Local/endereço", "Início", "Fim", "Lote", "Ata", "Fornecedor", "Valor (R$)", "Latitude", "Longitude", "Como foi marcado", "Precisão (m)", "Marcado por", "Perfil", "Quando"]];
      ests.forEach(function (e) { var p = e.p;
        L1.push([e.est.nome, e.qtd, p.numero, STATUS[p.status], p.os && p.os.numero || "", p.orgao, p.unidade, p.evento, p.municipio || "", p.local || "", dataBR(p.inicio), dataBR(p.fim), p.lote ? p.lote.numero : "",
          p.ata && p.ata.numero || "", p.lote ? p.lote.fornecedor : "", { v: e.valor, z: M }, e.local ? e.local.lat : "", e.local ? e.local.lng : "",
          e.local ? ORIGEM[e.local.origem] || "" : "", e.local && e.local.precisao ? e.local.precisao : "", e.local ? e.local.porNome || "" : "", e.local ? PERFIS[e.local.perfil] || "" : "", e.local ? dataHora(e.local.em) : ""]); });
      var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, montarAba(L1, [30, 6, 18, 18, 10, 8, 14, 26, 16, 26, 11, 11, 6, 12, 30, 14, 11, 11, 20, 10, 22, 22, 16]), "Mapeamento");
      XLSX.writeFile(wb, "FOLIA_mapeamento_estruturas_" + hoje() + ".xlsx"); toast("Mapeamento gerado.");
    }
  });

  // =====================================================================
  // ABA: PEDIDOS
  // =====================================================================
  var filtroPedidos = { status: "", texto: "" };
  function calcularSalvo(p) { return FoliaCalc.calcularPedido(p, fonteDesconto(p), IDX, R); }

  function renderPedidos() {
    var el = document.getElementById("aba-pedidos");
    var termo = normalizarTexto(filtroPedidos.texto.trim());
    var lista = pedidos.filter(function (p) {
      return (!filtroPedidos.status || p.status === filtroPedidos.status) &&
        (!termo || normalizarTexto([p.numero, p.orgao, p.unidade, p.evento, p.municipio, rotuloLoteAta(p), p.lote && p.lote.fornecedor].join(" ")).indexOf(termo) >= 0);
    }).sort(function (a, b) { return String(b.numero).localeCompare(String(a.numero)); });
    var linhas = lista.map(function (p) {
      var r = calcularSalvo(p);
      var acoes = '<button class="btn sec peq" data-acao="abrir" data-id="' + esc(p.id) + '">' + (podeEditar(p) ? "Abrir / editar" : (eu.perfil === "fiscal" && podeMarcarLocal(p) ? "Ver / marcar locais" : "Ver")) + "</button>" +
        '<button class="btn peq" data-acao="xlsx" data-id="' + esc(p.id) + '">Planilha</button>';
      if (eu.perfil === "gestor") acoes += '<button class="btn sec peq" data-acao="gerir" data-id="' + esc(p.id) + '">Gerir</button>';
      if (podeRegistrarOS(p)) acoes += '<button class="btn peq" data-acao="os-fiscais" data-id="' + esc(p.id) + '">' + (p.os && p.os.numero ? "OS e fiscais" : "Registrar OS e fiscais") + "</button>";
      if ((eu.perfil === "gestor") || (eu.perfil === "unidade" && p.autorUid === eu.uid && p.status === "rascunho"))
        acoes += '<button class="btn perigo peq" data-acao="excluir" data-id="' + esc(p.id) + '">Excluir</button>';
      return '<tr><td class="cod">' + esc(p.numero) + "</td><td>" + selStatus(p.status) + (regraAnterior(p) ? '<br><small class="tag-regra" title="Calculado sem desconto nos itens de tempo (Grupo II). Ao salvar de novo, passa para a regra do TR.">regra anterior</small>' : "") + "</td><td>" + esc(p.orgao) + " / " + esc(p.unidade) +
        '<br><small style="color:var(--suave)">' + esc(p.autorNome || "") + "</small></td><td>" + esc(p.evento) + (p.municipio ? '<br><small style="color:var(--suave)">' + esc(p.municipio) + "</small>" : "") +
        "</td><td>" + esc(rotuloLoteAta(p)) + '</td><td class="num">' + esc(p.dias) + '</td><td class="num"><b>' + num(r.total) + "</b></td>" +
        "<td>" + (p.os && p.os.numero ? esc(p.os.numero) : "—") + (nomesFiscaisDe(p).length ? '<br><small style="color:var(--suave)">Fiscal: ' + esc(nomesFiscaisDe(p).join(", ")) + "</small>" : "") + '</td><td><div class="linha-acoes">' + acoes + "</div></td></tr>";
    }).join("");
    var opSt = '<option value="">Todas as situações</option>' + Object.keys(STATUS).map(function (s) { return '<option value="' + s + '"' + (filtroPedidos.status === s ? " selected" : "") + ">" + STATUS[s] + "</option>"; }).join("");
    el.innerHTML = '<div class="card"><h2>' + esc(abasDoPerfil().filter(function (a) { return a[0] === "pedidos"; })[0][1]) + "</h2>" +
      '<p class="dica">' + ({
        unidade: "Pedidos da sua unidade. Só o autor edita, e apenas até a aprovação do pedido (CLIC/CPLAM). Depois de aprovado, qualquer usuário da unidade registra a OS e designa os fiscais pelo botão \"Registrar OS e fiscais\".",
        gestor: "Todos os pedidos. Use \"Gerir\" para acompanhar, aprovar e mudar a situação. A OS e os fiscais são registrados pela unidade demandante.",
        fiscal: "Pedidos para os quais você foi designado como fiscal.", consulta: "Todos os pedidos, somente leitura.", governanca: "Todos os pedidos, somente leitura (perfil Governança)."
      })[eu.perfil] + "</p>" +
      '<div class="filtros"><input id="fp-texto" type="search" placeholder="Buscar por número, órgão, evento, município, lote, ata ou fornecedor" value="' + esc(filtroPedidos.texto) + '">' +
      '<select id="fp-status">' + opSt + '</select><button class="btn sec" data-acao="recarregar">Atualizar lista</button></div>' +
      (lista.length ? '<div class="rolagem" style="max-height:none"><table class="tabela"><thead><tr><th>Nº</th><th>Situação</th><th>Órgão / unidade</th><th>Evento</th><th>Lote / ata</th><th class="num">Dias</th><th class="num">Total (R$)</th><th>OS</th><th>Ações</th></tr></thead><tbody>' +
        linhas + "</tbody></table></div>" : '<div class="vazio">Nenhum pedido encontrado.</div>') + "</div>";
  }
  var abaPedidos = document.getElementById("aba-pedidos");
  abaPedidos.addEventListener("input", function (e) { if (e.target.id === "fp-texto") { filtroPedidos.texto = e.target.value; renderPedidosMantendoFoco("fp-texto"); } });
  abaPedidos.addEventListener("change", function (e) { if (e.target.id === "fp-status") { filtroPedidos.status = e.target.value; renderPedidos(); } });
  function renderPedidosMantendoFoco(id) { var pos = document.getElementById(id).selectionStart; renderPedidos(); var c = document.getElementById(id); c.focus(); c.setSelectionRange(pos, pos); }
  abaPedidos.addEventListener("click", function (e) {
    var b = e.target.closest("[data-acao]"); if (!b) return;
    var p = pedidos.filter(function (x) { return x.id === b.dataset.id; })[0];
    var a = b.dataset.acao;
    if (a === "recarregar") { carregarDados().then(renderPedidos); return; }
    if (a === "abrir") { rascunho = prepararEdicao(clonar(p)); salvarRascunho(); if (abasDoPerfil().some(function (x) { return x[0] === "pedido"; })) abrirAba("pedido"); else abrirVisualizacao(p); }
    else if (a === "xlsx") gerarPlanilhaFiscalizacao(p);
    else if (a === "gerir") abrirGestao(p);
    else if (a === "os-fiscais") abrirOsFiscais(p, b);
    else if (a === "excluir") {
      if (!confirm("Excluir o pedido " + p.numero + "? Esta ação não pode ser desfeita.")) return;
      N.excluirPedido(p.id).then(function () {
        pedidos = pedidos.filter(function (x) { return x.id !== p.id; }); N.registrar("pedido_excluido", p.numero, ""); renderPedidos(); toast("Pedido excluído.");
      }, function (er) { toast(er.message); });
    }
  });
  // Fiscal e consulta não têm a aba de edição: mostram o pedido numa janela
  var pedidoVisto = null;
  function abrirVisualizacao(p) {
    pedidoVisto = p;
    var r = calcularSalvo(p);
    modalEl.dataset.tipo = "ver";
    modalEl.innerHTML = '<div class="modal-caixa"><div class="modal-topo"><div><h2>Pedido ' + esc(p.numero) + "</h2><p class=\"dica\" style=\"margin:0\">" + selStatus(p.status) + " · " +
      esc(p.orgao) + " / " + esc(p.unidade) + " · " + esc(p.evento) + " · " + esc(p.dias) + " dia(s) · " + esc(rotuloLoteAta(p)) + " · total " + rs(r.total) + " · desconto no Grupo II: " + (r.descontoGrupoII ? "sim (regra do TR)" : "não (regra anterior)") + "</p></div>" +
      '<button class="btn sec" data-acao="fechar-modal">Fechar</button></div><div class="m-res">' +
      r.estruturas.map(function (e) {
        var idx = r.estruturas.indexOf(e); var lc = localDe(p, e.estrutura, idx); var pm = podeMarcarLocal(p);
        return '<div class="ver-est-topo"><h3>' + esc(e.estrutura.nome) + (e.multiplicador > 1 ? " ×" + e.multiplicador : "") + " — " + rs(e.subtotal) + "</h3>" +
          '<button class="btn sec peq' + (lc ? " local-ok" : "") + '" data-acao="ver-local" data-idx="' + idx + '" title="' + esc(descreverLocal(lc)) + '">' + (lc ? (pm ? "📍 Ver / ajustar local" : "📍 Ver local") : (pm ? "📍 Marcar no mapa" : "📍 Sem local")) + "</button></div>" +
          (lc ? '<p class="dica" style="margin:0 0 6px">' + esc(descreverLocal(lc)) + "</p>" : "") + '<table class="tabela"><thead><tr><th>Código</th><th>Descrição</th><th>Und</th><th class="num">Qtd</th><th class="num">Valor</th></tr></thead><tbody>' +
          e.linhas.map(function (l) { return l.comp ? '<tr><td class="cod">' + esc(l.item.codigo) + '</td><td class="desc"><div class="clamp">' + esc(l.comp.curta) + "</div></td><td>" + esc(l.comp.unidade) + '</td><td class="num">' + numCurto(l.calc.quantidade) + '</td><td class="num">' + num(l.calc.valor) + "</td></tr>" : ""; }).join("") + "</tbody></table>";
      }).join("") + "</div></div>";
    modalEl.classList.add("aberto"); document.body.style.overflow = "hidden";
  }

  // ---------- gestão do pedido (gestor = CLIC/CPLAM: acompanha e aprova) ----------
  var pedidoEmGestao = null;
  function abrirGestao(p) {
    pedidoEmGestao = p;
    var nf = nomesFiscaisDe(p);
    modalEl.dataset.tipo = "gestao";
    modalEl.innerHTML = '<div class="modal-caixa" style="width:min(720px,100%)"><div class="modal-topo"><div><h2>Gerir pedido ' + esc(p.numero) + '</h2><p class="dica" style="margin:0">' +
      esc(p.orgao) + " / " + esc(p.unidade) + " · " + esc(p.evento) + " · " + rs(calcularSalvo(p).total) + "</p></div>" +
      '<button class="btn sec" data-acao="fechar-modal">Cancelar</button></div><div class="m-res"><div class="grade">' +
      '<label>Situação<select id="g-status">' + Object.keys(STATUS).map(function (s) { return '<option value="' + s + '"' + (p.status === s ? " selected" : "") + ">" + STATUS[s] + "</option>"; }).join("") + "</select></label>" +
      '<label>Nº do contrato (opcional)<input id="g-contrato" value="' + esc(p.contrato || "") + '"></label></div>' +
      '<div class="ata-info" style="margin-top:14px"><b>Registrado pela unidade demandante</b><br>OS: ' + (p.os && p.os.numero ? esc(p.os.numero) + (p.os.data ? " de " + dataBR(p.os.data) : "") : "ainda não registrada") +
      "<br>Fiscais: " + (nf.length ? esc(nf.join(", ")) : "ainda não designados") + "</div>" +
      blocoRegraGestao(p) +
      '<p class="dica" style="margin-top:10px">Ao marcar "Aprovado", o autor deixa de poder editar o pedido e a unidade demandante passa a poder registrar a OS e designar os fiscais.</p>' +
      '<div class="linha-acoes"><button class="btn" data-acao="gerir-salvar">Salvar</button></div></div></div>';
    modalEl.classList.add("aberto"); document.body.style.overflow = "hidden";
  }
  function valoresRegraTR(p) { var q = clonar(p); q.regraCalculo = FoliaCalc.REGRA_ATUAL; return FoliaCalc.calcularPedido(q, fonteDesconto(q), IDX, R); }
  function blocoRegraGestao(p) {
    if (!regraAnterior(p)) return "";
    var antes = calcularSalvo(p), depois = valoresRegraTR(p);
    return '<div class="aviso" style="margin-top:14px"><b>Cálculo pela regra anterior</b> (sem desconto nos itens de tempo): ' + rs(antes.total) +
      ". Pela regra do TR (desconto do lote em todos os itens): <b>" + rs(depois.total) + "</b> (" + (depois.total <= antes.total ? "redução de " : "aumento de ") + rs(Math.abs(FoliaCalc.arred(depois.total - antes.total))) + ")." +
      '<div class="linha-acoes" style="margin-top:8px"><button class="btn sec" data-acao="gerir-recalcular">Recalcular pela regra do TR</button></div></div>';
  }
  function recalcularRegra(botao) {
    var p = pedidoEmGestao; var antes = calcularSalvo(p), depois = valoresRegraTR(p);
    if (!confirm("Recalcular o pedido " + p.numero + " pela regra do TR?\n\nValor atual: " + rs(antes.total) + "\nNovo valor: " + rs(depois.total) +
      "\n\nA alteração fica registrada no histórico e não pode ser desfeita pela plataforma.")) return;
    var campos = { regraCalculo: FoliaCalc.REGRA_ATUAL, totais: { grupoI: depois.totalI, grupoII: depois.totalII, total: depois.total } };
    ocupado(botao, true);
    N.atualizarPedido(p.id, campos).then(function () {
      Object.assign(p, campos);
      N.registrar("pedido_recalculado", p.numero, "Regra do TR (desconto também no Grupo II): " + rs(antes.total) + " → " + rs(depois.total));
      fecharModal(); renderPedidos(); toast("Pedido " + p.numero + " recalculado: " + rs(depois.total) + ".");
    }, function (er) { toast(er.message); ocupado(botao, false); });
  }
  function salvarGestao(botao) {
    var p = pedidoEmGestao;
    var campos = { status: document.getElementById("g-status").value, contrato: document.getElementById("g-contrato").value.trim() };
    if (campos.status === p.status && campos.contrato === (p.contrato || "")) return fecharModal();
    ocupado(botao, true);
    N.atualizarPedido(p.id, campos).then(function () {
      var antes = p.status; Object.assign(p, campos);
      N.registrar("pedido_gestao", p.numero, (antes !== campos.status ? STATUS[antes] + " → " : "") + STATUS[campos.status] + (campos.contrato ? " · contrato " + campos.contrato : ""));
      fecharModal(); renderPedidos(); toast("Pedido " + p.numero + " atualizado.");
    }, function (er) { toast(er.message); ocupado(botao, false); });
  }

  // ---------- OS e fiscais (unidade demandante, após a aprovação) ----------
  var pedidoOS = null, fiscaisDisponiveis = [];
  function abrirOsFiscais(p, botao) {
    pedidoOS = p; ocupado(botao, true);
    N.listarFiscais().then(function (l) {
      ocupado(botao, false);
      fiscaisDisponiveis = l.slice().sort(function (a, b) { return String(a.nome).localeCompare(String(b.nome)); });
      modalEl.dataset.tipo = "os";
      modalEl.innerHTML = '<div class="modal-caixa" style="width:min(720px,100%)"><div class="modal-topo"><div><h2>OS e fiscais — pedido ' + esc(p.numero) + '</h2><p class="dica" style="margin:0">' +
        esc(p.orgao) + " / " + esc(p.unidade) + " · " + esc(p.evento) + " · " + rs(calcularSalvo(p).total) + "</p></div>" +
        '<button class="btn sec" data-acao="fechar-modal">Cancelar</button></div><div class="m-res"><div class="grade">' +
        '<label>Nº da OS<input id="o-num" value="' + esc(p.os && p.os.numero || "") + '" placeholder="Ex.: 015/2027"></label>' +
        '<label>Data da OS<input id="o-data" type="date" value="' + esc(p.os && p.os.data || "") + '"></label></div>' +
        '<h3 style="margin:16px 0 6px;font-size:.95rem">Fiscais designados</h3>' +
        (fiscaisDisponiveis.length ? '<input id="o-busca" type="search" placeholder="Filtrar por nome, órgão ou unidade" style="width:100%;margin-bottom:8px">' +
          '<div class="checks" id="o-lista">' + fiscaisDisponiveis.map(function (u) {
            return '<label data-busca="' + esc(normalizarTexto([u.nome, u.orgao, u.unidade].join(" "))) + '"><input type="checkbox" class="o-fiscal" value="' + u.uid + '"' + ((p.fiscais || []).indexOf(u.uid) >= 0 ? " checked" : "") + "> " + esc(u.nome) + " <small>(" + esc([u.orgao, u.unidade].filter(Boolean).join(" / ")) + ")</small></label>";
          }).join("") + "</div>" : '<p class="aviso">Nenhum usuário com perfil "Fiscal" ativo. Peça ao gestor (CLIC/CPLAM) que aprove o cadastro do fiscal com esse perfil.</p>') +
        '<p class="dica" style="margin-top:10px">A OS é expedida pela unidade demandante. O fiscal designado passa a ver o pedido e pode marcar o local das estruturas no mapa.</p>' +
        '<div class="linha-acoes"><button class="btn" data-acao="os-salvar">Salvar OS e fiscais</button></div></div></div>';
      modalEl.classList.add("aberto"); document.body.style.overflow = "hidden";
    }, function (er) { ocupado(botao, false); toast(er.message); });
  }
  function salvarOsFiscais(botao) {
    var p = pedidoOS;
    var ids = Array.prototype.map.call(modalEl.querySelectorAll(".o-fiscal:checked"), function (c) { return c.value; });
    var campos = {
      os: { numero: document.getElementById("o-num").value.trim(), data: document.getElementById("o-data").value },
      fiscais: ids,
      fiscaisInfo: ids.map(function (id) { var u = fiscaisDisponiveis.filter(function (x) { return x.uid === id; })[0] || {}; return { uid: id, nome: u.nome || "", orgao: u.orgao || "", unidade: u.unidade || "" }; })
    };
    if (!campos.os.numero) return toast("Informe o número da OS.");
    if (!campos.os.data) return toast("Informe a data da OS.");
    if (!ids.length) return toast("Designe pelo menos um fiscal.");
    ocupado(botao, true);
    N.atualizarPedido(p.id, campos).then(function () {
      Object.assign(p, campos);
      N.registrar("pedido_os_fiscais", p.numero, "OS " + campos.os.numero + " de " + dataBR(campos.os.data) + " · fiscais: " + campos.fiscaisInfo.map(function (f) { return f.nome; }).join(", "));
      fecharModal(); renderPedidos(); toast("OS e fiscais registrados no pedido " + p.numero + ".");
    }, function (er) { toast(er.message); ocupado(botao, false); });
  }

  // =====================================================================
  // ABA: CONSOLIDAÇÃO (por lote)
  // =====================================================================
  function consolidar() {
    var grupos = {};
    pedidos.filter(function (p) { return CONTA_NO_SAQUE.indexOf(p.status) >= 0; }).forEach(function (p) {
      var r = calcularSalvo(p);
      var k = p.lote ? p.lote.id : "antigo-" + (p.ata ? p.ata.id : "?");
      if (!grupos[k]) grupos[k] = { chave: k, lote: p.lote || null, legado: p.lote ? null : p.ata, atas: {}, n: 0, I: 0, II: 0, total: 0, porStatus: {} };
      var g = grupos[k]; g.n++;
      if (p.ata && p.ata.numero) g.atas[p.ata.numero] = true;
      g.I = FoliaCalc.arred(g.I + r.totalI); g.II = FoliaCalc.arred(g.II + r.totalII); g.total = FoliaCalc.arred(g.total + r.total);
      g.porStatus[p.status] = FoliaCalc.arred((g.porStatus[p.status] || 0) + r.total);
    });
    return Object.keys(grupos).map(function (k) { return grupos[k]; }).sort(function (x, y) { return (x.lote ? x.lote.numero : 99) - (y.lote ? y.lote.numero : 99); });
  }
  // Valor registrado do lote = valor referencial × (1 − desconto), como na Tabela Resumo da CLIC
  function valorFinalLote(l) { return l && l.valorReferencial ? FoliaCalc.arred(l.valorReferencial * (1 - (l.desconto || 0))) : null; }
  function renderConsolidacao() {
    var el = document.getElementById("aba-consolidacao"); var total = 0;
    var linhas = consolidar().map(function (g) {
      total = FoliaCalc.arred(total + g.total);
      var lc = g.lote ? acharLote(g.lote.id) : null; var vf = valorFinalLote(lc);
      var atual = lc ? ataDoLote(lc.id) : null;
      return "<tr><td>" + (g.lote ? "Lote " + nn(g.lote.numero) + " — " + esc(g.lote.nome) : "Pedidos anteriores aos lotes (ARP " + esc(g.legado && g.legado.numero) + ")") + "</td>" +
        "<td>" + esc(atual ? "ARP " + atual.numero : Object.keys(g.atas).map(function (n) { return "ARP " + n; }).join(", ") || "—") + "</td>" +
        "<td>" + esc(lc ? lc.fornecedor : (g.lote ? g.lote.fornecedor : g.legado && g.legado.fornecedor)) + '</td><td class="num">' + pct(lc ? lc.desconto : (g.lote || g.legado || {}).desconto) +
        '</td><td class="num">' + g.n + '</td><td class="num">' + num(g.porStatus.enviado || 0) + '</td><td class="num">' + num((g.porStatus.aprovado || 0) + (g.porStatus.em_fiscalizacao || 0) + (g.porStatus.encerrado || 0)) +
        '</td><td class="num"><b>' + num(g.total) + '</b></td><td class="num">' + (vf !== null ? num(vf) : "—") + '</td><td class="num">' + (vf !== null ? num(vf - g.total) : "—") + "</td></tr>";
    }).join("");
    el.innerHTML = '<div class="card"><h2>Consolidação por lote</h2><p class="dica">Valor a ser sacado de cada lote. Somam os pedidos enviados, aprovados, em fiscalização e encerrados; rascunhos e cancelados ficam de fora. ' +
      "O valor registrado é o valor referencial do lote com o desconto aplicado, como na Tabela Resumo da CLIC.</p>" +
      '<div class="linha-acoes" style="margin-bottom:12px"><button class="btn" data-acao="xlsx-consolidado">Baixar consolidado (.xlsx)</button></div>' +
      (linhas ? '<div class="rolagem" style="max-height:none"><table class="tabela"><thead><tr><th>Lote</th><th>Ata</th><th>Fornecedor</th><th class="num">Desconto atual do lote</th><th class="num">Pedidos</th><th class="num">Aguardando aprovação</th><th class="num">Aprovado (OS)</th><th class="num">Total a sacar</th><th class="num">Valor registrado</th><th class="num">Saldo</th></tr></thead><tbody>' +
        linhas + '<tr><td colspan="7"><b>Total geral</b></td><td class="num"><b>' + num(total) + "</b></td><td></td><td></td></tr></tbody></table></div>" : '<div class="vazio">Nenhum pedido enviado ainda.</div>') + "</div>";
  }
  document.getElementById("aba-consolidacao").addEventListener("click", function (e) { if (e.target.closest('[data-acao="xlsx-consolidado"]')) gerarConsolidado(); });

  // =====================================================================
  // ABA: LOTES (gestor) — o desconto pertence ao lote
  // =====================================================================
  function renderLotes() {
    var el = document.getElementById("aba-lotes");
    if (somenteLeitura()) {
      el.innerHTML = '<div class="card"><h2>Lotes do Pregão Eletrônico 44/2026</h2><p class="dica">Somente leitura.</p><div class="rolagem" style="max-height:none"><table class="tabela"><thead><tr><th>Lote</th><th>Descrição</th><th>Fornecedor</th><th>CNPJ</th><th class="num">Valor referencial</th><th class="num">Desconto</th><th class="num">Valor registrado</th><th>Situação</th><th>Processo SEI</th><th>Ata</th></tr></thead><tbody>' +
        lotesOrdenados().map(function (l) { var at = ataDoLote(l.id);
          return '<tr><td class="cod">' + nn(l.numero) + "</td><td>" + esc(l.nome) + "</td><td>" + esc(l.fornecedor || "") + "</td><td>" + esc(l.cnpj || "") + '</td><td class="num">' + num(l.valorReferencial) +
            '</td><td class="num">' + pct(l.desconto) + '</td><td class="num">' + num(valorFinalLote(l)) + "</td><td>" + esc(l.status || "") + "</td><td>" + esc(l.processoSei || "") + "</td><td>" + (at ? "ARP " + esc(at.numero) : "—") + "</td></tr>";
        }).join("") + "</tbody></table></div></div>";
      return;
    }
    var faltam = D.lotesIniciais.filter(function (s) { return !acharLote(s.id); }).length;
    var opSt = function (sel) { return D.statusLote.map(function (s) { return '<option' + (s === sel ? " selected" : "") + ">" + s + "</option>"; }).join(""); };
    var campo = function (l, f, rot, valor, extra) {
      return '<label class="lc lc-' + f + '"><span>' + rot + '</span><input data-l="' + l.id + '" data-f="' + f + '" data-orig="' + esc(valor) + '" value="' + esc(valor) + '" title="' + esc(valor) + '"' + (extra || "") + "></label>";
    };
    el.innerHTML = '<div class="card"><h2>Lotes do Pregão Eletrônico 44/2026</h2><p class="dica">O desconto de cada pedido vem do lote. Cada lote tem um identificador fixo (lote-01 a lote-36), então não há como cadastrá-lo duas vezes. ' +
      "Altere quantos lotes precisar: as linhas alteradas ficam destacadas e são gravadas juntas pelo botão <b>Salvar alterações</b>, na barra que aparece no rodapé. " +
      "Ao mudar o desconto de um lote, os pedidos já salvos mantêm o desconto da época; para atualizá-los, a unidade (ou o gestor) precisa abrir e salvar o pedido de novo.</p>" +
      (faltam ? '<div class="aviso">' + faltam + " lote(s) ainda não estão no banco. " +
        '<button class="btn peq" data-acao="importar-lotes">Importar da ' + esc(D.lotesFonte) + "</button> (cria só os que faltam; não altera os existentes)</div>" : "") +
      '<div class="lotes-grade"><div class="lote-lin lote-cab"><span>Lote</span><span>Descrição</span><span>Fornecedor</span><span>CNPJ</span><span class="n">Valor referencial</span><span class="n">Desconto (%)</span><span class="n">Valor registrado</span><span>Situação</span><span>Processo SEI</span><span>Ata</span></div>' +
      lotesOrdenados().map(function (l) {
        var at = ataDoLote(l.id);
        return '<div class="lote-lin" data-lote="' + l.id + '"><span class="lc-num">' + nn(l.numero) + "</span>" +
          campo(l, "nome", "Descrição", l.nome || "") +
          campo(l, "fornecedor", "Fornecedor", l.fornecedor || "") +
          campo(l, "cnpj", "CNPJ", l.cnpj || "", ' inputmode="numeric"') +
          campo(l, "valorReferencial", "Valor referencial (R$)", num(l.valorReferencial), ' inputmode="decimal" class="n"') +
          campo(l, "desconto", "Desconto (%)", fmt.format((l.desconto || 0) * 100), ' inputmode="decimal" class="n"') +
          '<label class="lc lc-valor"><span>Valor registrado (R$)</span><output data-valor="' + l.id + '">' + num(valorFinalLote(l)) + "</output></label>" +
          '<label class="lc lc-status"><span>Situação</span><select data-l="' + l.id + '" data-f="status" data-orig="' + esc(l.status || "") + '">' + opSt(l.status) + "</select></label>" +
          campo(l, "processoSei", "Processo SEI", l.processoSei || "") +
          '<label class="lc lc-ata"><span>Ata</span><output>' + (at ? "ARP " + esc(at.numero) : "—") + "</output></label></div>";
      }).join("") + "</div>" +
      '<div class="barra-lotes" id="barra-lotes" hidden><span id="barra-lotes-txt"></span><span class="acoes"><button class="btn sec" data-acao="descartar-lotes">Descartar</button><button class="btn" data-acao="salvar-lotes">Salvar alterações</button></span></div></div>';
  }
  function lotesAlterados() {
    var ids = [];
    document.querySelectorAll("#aba-lotes .lote-lin[data-lote]").forEach(function (lin) {
      var mudou = false;
      lin.querySelectorAll("[data-f]").forEach(function (c) { var m = c.value.trim() !== (c.dataset.orig || "").trim(); c.classList.toggle("mudou", m); if (m) mudou = true; });
      lin.classList.toggle("alterada", mudou); if (mudou) ids.push(lin.dataset.lote);
    });
    return ids;
  }
  function atualizarBarraLotes() {
    var ids = lotesAlterados(), barra = document.getElementById("barra-lotes"); if (!barra) return;
    barra.hidden = !ids.length;
    document.getElementById("barra-lotes-txt").textContent = ids.length + (ids.length === 1 ? " lote com alteração não salva" : " lotes com alterações não salvas");
  }
  function lerLinhaLote(id) {
    var l = acharLote(id);
    var v = function (f) { return document.querySelector('#aba-lotes [data-l="' + id + '"][data-f="' + f + '"]').value.trim(); };
    var descPct = lerNumero(v("desconto"));
    if (!(descPct >= 0 && descPct < 100)) return { erro: "Lote " + nn(l.numero) + ": desconto inválido.", campo: "desconto" };
    descPct = Math.trunc(descPct * 100 + 1e-9) / 100; // 2 casas (TR 5.6.1.4 e 5.6.1.5)
    var novo = Object.assign({}, l, { nome: v("nome"), fornecedor: v("fornecedor").toUpperCase(), cnpj: v("cnpj"), valorReferencial: lerNumero(v("valorReferencial")),
      desconto: Math.round(descPct * 100) / 10000, status: v("status"), processoSei: v("processoSei") });
    var at = ataDoLote(id);
    if (at && at.cnpj && novo.cnpj !== at.cnpj) return { erro: "Lote " + nn(l.numero) + " está na ARP " + at.numero + " (CNPJ " + at.cnpj + "). Um lote de ata não pode ter fornecedor diferente do da ata.", campo: "cnpj" };
    return { lote: l, novo: novo };
  }
  document.getElementById("aba-lotes").addEventListener("input", function (e) {
    var c = e.target.closest("[data-f]"); if (!c) return;
    if (c.dataset.f === "valorReferencial" || c.dataset.f === "desconto") {
      var id = c.dataset.l, q = function (f) { return lerNumero(document.querySelector('#aba-lotes [data-l="' + id + '"][data-f="' + f + '"]').value); };
      var o = document.querySelector('#aba-lotes [data-valor="' + id + '"]'); if (o) o.textContent = num(FoliaCalc.arred(q("valorReferencial") * (1 - q("desconto") / 100)));
    }
    if (c.title !== undefined && c.tagName === "INPUT") c.title = c.value;
    atualizarBarraLotes();
  });
  document.getElementById("aba-lotes").addEventListener("change", function (e) { if (e.target.closest("[data-f]")) atualizarBarraLotes(); });
  window.addEventListener("beforeunload", function (e) { if (abaAtual === "lotes" && lotesAlterados().length) { e.preventDefault(); e.returnValue = ""; } });
  document.getElementById("aba-lotes").addEventListener("click", function (e) {
    var b = e.target.closest("[data-acao]"); if (!b) return;
    if (b.dataset.acao === "importar-lotes") {
      if (!confirm("Importar os lotes que ainda não existem no banco? Lotes já cadastrados não serão alterados.")) return;
      ocupado(b, true);
      N.criarLotesIniciais(D.lotesIniciais).then(function (n) {
        N.registrar("lotes_importados", "Lotes", n + " lote(s) criados — " + D.lotesFonte);
        return N.listarLotes().then(function (l) { lotes = l; renderLotes(); toast(n + " lote(s) importado(s)."); });
      }, function (er) { toast(er.message); ocupado(b, false); });
      return;
    }
    if (b.dataset.acao === "descartar-lotes") {
      if (!confirm("Descartar todas as alterações não salvas nos lotes?")) return;
      renderLotes(); toast("Alterações descartadas.");
      return;
    }
    if (b.dataset.acao === "salvar-lotes") {
      var ids = lotesAlterados(); if (!ids.length) return;
      var lidos = [];
      for (var i = 0; i < ids.length; i++) {
        var r = lerLinhaLote(ids[i]);
        if (r.erro) { toast(r.erro); var c = document.querySelector('#aba-lotes [data-l="' + ids[i] + '"][data-f="' + r.campo + '"]'); if (c) { c.focus(); c.scrollIntoView({ block: "center" }); } return; }
        lidos.push(r);
      }
      var descs = lidos.filter(function (r) { return r.novo.desconto !== r.lote.desconto; });
      if (descs.length) {
        var txt = descs.map(function (r) {
          var af = pedidos.filter(function (p) { return p.lote && p.lote.id === r.lote.id && ["rascunho", "enviado"].indexOf(p.status) >= 0; }).length;
          return "• Lote " + nn(r.lote.numero) + ": " + pct(r.lote.desconto) + " → " + pct(r.novo.desconto) + (af ? " (" + af + " pedido(s) em rascunho/enviados ficarão com o desconto antigo até serem salvos de novo)" : "");
        }).join("\n");
        if (!confirm("Confirmar a alteração de desconto?\n\n" + txt)) return;
      }
      ocupado(b, true);
      var salvos = 0, falha = null;
      lidos.reduce(function (cadeia, r) {
        return cadeia.then(function () {
          if (falha) return;
          return N.salvarLote(r.novo).then(function () {
            var mudouDesc = r.novo.desconto !== r.lote.desconto;
            Object.assign(r.lote, r.novo); salvos++;
            N.registrar("lote_alterado", "Lote " + nn(r.lote.numero), (mudouDesc ? "desconto " + pct(r.novo.desconto) + " · " : "") + r.novo.fornecedor + " · " + r.novo.status);
            // a linha gravada passa a ser a referência (as demais continuam pendentes)
            document.querySelectorAll('#aba-lotes [data-l="' + r.lote.id + '"][data-f]').forEach(function (c) {
              var f = c.dataset.f;
              c.value = f === "desconto" ? fmt.format((r.lote.desconto || 0) * 100) : f === "valorReferencial" ? num(r.lote.valorReferencial) : (r.lote[f] || "");
              c.dataset.orig = c.value; if (c.tagName === "INPUT") c.title = c.value;
            });
            var o = document.querySelector('#aba-lotes [data-valor="' + r.lote.id + '"]'); if (o) o.textContent = num(valorFinalLote(r.lote));
          }, function (er) { falha = "Lote " + nn(r.lote.numero) + ": " + er.message; });
        });
      }, Promise.resolve()).then(function () {
        ocupado(b, false); atualizarBarraLotes();
        if (falha) toast(salvos + " lote(s) salvo(s). Parou no " + falha + " As linhas não gravadas continuam destacadas.");
        else toast(salvos + (salvos === 1 ? " lote salvo." : " lotes salvos."));
      });
    }
  });

  // =====================================================================
  // ABA: ATAS (gestor) — uma ata reúne um ou mais lotes de um mesmo fornecedor
  // =====================================================================
  var ataEmEdicao = null;
  function renderAtas() {
    var el = document.getElementById("aba-atas");
    if (somenteLeitura()) {
      el.innerHTML = '<div class="card"><h2>Atas de Registro de Preços</h2><p class="dica">Somente leitura.</p>' + (atas.length ? '<div class="rolagem" style="max-height:none"><table class="tabela"><thead><tr><th>Ata</th><th>Lotes</th><th>Fornecedor</th><th>CNPJ</th><th>Vigência</th><th class="num">Valor registrado</th><th>Situação</th></tr></thead><tbody>' +
        atas.map(function (at) { var ls = (at.lotes || []).map(acharLote).filter(Boolean); var soma = ls.reduce(function (s, l) { return FoliaCalc.arred(s + (valorFinalLote(l) || 0)); }, 0);
          return "<tr><td>ARP " + esc(at.numero) + "</td><td>" + ls.map(function (l) { return nn(l.numero); }).join(", ") + "</td><td>" + esc(at.fornecedor) + "</td><td>" + esc(at.cnpj) + "</td><td>" +
            (at.vigenciaInicio ? dataBR(at.vigenciaInicio) + " a " + dataBR(at.vigenciaFim) : "—") + '</td><td class="num">' + num(soma) + "</td><td>" + (at.ativa === false ? "Desativada" : "Ativa") + "</td></tr>";
        }).join("") + "</tbody></table></div>" : '<div class="vazio">Nenhuma ata cadastrada.</div>') + "</div>";
      return;
    }
    var f = ataEmEdicao || { numero: "", lotes: [], vigenciaInicio: "", vigenciaFim: "" };
    // lotes já presos a outra ata ativa não podem entrar nesta
    var ocupados = {};
    atasAtivas().forEach(function (at) { if (!ataEmEdicao || at.id !== ataEmEdicao.id) (at.lotes || []).forEach(function (id) { ocupados[id] = at.numero; }); });
    var marcados = f.lotes || [];
    var cnpjSel = marcados.length ? (acharLote(marcados[0]) || {}).cnpj : null;
    var caixas = lotesOrdenados().map(function (l) {
      var bloqueio = ocupados[l.id] ? "já na ARP " + ocupados[l.id] : (!l.cnpj ? "sem fornecedor" : (cnpjSel && l.cnpj !== cnpjSel && marcados.indexOf(l.id) < 0 ? "outro fornecedor" : ""));
      return '<label title="' + esc(l.nome) + '"' + (bloqueio ? ' style="opacity:.45"' : "") + '><input type="checkbox" class="a-lote" value="' + l.id + '"' + (marcados.indexOf(l.id) >= 0 ? " checked" : "") +
        (bloqueio && marcados.indexOf(l.id) < 0 ? " disabled" : "") + "> Lote " + nn(l.numero) + " · " + esc(l.fornecedor || "—") + " · " + pct(l.desconto) + (bloqueio ? " <small>(" + bloqueio + ")</small>" : "") + "</label>";
    }).join("");
    var sel = marcados.map(acharLote).filter(Boolean);
    var lista = atas.slice().sort(function (x, y) { return String(x.numero).localeCompare(String(y.numero)); }).map(function (at) {
      var ls = (at.lotes || []).map(acharLote).filter(Boolean);
      var soma = ls.reduce(function (s, l) { return FoliaCalc.arred(s + (valorFinalLote(l) || 0)); }, 0);
      return "<tr" + (at.ativa === false ? ' style="opacity:.55"' : "") + "><td>ARP " + esc(at.numero) + "</td><td>" + ls.map(function (l) { return nn(l.numero); }).join(", ") + "</td><td>" + esc(at.fornecedor) + "</td><td>" + esc(at.cnpj) +
        "</td><td>" + (at.vigenciaInicio ? dataBR(at.vigenciaInicio) + " a " + dataBR(at.vigenciaFim) : "—") + '</td><td class="num">' + num(soma) + "</td><td>" + (at.ativa === false ? "Desativada" : "Ativa") +
        '</td><td><div class="linha-acoes"><button class="btn sec peq" data-acao="editar-ata" data-id="' + at.id + '">Editar</button><button class="btn sec peq" data-acao="alternar-ata" data-id="' + at.id + '">' + (at.ativa === false ? "Reativar" : "Desativar") + "</button></div></td></tr>";
    }).join("");
    var editando = !!(ataEmEdicao && ataEmEdicao.id);
    el.innerHTML = '<div class="card"><h2>' + (editando ? "Editar ARP " + esc(ataEmEdicao.numero) : "Cadastrar Ata de RP") + "</h2>" +
      '<p class="dica">A ata reúne um ou mais lotes do mesmo fornecedor. Fornecedor e CNPJ vêm dos lotes; o desconto continua sendo de cada lote. Um lote só pode estar em uma ata ativa.</p>' +
      '<div class="grade"><label>Nº da ARP<input id="ata-numero" value="' + esc(f.numero) + '" placeholder="Ex.: 012/2027"></label>' +
      '<label>Vigência — início<input id="ata-ini" type="date" value="' + esc(f.vigenciaInicio || "") + '"></label><label>Vigência — fim<input id="ata-fim" type="date" value="' + esc(f.vigenciaFim || "") + '"></label></div>' +
      '<h3 style="margin:14px 0 6px;font-size:.95rem">Lotes da ata</h3><div class="checks">' + caixas + "</div>" +
      '<div class="ata-info" id="ata-heranca">' + (sel.length ? "Fornecedor herdado: <b>" + esc(sel[0].fornecedor) + "</b> · CNPJ " + esc(sel[0].cnpj) + " · " + sel.length + " lote(s) · valor registrado somado: " +
        rs(sel.reduce(function (s, l) { return FoliaCalc.arred(s + (valorFinalLote(l) || 0)); }, 0)) : "Marque os lotes para herdar o fornecedor e o CNPJ.") + "</div>" +
      '<div class="linha-acoes" style="margin-top:12px"><button class="btn" data-acao="salvar-ata">' + (editando ? "Salvar alterações" : "Cadastrar ata") + "</button>" +
      (ataEmEdicao ? '<button class="btn sec" data-acao="cancelar-ata">' + (editando ? "Cancelar edição" : "Limpar") + "</button>" : "") + "</div></div>" +
      '<div class="card"><h2>Atas cadastradas</h2>' + (lista ? '<div class="rolagem" style="max-height:none"><table class="tabela"><thead><tr><th>Ata</th><th>Lotes</th><th>Fornecedor</th><th>CNPJ</th><th>Vigência</th><th class="num">Valor registrado</th><th>Situação</th><th></th></tr></thead><tbody>' + lista + "</tbody></table></div>"
        : '<div class="vazio">Nenhuma ata cadastrada.</div>') + '<p class="dica" style="margin-top:10px">Atas não são apagadas, apenas desativadas, para preservar o histórico dos pedidos.</p></div>';
  }
  function lerFormAta() {
    return { numero: document.getElementById("ata-numero").value.trim(), vigenciaInicio: document.getElementById("ata-ini").value, vigenciaFim: document.getElementById("ata-fim").value,
      lotes: Array.prototype.map.call(document.querySelectorAll(".a-lote:checked"), function (c) { return c.value; }) };
  }
  var abaAtas = document.getElementById("aba-atas");
  abaAtas.addEventListener("change", function (e) {
    if (!e.target.classList.contains("a-lote")) return;
    ataEmEdicao = Object.assign({}, ataEmEdicao || {}, lerFormAta(), ataEmEdicao ? { id: ataEmEdicao.id, ativa: ataEmEdicao.ativa } : {});
    if (!ataEmEdicao.id) ataEmEdicao._novo = true;
    renderAtas();
  });
  abaAtas.addEventListener("click", function (e) {
    var b = e.target.closest("[data-acao]"); if (!b) return;
    var acao = b.dataset.acao;
    if (acao === "editar-ata") { ataEmEdicao = clonar(acharAta(b.dataset.id)); renderAtas(); window.scrollTo(0, 0); return; }
    if (acao === "cancelar-ata") { ataEmEdicao = null; renderAtas(); return; }
    if (acao === "alternar-ata") {
      var at = acharAta(b.dataset.id); var ativar = at.ativa === false;
      if (ativar) {
        var conflito = (at.lotes || []).filter(function (id) { var o = ataDoLote(id); return o && o.id !== at.id; });
        if (conflito.length) return toast("Não é possível reativar: lote(s) " + conflito.map(function (id) { return nn(acharLote(id).numero); }).join(", ") + " já estão em outra ata ativa.");
      }
      var nova = Object.assign({}, at, { ativa: ativar });
      N.salvarAta(nova).then(function () { at.ativa = ativar; N.registrar(ativar ? "ata_reativada" : "ata_desativada", "ARP " + at.numero, ""); renderAtas(); }, function (er) { toast(er.message); });
      return;
    }
    if (acao === "salvar-ata") {
      var f = lerFormAta();
      if (!f.numero) return toast("Informe o número da ARP.");
      if (!f.lotes.length) return toast("Marque ao menos um lote.");
      var ls = f.lotes.map(acharLote);
      var cnpjs = ls.map(function (l) { return l.cnpj; }).filter(function (c, i, arr) { return arr.indexOf(c) === i; });
      if (cnpjs.length > 1 || !cnpjs[0]) return toast("Todos os lotes da ata devem ser do mesmo fornecedor (mesmo CNPJ).");
      var dup = atas.filter(function (x) { return x.numero.replace(/\s/g, "") === f.numero.replace(/\s/g, "") && (!ataEmEdicao || x.id !== ataEmEdicao.id); });
      if (dup.length) return toast("Já existe uma ata com o número " + f.numero + ".");
      var conflito = f.lotes.filter(function (id) { var o = ataDoLote(id); return o && (!ataEmEdicao || o.id !== ataEmEdicao.id); });
      if (conflito.length) return toast("Lote(s) " + conflito.map(function (id) { return nn(acharLote(id).numero); }).join(", ") + " já estão em outra ata ativa.");
      var ata = { numero: f.numero, lotes: f.lotes, fornecedor: ls[0].fornecedor, cnpj: ls[0].cnpj, vigenciaInicio: f.vigenciaInicio, vigenciaFim: f.vigenciaFim,
        ativa: ataEmEdicao && ataEmEdicao.ativa === false ? false : true };
      if (ataEmEdicao && ataEmEdicao.id) ata.id = ataEmEdicao.id;
      ocupado(b, true);
      N.salvarAta(ata).then(function (id) {
        ata.id = id; var i = atas.findIndex(function (x) { return x.id === id; }); if (i >= 0) atas[i] = ata; else atas.push(ata);
        N.registrar(i >= 0 ? "ata_alterada" : "ata_cadastrada", "ARP " + ata.numero, "Lotes " + ls.map(function (l) { return nn(l.numero); }).join(", ") + " · " + ata.fornecedor);
        ataEmEdicao = null; renderAtas(); toast("ARP " + ata.numero + " salva.");
      }, function (er) { toast(er.message); ocupado(b, false); });
    }
  });

  // =====================================================================
  // ABA: USUÁRIOS (gestor)
  // =====================================================================
  function renderUsuarios() {
    var el = document.getElementById("aba-usuarios");
    if (somenteLeitura()) {
      el.innerHTML = '<div class="card"><h2>Usuários</h2><p class="dica">Somente leitura.</p><div class="rolagem" style="max-height:none"><table class="tabela"><thead><tr><th>Nome</th><th>E-mail</th><th>Órgão</th><th>Unidade</th><th>Perfil</th><th>Situação</th></tr></thead><tbody>' +
        usuarios.slice().sort(function (x, y) { return String(x.nome).localeCompare(y.nome); }).map(function (u) {
          return "<tr><td>" + esc(u.nome) + "</td><td>" + esc(u.email) + "</td><td>" + esc(u.orgao || "") + "</td><td>" + esc(u.unidade || "") + "</td><td>" + esc(PERFIS[u.perfil] || u.perfil) + "</td><td>" + (u.ativo ? "Ativo" : "Pendente/inativo") + "</td></tr>";
        }).join("") + "</tbody></table></div></div>";
      return;
    }
    var lista = usuarios.slice().sort(function (a, b) { return (a.ativo === b.ativo ? 0 : a.ativo ? 1 : -1) || String(a.nome).localeCompare(b.nome); });
    var pend = lista.filter(function (u) { return !u.ativo; }).length;
    el.innerHTML = '<div class="card"><h2>Usuários</h2><p class="dica">Aprove cadastros, defina o perfil e corrija órgão e unidade. Usuários da mesma unidade (mesmo texto) veem os pedidos uns dos outros. ' +
      (pend ? "<b>" + pend + " cadastro(s) aguardando aprovação.</b>" : "") + '</p><div class="linha-acoes" style="margin-bottom:10px"><button class="btn sec" data-acao="recarregar-usuarios">Atualizar lista</button></div>' +
      '<div class="rolagem" style="max-height:none"><table class="tabela"><thead><tr><th>Nome</th><th>E-mail</th><th>Órgão</th><th>Unidade</th><th>Perfil</th><th>Ativo</th><th></th></tr></thead><tbody>' +
      lista.map(function (u) {
        var proprio = u.uid === eu.uid;
        return '<tr class="' + (u.ativo ? "" : "pendente") + '"><td>' + esc(u.nome) + (proprio ? " <small>(você)</small>" : "") + "</td><td>" + esc(u.email) + "</td>" +
          '<td><select data-u="' + u.uid + '" data-f="orgao">' + opOrgaos(u.orgao) + "</select></td>" +
          '<td><input data-u="' + u.uid + '" data-f="unidade" value="' + esc(u.unidade || "") + '" style="width:150px"></td>' +
          '<td><select data-u="' + u.uid + '" data-f="perfil"' + (proprio ? " disabled" : "") + ">" + Object.keys(PERFIS).map(function (p) { return '<option value="' + p + '"' + (u.perfil === p ? " selected" : "") + ">" + PERFIS[p] + "</option>"; }).join("") + "</select></td>" +
          '<td><input type="checkbox" data-u="' + u.uid + '" data-f="ativo"' + (u.ativo ? " checked" : "") + (proprio ? " disabled" : "") + "></td>" +
          '<td><button class="btn peq" data-acao="salvar-usuario" data-u="' + u.uid + '">Salvar</button></td></tr>';
      }).join("") + "</tbody></table></div></div>";
  }
  document.getElementById("aba-usuarios").addEventListener("click", function (e) {
    var b = e.target.closest("[data-acao]"); if (!b) return;
    if (b.dataset.acao === "recarregar-usuarios") { N.listarUsuarios().then(function (l) { usuarios = l; renderUsuarios(); }); return; }
    var id = b.dataset.u; var u = usuarios.filter(function (x) { return x.uid === id; })[0];
    var campo = function (f) { return document.querySelector('[data-u="' + id + '"][data-f="' + f + '"]'); };
    var campos = { orgao: campo("orgao").value, unidade: campo("unidade").value.trim().toUpperCase(), perfil: campo("perfil").value, ativo: campo("ativo").checked };
    ocupado(b, true);
    N.atualizarUsuario(id, campos).then(function () {
      Object.assign(u, campos); N.registrar("usuario_alterado", u.email, PERFIS[campos.perfil] + " · " + (campos.ativo ? "ativo" : "inativo") + " · " + campos.orgao + "/" + campos.unidade);
      renderUsuarios(); toast("Usuário " + u.nome + " atualizado.");
    }, function (er) { toast(er.message); ocupado(b, false); });
  });

  // =====================================================================
  // ABA: HISTÓRICO (gestor)
  // =====================================================================
  var ACOES = { pedido_criado: "Pedido criado", pedido_enviado: "Pedido enviado", pedido_alterado: "Pedido alterado", pedido_gestao: "Gestão do pedido", pedido_excluido: "Pedido excluído",
    ata_cadastrada: "Ata cadastrada", ata_alterada: "Ata alterada", ata_desativada: "Ata desativada", ata_reativada: "Ata reativada", usuario_alterado: "Usuário alterado",
    lote_alterado: "Lote alterado", lotes_importados: "Lotes importados", local_marcado: "Local marcado", local_removido: "Local removido", pedido_recalculado: "Pedido recalculado (regra do TR)", copia_seguranca: "Cópia de segurança exportada" };
  function renderHistorico() {
    var el = document.getElementById("aba-historico");
    el.innerHTML = '<div class="card"><h2>Histórico de alterações</h2><p class="dica">Últimos 200 registros. O histórico não pode ser editado nem apagado.</p><div id="hist-corpo" class="vazio">Carregando…</div></div>';
    N.listarAuditoria(200).then(function (l) {
      document.getElementById("hist-corpo").outerHTML = l.length ? '<div class="rolagem" style="max-height:none"><table class="tabela"><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Alvo</th><th>Detalhe</th></tr></thead><tbody>' +
        l.map(function (h) { return "<tr><td>" + dataHora(h.em) + "</td><td>" + esc(h.nome) + "</td><td>" + esc(ACOES[h.acao] || h.acao) + '</td><td class="cod">' + esc(h.alvo) + "</td><td>" + esc(h.detalhe) + "</td></tr>"; }).join("") +
        "</tbody></table></div>" : '<div class="vazio">Sem registros.</div>';
    }, function (er) { document.getElementById("hist-corpo").textContent = er.message; });
  }

  // =====================================================================
  // ABA: CATÁLOGO
  // =====================================================================
  function renderCatalogo() {
    var el = document.getElementById("aba-catalogo");
    var opG = '<option value="">Todos os grupos</option>' + Object.keys(D.grupos).map(function (g) { return '<option value="' + g + '">' + g + " — " + esc(D.grupos[g]) + "</option>"; }).join("");
    el.innerHTML = '<div class="card"><h2>Catálogo de composições</h2><p class="dica">' + esc(D.meta.fonte) + " · BDI " + pct(D.meta.bdi) + " · Data-base: " + esc(D.meta.data_base) + "</p>" +
      '<div class="filtros"><input id="cat-busca" type="search" placeholder="Buscar por palavras ou código" value="' + esc(buscaCatalogo.termo) + '"><select id="cat-grupo">' + opG + "</select>" +
      '<select id="cat-calc"><option value="">Todos os tipos</option><option value="I">Física (50 + dias + 35)</option><option value="II">Tempo (diária/turno)</option><option value="PENDENTE">Pendente</option></select></div>' +
      '<p class="dica" id="cat-cont"></p><div class="rolagem" style="max-height:640px"><table class="tabela"><thead><tr><th>Código</th><th>Descrição</th><th>Und</th><th class="num">Sem BDI</th><th class="num">Com BDI</th><th>Tipo</th></tr></thead><tbody id="cat-linhas"></tbody></table></div></div>';
    document.getElementById("cat-grupo").value = buscaCatalogo.grupo; document.getElementById("cat-calc").value = buscaCatalogo.calculo;
    desenharCatalogo();
  }
  function desenharCatalogo() {
    var partes = normalizarTexto(buscaCatalogo.termo.trim()).split(/\s+/).filter(Boolean);
    var f = D.itens.filter(function (i) {
      return (!buscaCatalogo.grupo || i.grupo === buscaCatalogo.grupo) && (!buscaCatalogo.calculo || i.grupo_calculo === buscaCatalogo.calculo) && partes.every(function (p) { return i.busca.indexOf(p) >= 0; });
    });
    document.getElementById("cat-cont").textContent = f.length + " de " + D.itens.length + " composições";
    document.getElementById("cat-linhas").innerHTML = f.map(function (i) {
      return '<tr><td class="cod">' + esc(i.codigo) + '</td><td class="desc" title="' + esc(i.descricao) + '"><div class="clamp">' + esc(i.curta) + "</div></td><td>" + esc(i.unidade) + '</td><td class="num">' + num(i.valor_sem_bdi) +
        '</td><td class="num">' + num(i.valor_com_bdi) + '</td><td><span class="tag ' + i.grupo_calculo + '">' + ({ I: "Física", II: "Tempo", PENDENTE: "Pendente" })[i.grupo_calculo] + "</span></td></tr>";
    }).join("");
  }
  var abaCat = document.getElementById("aba-catalogo");
  abaCat.addEventListener("input", function (e) { if (e.target.id === "cat-busca") { buscaCatalogo.termo = e.target.value; desenharCatalogo(); } });
  abaCat.addEventListener("change", function (e) {
    if (e.target.id === "cat-grupo") buscaCatalogo.grupo = e.target.value;
    if (e.target.id === "cat-calc") buscaCatalogo.calculo = e.target.value;
    desenharCatalogo();
  });

  // =====================================================================
  // PLANILHAS (.xlsx)
  // =====================================================================
  function enc(c, r) { return XLSX.utils.encode_cell({ c: c, r: r }); }
  function montarAba(linhas, larguras) {
    var ws = {}; var maxC = 0;
    linhas.forEach(function (linha, r) {
      (linha || []).forEach(function (cel, c) {
        if (cel === null || cel === undefined || cel === "") return;
        var o = (typeof cel === "object") ? cel : { v: cel };
        var celula = { v: o.v === undefined ? 0 : o.v, t: (typeof o.v === "number" || o.f) ? "n" : "s" };
        if (typeof o.v === "string" && !o.f) celula.t = "s";
        if (o.f) celula.f = o.f; if (o.z) celula.z = o.z;
        ws[enc(c, r)] = celula; if (c > maxC) maxC = c;
      });
    });
    ws["!ref"] = XLSX.utils.encode_range({ s: { c: 0, r: 0 }, e: { c: maxC, r: Math.max(0, linhas.length - 1) } });
    if (larguras) ws["!cols"] = larguras.map(function (w) { return { wch: w }; });
    return ws;
  }
  var M = "#,##0.00", P = "0.00%";

  function gerarPlanilhaFiscalizacao(p) {
    var r = calcularSalvo(p);
    var wb = XLSX.utils.book_new();
    var periodo = (p.inicio ? dataBR(p.inicio) : "___/___/____") + " a " + (p.fim ? dataBR(p.fim) : "___/___/____");
    var osNum = p.os && p.os.numero ? p.os.numero : "____/" + new Date().getFullYear();
    var nomesFiscais = nomesFiscaisDe(p).join(", ");
    var fonte = fonteDesconto(p) || {};
    var loteNum = p.lote ? p.lote.numero : (p.ata && p.ata.lote);
    var arpNum = p.ata && p.ata.numero ? p.ata.numero : "(sem ata)";
    var fornecedor = p.lote ? p.lote.fornecedor : (p.ata && p.ata.fornecedor) || "";
    var cnpj = p.lote ? p.lote.cnpj : (p.ata && p.ata.cnpj) || "";

    var L2 = [["PLANILHA ORÇAMENTÁRIA — OS nº " + osNum + " — Pedido " + p.numero], ["Lote " + nn(loteNum) + " — " + nomeLote(loteNum) + " · ARP " + arpNum + " · " + fornecedor + " · Desconto do lote " + pct(fonte.desconto)],
      ["Dias de realização informados: " + p.dias + " · Dias para medição: " + r.diasMedicao + " (mínimo 3, TR 7.1.1.1.2.7)"],
      ["Regra de cálculo: " + (r.descontoGrupoII ? "desconto do lote em todos os itens, inclusive no Grupo II (TR 5.6.1.1 e 5.6.1.3)" : "regra anterior — Grupo II sem desconto")], [],
      ["GRUPO I — Unidade de fornecimento por diárias equivalentes (m, m², m³, kit, un etc.)"],
      ["Estrutura", "Seção", "Código", "Descrição", "Und", "Quantidade", "PU referencial c/ BDI", "Desconto", "PU contratado (PC)", "Valor total do item (Q×PC)", "DC (Valor ÷ 100)", "Dias (DE)", "Mob./Desm. (MD)", "Unidades (DE+MD)", "Subtotal (DC × Unidades)"]];
    var iniI = L2.length; var itensFisc = [];
    r.estruturas.forEach(function (e) {
      e.linhas.forEach(function (l) {
        if (!l.calc || l.calc.grupo !== "I") return;
        var n = L2.length + 1; var c = l.calc;
        L2.push([e.estrutura.nome + (e.multiplicador > 1 ? " (×" + e.multiplicador + ")" : ""), l.item.secao || "", l.item.codigo, l.comp.descricao, l.comp.unidade,
          { v: c.quantidade, z: "#,##0.00" }, { v: c.puReferencial, z: M }, { v: c.desconto, z: P }, { v: c.puContratado, f: "ROUND(G" + n + "*(1-H" + n + "),2)", z: M },
          { v: c.valorTotalItem, f: "ROUND(F" + n + "*I" + n + ",2)", z: M }, { v: c.valorTotalItem / 100, f: "J" + n + "/100", z: "#,##0.0000" }, r.diasMedicao, R.mobilizacao + R.desmobilizacao,
          { v: c.unidades, f: "L" + n + "+M" + n }, { v: c.valor, f: "ROUND(K" + n + "*N" + n + ",2)", z: M }]);
        itensFisc.push({ est: e.estrutura.nome, l: l, ref: "'2-Planilha Orçamentária'!O" + n });
      });
    });
    var fimI = L2.length;
    L2.push(["TOTAL GRUPO I", "", "", "", "", "", "", "", "", "", "", "", "", "", { v: r.totalI, f: fimI > iniI ? "SUM(O" + (iniI + 1) + ":O" + fimI + ")" : "0", z: M }]);
    var linTotI = L2.length;
    L2.push([], ["GRUPO II — Unidade de fornecimento por intervalo de tempo (diárias, turnos) — " + (r.descontoGrupoII ? "com o desconto do lote, sem a fórmula 50 + dias + 35 (TR 7.1.1.1.2.11)" : "sem desconto (regra anterior)")], ["Estrutura", "Seção", "Código", "Descrição", "Und", "Quantidade", "Preço referencial", "Desconto", "Preço contratado", "Valor"]);
    var iniII = L2.length;
    r.estruturas.forEach(function (e) {
      e.linhas.forEach(function (l) {
        if (!l.calc || l.calc.grupo !== "II") return;
        var n = L2.length + 1; var c = l.calc;
        L2.push([e.estrutura.nome, l.item.secao || "", l.item.codigo, l.comp.descricao, l.comp.unidade, { v: c.quantidade, z: "#,##0.00" }, { v: c.puReferencial, z: M }, { v: c.desconto, z: P },
          { v: c.puContratado, f: "ROUND(G" + n + "*(1-H" + n + "),2)", z: M }, { v: c.valor, f: "ROUND(F" + n + "*I" + n + ",2)", z: M }]);
        itensFisc.push({ est: e.estrutura.nome, l: l, ref: "'2-Planilha Orçamentária'!J" + n });
      });
    });
    var fimII = L2.length;
    L2.push(["TOTAL GRUPO II", "", "", "", "", "", "", "", "", { v: r.totalII, f: fimII > iniII ? "SUM(J" + (iniII + 1) + ":J" + fimII + ")" : "0", z: M }]);
    var linTotII = L2.length;
    L2.push([], ["TOTAL GRUPOS I + II", "", "", "", "", "", "", "", "", { v: r.total, f: "O" + linTotI + "+J" + linTotII, z: M }]);
    var linTotal = L2.length;
    L2.push([], ["Os preços correspondem aos preços referenciais da Tabela Consolidada SSP/BA, com o desconto registrado aplicado aos itens do Grupo I (metodologia do TR, subitens 7.1.1.1.2.1 a 7.1.1.1.2.11)."],
      [], ["Elaborado por:", p.autorNome || "", "", "Conferido por:"], ["Data:"]);

    var L1 = [["ORDEM DE SERVIÇO Nº " + osNum + (p.os && p.os.data ? " — " + dataBR(p.os.data) : "") + " — Pedido " + p.numero], [],
      ["Ata de Registro de Preços nº", arpNum], ["Contrato nº", p.contrato || ""], ["Lote", nn(loteNum) + " — " + nomeLote(loteNum)], ["Desconto do lote", { v: fonte.desconto || 0, z: P }], [],
      ["1. IDENTIFICAÇÃO DA DEMANDA"], ["Evento/Operação", p.evento], ["Órgão / Unidade requisitante", p.orgao + " / " + p.unidade], ["Município", p.municipio], ["Endereço / Localidade", p.local],
      ["Período do evento", periodo], ["Dias de realização", p.dias], ["Responsável local", p.responsavel], ["Telefone/e-mail", p.contato], [],
      ["2. CONTRATADA"], ["Fornecedor", fornecedor], ["CNPJ", cnpj], ["Preposto", ""], ["Telefone", ""], ["E-mail", ""], [],
      ["3. VALOR"], ["Item", "Tipo de estrutura", "Quantidade", "Valor total (R$)"]];
    r.estruturas.forEach(function (e, i) { L1.push([i + 1, e.estrutura.nome, e.multiplicador, { v: e.subtotal, z: M }]); });
    L1.push(["TOTAL", "", "", { v: r.total, f: "'2-Planilha Orçamentária'!J" + linTotal, z: M }], [],
      ["4. CONTROLE DO SALDO"], ["Valor máximo do contrato", ""], ["Saldo anterior", ""], ["Valor desta OS", { v: r.total, z: M }], ["Saldo posterior", ""], [],
      ["5. RESPONSÁVEIS"], ["Gestor", ""], ["Fiscal técnico", nomesFiscais], ["Fiscal setorial", ""], ["Responsável local", p.responsavel], [],
      ["Documentos integrantes: Planilha Orçamentária; Cronograma de Execução e Layout; Checklist e Registro de Fiscalização; Medição, Aceite e Encerramento."]);

    var L3 = [["CRONOGRAMA DE EXECUÇÃO — OS nº " + osNum], ["Evento", p.evento], ["Local", p.local], [], ["Etapa", "Data inicial", "Data final", "Responsável"],
      ["Mobilização, montagem e instalação", "", "", ""], ["Vistoria (até 2 dias antes do evento)", "", "", ""], ["Evento", p.inicio ? dataBR(p.inicio) : "", p.fim ? dataBR(p.fim) : "", ""],
      ["Desmobilização, desmontagem e desinstalação", "", "", ""], [], ["Condições específicas"], ["Horário autorizado para montagem", ""], ["Horário autorizado para desmontagem", ""],
      ["Restrições de acesso", ""], ["Pontos de energia", ""], ["Condições especiais de segurança", ""], ["Outras condições", ""], [],
      ["Layout/planta: documento, versão e data", ""], ["Documentação técnica: ART/RRT, projeto/memorial, documentação elétrica, certificados, prevenção contra incêndio", ""]];

    var L4 = [["CHECKLIST DE EXECUÇÃO E REGISTRO DE FISCALIZAÇÃO — OS nº " + osNum], ["Data da vistoria:", "", "Fiscal técnico:", nomesFiscais, "Fiscal setorial:"], [],
      ["Estrutura", "Código", "Especificação", "Und", "Qtd. autorizada", "Qtd. instalada", "Conforme (S/N)", "Classe de glosa (b a f)", "% de glosa", "Valor do item (R$)", "Glosa (R$)", "Glosa classe a (R$, manual)", "Observação"]];
    var ini4 = L4.length;
    itensFisc.forEach(function (it) {
      var n = L4.length + 1;
      L4.push([it.est, it.l.item.codigo, it.l.comp.descricao, it.l.comp.unidade, { v: it.l.calc.quantidade, z: "#,##0.00" }, "", "", "",
        { v: 0, f: 'IF(H' + n + '="b",' + R.glosas.b + ',IF(H' + n + '="c",' + R.glosas.c + ',IF(H' + n + '="d",' + R.glosas.d + ',IF(H' + n + '="e",' + R.glosas.e + ',IF(H' + n + '="f",' + R.glosas.f + ',0)))))', z: P },
        { v: it.l.calc.valor, f: it.ref, z: M }, { v: 0, f: "ROUND(J" + n + "*I" + n + ",2)+L" + n, z: M }, "", ""]);
    });
    var fim4 = L4.length;
    L4.push(["TOTAL DE GLOSAS", "", "", "", "", "", "", "", "", "", { v: 0, f: fim4 > ini4 ? "SUM(K" + (ini4 + 1) + ":K" + fim4 + ")" : "0", z: M }]);
    var linGlosa = L4.length;
    L4.push([], ["Classes de glosa (TR 7.1.1.1.2, VI) — sobre o valor do item afetado"], ["a", "Divisória dupla trocada por simples, com autorização: 100% da diferença entre os PUs (lançar em 'Glosa classe a')"],
      ["b", "Divisória dupla trocada por simples, sem autorização: 30%"], ["c", "Falha estética leve: 10%"], ["d", "Falha funcional moderada: 20%"], ["e", "Falha grave: 50%"],
      ["f", "Falha crítica de segurança ou serviço não executado: 100%"], [], ["Condições gerais (marcar S/N)"], ["Estruturas montadas no local correto", ""], ["Quantidades conferidas", ""],
      ["Especificações atendidas", ""], ["Estruturas em condições adequadas de utilização", ""], ["Instalações concluídas", ""], ["Documentação técnica apresentada, quando exigível", ""], ["Cronograma cumprido", ""], [],
      ["Registro de ocorrências"], ["Data/hora", "Ocorrência", "Providência", "Responsável", "Regularização"], [], [], [], [], [],
      ["Registro fotográfico: antes da montagem · durante a montagem · estrutura concluída · durante o evento · não conformidades · desmontagem · local após retirada"]);

    var L5 = [["TERMO DE MEDIÇÃO, RECEBIMENTO E ENCERRAMENTO — OS nº " + osNum], ["Evento", p.evento], ["Período", periodo], [],
      ["Valor autorizado na OS", { v: r.total, f: "'2-Planilha Orçamentária'!J" + linTotal, z: M }], ["Glosas", { v: 0, f: "'4-Checklist'!K" + linGlosa, z: M }],
      ["Valor efetivamente medido", { v: r.total, f: "B5-B6", z: M }], ["Valor autorizado para faturamento", { v: r.total, f: "B7", z: M }], [],
      ["Resultado da execução (marcar)"], ["Executados integralmente", ""], ["Executados parcialmente", ""], ["Não conformidades identificadas", ""], ["Itens não executados", ""], ["Necessidade de glosa", ""], [],
      ["Termo de aceite (marcar)"], ["Recebimento integral e sem ressalvas", ""], ["Recebimento com ressalvas", ""], ["Recebimento parcial", ""], ["Não recebimento", ""], [],
      ["Encerramento financeiro"], ["Valor da OS", { v: r.total, f: "B5", z: M }], ["Valor medido", { v: r.total, f: "B7", z: M }], ["Valor faturado", ""], ["Saldo não utilizado", { v: 0, f: "B24-B25", z: M }], [],
      ["Fiscal técnico", nomesFiscais], ["Fiscal setorial", ""], ["Preposto da CONTRATADA", ""]];

    XLSX.utils.book_append_sheet(wb, montarAba(L1, [34, 48, 14, 18]), "1-OS");
    XLSX.utils.book_append_sheet(wb, montarAba(L2, [26, 22, 15, 60, 6, 11, 13, 9, 13, 15, 12, 8, 10, 11, 15]), "2-Planilha Orçamentária");
    XLSX.utils.book_append_sheet(wb, montarAba(L3, [44, 16, 16, 24]), "3-Cronograma");
    XLSX.utils.book_append_sheet(wb, montarAba(L4, [26, 15, 60, 6, 12, 12, 11, 13, 10, 15, 14, 16, 30]), "4-Checklist");
    XLSX.utils.book_append_sheet(wb, montarAba(L5, [40, 18]), "5-Medição");
    XLSX.writeFile(wb, "FOLIA_" + p.numero + "_fiscalizacao.xlsx");
    toast("Planilha de fiscalização gerada.");
  }

  function gerarConsolidado() {
    var wb = XLSX.utils.book_new();
    var cons = [["CONSOLIDAÇÃO POR LOTE — gerado em " + dataBR(hoje()) + " (pedidos enviados, aprovados, em fiscalização e encerrados)"], [],
      ["Lote", "Descrição do lote", "Ata", "Fornecedor", "CNPJ", "Desconto", "Nº de pedidos", "Grupo I (R$)", "Grupo II (R$)", "Total a sacar (R$)", "Valor registrado do lote (R$)", "Saldo (R$)"]];
    consolidar().forEach(function (g) {
      var lc = g.lote ? acharLote(g.lote.id) : null; var vf = valorFinalLote(lc); var at = lc ? ataDoLote(lc.id) : null; var n = cons.length + 1;
      var base = lc || g.lote || g.legado || {};
      cons.push([g.lote ? g.lote.numero : "—", g.lote ? g.lote.nome : "Pedidos anteriores aos lotes", at ? at.numero : Object.keys(g.atas).join(", "), base.fornecedor || "", base.cnpj || "",
        { v: base.desconto || 0, z: P }, g.n, { v: g.I, z: M }, { v: g.II, z: M }, { v: g.total, z: M }, vf === null ? "" : { v: vf, z: M }, vf === null ? "" : { v: vf - g.total, f: "K" + n + "-J" + n, z: M }]);
    });
    var peds = [["Pedido", "Situação", "OS", "Órgão", "Unidade", "Autor", "Evento", "Município", "Início", "Fim", "Dias", "Lote", "Ata", "Fornecedor", "Desconto", "Grupo I", "Grupo II", "Total", "Regra de cálculo"]];
    var itens = [["Pedido", "Situação", "Órgão", "Evento", "Lote", "Ata", "Estrutura", "Código", "Descrição", "Und", "Tipo", "Quantidade", "PU ref.", "Desconto", "PU contratado", "Unidades", "Valor (R$)"]];
    pedidos.forEach(function (p) {
      var r = calcularSalvo(p); var f = fonteDesconto(p) || {};
      var lt = p.lote ? p.lote.numero : (p.ata && p.ata.lote); var arp = p.ata && p.ata.numero || "";
      peds.push([p.numero, STATUS[p.status], p.os && p.os.numero || "", p.orgao, p.unidade, p.autorNome || "", p.evento, p.municipio, dataBR(p.inicio), dataBR(p.fim), p.dias, lt, arp, f.fornecedor || "",
        { v: f.desconto || 0, z: P }, { v: r.totalI, z: M }, { v: r.totalII, z: M }, { v: r.total, z: M }, r.descontoGrupoII ? "TR (desconto em todos os itens)" : "Anterior (Grupo II sem desconto)"]);
      r.estruturas.forEach(function (e) {
        e.linhas.forEach(function (l) {
          if (!l.calc) return;
          itens.push([p.numero, STATUS[p.status], p.orgao, p.evento, lt, arp, e.estrutura.nome, l.item.codigo, l.comp.descricao, l.comp.unidade, l.calc.grupo,
            { v: l.calc.quantidade, z: "#,##0.00" }, { v: l.calc.puReferencial, z: M }, { v: l.calc.desconto || 0, z: P }, { v: l.calc.puContratado || 0, z: M }, l.calc.unidades || "", { v: l.calc.valor, z: M }]);
        });
      });
    });
    XLSX.utils.book_append_sheet(wb, montarAba(cons, [6, 40, 12, 30, 20, 10, 10, 15, 15, 17, 20, 15]), "Consolidado por Lote");
    XLSX.utils.book_append_sheet(wb, montarAba(peds, [18, 18, 12, 8, 16, 22, 26, 14, 11, 11, 6, 6, 12, 28, 10, 14, 14, 14, 30]), "Pedidos");
    XLSX.utils.book_append_sheet(wb, montarAba(itens, [18, 16, 8, 22, 6, 12, 22, 15, 60, 6, 6, 11, 12, 9, 12, 9, 14]), "Itens");
    XLSX.writeFile(wb, "FOLIA_consolidado_" + hoje() + ".xlsx");
    toast("Consolidado gerado.");
  }
})();
