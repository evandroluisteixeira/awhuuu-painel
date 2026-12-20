/* Painel do AWHUUU, fase 1: visão geral, fila de publicação com controle, mapa dos robôs.
   Lê e grava direto no GitHub. Toda mudança vira um commit e pode ser desfeita. */
(function () {
  "use strict";
  const C = window.PAINEL, GH = window.GH;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ARQ_CONTROLE = "src/_data/controle.json";
  const FOLGA_MIN = 15;

  const S = {
    filaCrua: [], estado: {}, controle: { comandos: {}, historico: [] }, robos: [], prazos: [],
    erros: [], usuario: sessionStorage.getItem("awhuuu-painel-usuario") || "",
    redes: new Set(Object.keys(C.redes)), mostrarParados: true, dias: 14, carregado: false
  };

  /* ---------- datas, sempre no horário de Brasília ---------- */
  const fmt = (o) => new Intl.DateTimeFormat("pt-BR", { timeZone: C.fuso, ...o });
  const fDiaSem = fmt({ weekday: "short" }), fDM = fmt({ day: "2-digit", month: "2-digit" }), fHora = fmt({ hour: "2-digit", minute: "2-digit", hour12: false });
  const fChave = fmt({ year: "numeric", month: "2-digit", day: "2-digit" });
  const chaveDia = (d) => { const [dd, mm, aa] = fChave.format(d).split("/"); return `${aa}-${mm}-${dd}`; };
  const hojeChave = () => chaveDia(new Date());
  const somaDias = (chave, n) => { const d = new Date(chave + "T12:00:00-03:00"); d.setUTCDate(d.getUTCDate() + n); return chaveDia(d); };
  const rotuloDia = (chave) => { const d = new Date(chave + "T12:00:00-03:00"); return `${fDiaSem.format(d).replace(".", "")} ${fDM.format(d)}`; };
  const hora = (iso) => fHora.format(new Date(iso));
  const local16 = (iso) => { const d = new Date(iso); return `${chaveDia(d)}T${fHora.format(d)}`; };   // "2026-12-14T12:00" em Brasília
  const deLocal = (l16) => l16.slice(0, 16) + ":00-03:00";
  const quandoCurto = (iso) => `${rotuloDia(chaveDia(new Date(iso)))} ${hora(iso)}`;
  const agoraISO = () => local16(new Date().toISOString());
  const haQuanto = (iso) => {
    const min = Math.round((Date.now() - new Date(iso)) / 60000);
    if (min < 60) return `há ${Math.max(min, 0)} min`;
    if (min < 48 * 60) return `há ${Math.round(min / 60)} h`;
    return `há ${Math.round(min / 1440)} dias`;
  };

  /* ---------- avisos ---------- */
  function avisar(texto, tipo = "") {
    const a = $("#aviso"); a.className = "aviso " + tipo; a.textContent = texto; a.hidden = !texto;
    if (tipo === "ok") setTimeout(() => { if (a.textContent === texto) a.hidden = true; }, 9000);
  }
  function confirmar(titulo, texto, botao = "Confirmar") {
    const d = $("#dlg-confirma"); $("#conf-titulo").textContent = titulo; $("#conf-texto").textContent = texto; $("#conf-sim").textContent = botao;
    d.returnValue = ""; d.showModal();
    return new Promise((ok) => d.addEventListener("close", () => ok(d.returnValue === "sim"), { once: true }));
  }
  const podeMudar = () => GH.Chave.aberta();

  /* ---------- fila: aplica os comandos do painel por cima do que o robô gerou ---------- */
  function efetivo(p) {
    const baseQ = p.original?.quando ?? p.quando, baseT = p.original?.texto ?? p.texto ?? "";
    const cmd = S.controle.comandos[p.id];
    const e = { ...p, quando: baseQ, texto: baseT, controle: null, original: null, cmd };
    if (cmd) {
      e.controle = cmd.acao;
      if (cmd.acao === "mudar") {
        if (cmd.quando) e.quando = deLocal(cmd.quando);
        if (typeof cmd.texto === "string" && cmd.texto.trim()) e.texto = cmd.texto;
        e.original = { quando: baseQ, texto: baseT };
      }
      e.aplicado = p.controle === cmd.acao && (cmd.acao !== "mudar" || (p.quando.slice(0, 16) === e.quando.slice(0, 16) && (p.texto ?? "") === e.texto));
    }
    const est = S.estado[p.id] || {};
    const passou = new Date(e.quando) < new Date();
    if (e.controle === "cancelar") e.sit = "cancelado";
    else if (e.controle === "pausar") e.sit = "pausado";
    else if (est.situacao === "no_buffer") e.sit = passou ? "saiu" : "no Buffer";
    else if (est.situacao === "perdido" || (passou && !est.situacao)) e.sit = "perdido";
    else if (est.situacao === "erro") e.sit = "erro";
    else e.sit = "na fila";
    e.dia = chaveDia(new Date(e.quando));
    e.passou = passou;
    e.ativo = !["cancelado", "pausado"].includes(e.sit);
    return e;
  }
  const filaEfetiva = () => S.filaCrua.map(efetivo).sort((a, b) => a.quando.localeCompare(b.quando) || a.rede.localeCompare(b.rede));
  const rotuloPost = (p) => {
    const [tipo, nome] = p.id.split(":");
    const t = { materia: "Matéria", achado: "Achado", avulso: "Avulso" }[tipo] || tipo;
    const resumo = (p.titulo || p.texto || "").split("\n")[0].slice(0, 80);
    return { tipo: t, nome: resumo || nome || p.id, formato: p.tipo || "post" };
  };

  /* ---------- gravação do controle.json (um commit por ação) ---------- */
  async function gravarComandos(mudancas, descricao) {
    if (!podeMudar()) { avisar("Entre com a chave para mudar a fila.", "erro"); return false; }
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const { sha, texto } = await GH.comSha("site", ARQ_CONTROLE);
      const obj = texto ? JSON.parse(texto) : {};
      obj._leia = "Comandos do painel de controle (painel/ no awhuuu-cerebro). O robô scripts/fila_buffer.py aplica a cada rodada: pausar, cancelar ou mudar (hora e legenda). Tirar um comando desfaz.";
      obj.comandos = obj.comandos || {}; obj.historico = obj.historico || [];
      const em = agoraISO();
      for (const { id, cmd } of mudancas) {
        if (cmd) obj.comandos[id] = { ...cmd, por: S.usuario || "painel", em };
        else delete obj.comandos[id];
      }
      obj.historico.unshift({ em, por: S.usuario || "painel", ids: mudancas.map((m) => m.id), acao: descricao });
      obj.historico = obj.historico.slice(0, 80);
      try {
        await GH.gravar("site", ARQ_CONTROLE, JSON.stringify(obj, null, 1) + "\n", sha, "Painel: " + descricao);
        S.controle = obj;
        avisar("Salvo. O robô de publicação aplica na próxima rodada, em alguns minutos. Dá para desfazer na lista de mudanças.", "ok");
        desenhar();
        return true;
      } catch (e) {
        if (e.status === 409 || e.status === 422) continue;
        avisar("Não salvei: " + e.message, "erro"); return false;
      }
    }
    avisar("Não salvei: o arquivo mudou várias vezes seguidas. Atualize e tente de novo.", "erro");
    return false;
  }
  function cmdMudar(p, novo) {   // novo = {quando?: "AAAA-MM-DDTHH:MM", texto?}
    const base = p.original || { quando: p.quando, texto: p.texto };
    const atual = p.cmd?.acao === "mudar" ? p.cmd : {};
    const c = { acao: "mudar" };
    const q = novo.quando ?? atual.quando; const t = novo.texto ?? atual.texto;
    if (q && q !== local16(base.quando)) c.quando = q;
    if (typeof t === "string" && t.trim() && t !== base.texto) c.texto = t;
    return c.quando || c.texto ? c : null;   // igual ao original = sem comando
  }
  const cedoDemais = (l16) => new Date(deLocal(l16)) < new Date(Date.now() + FOLGA_MIN * 60000);

  /* ---------- carregar dados ---------- */
  async function carregar() {
    $("#btn-atualizar").disabled = true; S.erros = [];
    const tarefa = async (nome, fn) => { try { await fn(); } catch (e) { S.erros.push(`${nome}: ${e.message}`); } };
    await Promise.all([
      tarefa("Fila", async () => { S.filaCrua = (await GH.json("site", "src/_data/fila.json")).posts || []; }),
      tarefa("Estado da fila", async () => { S.estado = (await GH.json("site", "src/_data/fila_estado.json")).itens || {}; }),
      tarefa("Controle", async () => { const r = await GH.comSha("site", ARQ_CONTROLE); S.controle = r.texto ? JSON.parse(r.texto) : {}; S.controle.comandos ||= {}; S.controle.historico ||= []; }),
      tarefa("Robôs", carregarRobos),
      tarefa("Quadro de produção", async () => { if (window.PainelProducao) { await window.PainelProducao.carregar(); S.prazos = GH.Chave.aberta() ? window.PainelProducao.prazos() : null; } }),
      tarefa("Sala de reunião", async () => { if (window.PainelSala) await window.PainelSala.carregar(); }),
      tarefa("Vendas e jogos", async () => { if (window.PainelNegocio) await window.PainelNegocio.carregar(); })
    ]);
    S.carregado = true;
    $("#btn-atualizar").disabled = false;
    if (S.erros.length) avisar("Algumas partes não carregaram. " + S.erros.join(" | "), "erro");
    desenhar();
  }

  async function carregarRobos() {
    const fluxos = {};
    for (const repo of ["site", "cerebro"]) {
      if (repo === "cerebro" && !GH.Chave.aberta()) continue;
      try { (await GH.fluxos(repo)).workflows.forEach((w) => { fluxos[repo + ":" + w.path.split("/").pop()] = w; }); } catch (_) { /* segue sem o estado */ }
    }
    S.robos = await Promise.all(C.mapa.robos.map(async (r) => {
      const o = { ...r, fluxo: fluxos[r.repo + ":" + r.arquivo], rodadas: [] };
      if (r.repo === "cerebro" && !GH.Chave.aberta()) { o.sit = "nada"; o.rotulo = "precisa da chave"; return o; }
      try { o.rodadas = (await GH.rodadasDe(r.repo, r.arquivo, 10)).workflow_runs || []; } catch (e) { o.erro = e.message; }
      return situacaoRobo(o);
    }));
  }
  function situacaoRobo(o) {
    const u = o.rodadas[0];
    if (o.fluxo && o.fluxo.state !== "active") { o.sit = "pausado"; o.rotulo = "pausado"; }
    else if (!u) { o.sit = "nada"; o.rotulo = o.erro ? "não li" : "sem rodadas"; }
    else if (u.status !== "completed") { o.sit = "rodando"; o.rotulo = "rodando agora"; }
    else if (["failure", "timed_out", "startup_failure"].includes(u.conclusion)) { o.sit = "falha"; o.rotulo = "falhou"; }
    else if (u.conclusion === "success" && o.horas_max && (Date.now() - new Date(u.updated_at)) / 36e5 > o.horas_max) { o.sit = "atraso"; o.rotulo = "atrasado"; }
    else if (u.conclusion === "success") { o.sit = "ok"; o.rotulo = "ok"; }
    else { o.sit = "nada"; o.rotulo = u.conclusion === "cancelled" ? "cancelada" : (u.conclusion || "?"); }
    o.ultima = u ? u.updated_at : null;
    return o;
  }

  async function carregarPrazos() {
    if (!GH.Chave.aberta()) { S.prazos = null; return; }
    const md = await GH.texto("cerebro", "docs/PAINEL-PRODUCAO.md");
    const hoje = hojeChave(), lista = [];
    for (const l of md.split("\n")) {
      if (!l.startsWith("|")) continue;
      const c = l.trim().replace(/^\||\|$/g, "").split("|").map((x) => x.trim());
      if (c.length < 8 || c[0] === "Item" || /^-+$/.test(c[0])) continue;
      const m = c[4].match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (!m) continue;
      const dia = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
      if (/^(Conclu|Feito)/i.test(c[2]) || dia < somaDias(hoje, -3)) continue;
      const limpa = (s) => s.replace(/\*\*|`|\[|\]\([^)]*\)/g, "").replace(/<br>/g, " ");
      lista.push({ dia, item: limpa(c[0]).slice(0, 110), status: limpa(c[2]).slice(0, 40), quem: limpa(c[3]).slice(0, 40), prazo: limpa(c[4]).slice(0, 40) });
    }
    S.prazos = lista.sort((a, b) => a.dia.localeCompare(b.dia));
  }

  /* ---------- desenho geral ---------- */
  function desenhar() {
    if (!S.carregado) return;
    const aberta = GH.Chave.aberta();
    $("#modo").textContent = aberta ? `com a chave${S.usuario ? " de " + S.usuario : ""}` : "só leitura";
    $("#btn-chave").textContent = aberta ? "Trancar" : "Entrar com a chave";
    desenharGeral(); desenharFila(); desenharRobos();
    if (window.PainelNegocio) window.PainelNegocio.desenhar();
    if (window.PainelProducao) window.PainelProducao.desenhar();
    if (window.PainelSala) window.PainelSala.desenhar();
  }

  /* ---------- visão geral: blocos que ele reordena e esconde ---------- */
  const BLOCOS = {
    numeros: { titulo: "Números de agora", largo: true, fn: blocoNumeros },
    faixa: { titulo: "Posts nos próximos dias", largo: true, fn: (el) => graficoDias(el, filaEfetiva(), C.diasFaixa) },
    proximos: { titulo: "Próximos posts", fn: blocoProximos },
    prazos: { titulo: "Prazos da produção", fn: blocoPrazos },
    robos: { titulo: "Robôs", fn: blocoRobos },
    mudancas: { titulo: "Mudanças pelo painel", fn: (el) => listaMudancas(el, 8) },
    negocio: { titulo: "Vendas, visitas e jogos", fn: (el) => window.PainelNegocio ? window.PainelNegocio.resumo(el, () => abrirAba("negocio")) : null }
  };
  const layout = () => {
    const g = JSON.parse(localStorage.getItem("awhuuu-painel-blocos") || "null") || {};
    const ordem = (g.ordem || C.blocosPadrao).filter((b) => BLOCOS[b]);
    Object.keys(BLOCOS).forEach((b) => { if (!ordem.includes(b)) ordem.push(b); });
    return { ordem, escondidos: g.escondidos || [] };
  };
  const salvarLayout = (l) => localStorage.setItem("awhuuu-painel-blocos", JSON.stringify(l));

  function desenharGeral() {
    const l = layout(), raiz = $("#blocos"); raiz.innerHTML = "";
    const visiveis = l.ordem.filter((b) => !l.escondidos.includes(b));
    visiveis.forEach((b, i) => {
      const def = BLOCOS[b], card = document.createElement("div");
      card.className = "cartao" + (def.largo ? " largo" : ""); card.draggable = true; card.dataset.bloco = b;
      card.innerHTML = `<div class="cab"><h2>${esc(def.titulo)}</h2><div class="ctl">
        <button data-mv="-1" aria-label="Subir ${esc(def.titulo)}" ${i === 0 ? "disabled" : ""}>↑</button>
        <button data-mv="1" aria-label="Descer ${esc(def.titulo)}" ${i === visiveis.length - 1 ? "disabled" : ""}>↓</button>
        <button data-esc aria-label="Esconder ${esc(def.titulo)}">Esconder</button></div></div><div class="corpo"></div>`;
      def.fn($(".corpo", card));
      card.addEventListener("click", (ev) => {
        const t = ev.target.closest("button"); if (!t || !t.closest(".ctl")) return;
        const L = layout();
        if (t.dataset.esc !== undefined) L.escondidos.push(b);
        else {
          const vis = L.ordem.filter((x) => !L.escondidos.includes(x)), j = vis.indexOf(b), k = j + Number(t.dataset.mv);
          const a = L.ordem.indexOf(vis[j]), z = L.ordem.indexOf(vis[k]); [L.ordem[a], L.ordem[z]] = [L.ordem[z], L.ordem[a]];
        }
        salvarLayout(L); desenharGeral();
      });
      card.addEventListener("dragstart", (ev) => { if (ev.target !== card) return; ev.dataTransfer.setData("text/bloco", b); });
      card.addEventListener("dragover", (ev) => { if (ev.dataTransfer.types.includes("text/bloco")) ev.preventDefault(); });
      card.addEventListener("drop", (ev) => {
        const de = ev.dataTransfer.getData("text/bloco"); if (!de || de === b) return; ev.preventDefault();
        const L = layout(); L.ordem.splice(L.ordem.indexOf(de), 1); L.ordem.splice(L.ordem.indexOf(b), 0, de); salvarLayout(L); desenharGeral();
      });
      raiz.appendChild(card);
    });
    const esc_ = $("#escondidos"); esc_.innerHTML = "";
    if (l.escondidos.length) {
      esc_.className = "chips"; esc_.insertAdjacentHTML("beforeend", `<span class="dica">Escondidos:</span>`);
      l.escondidos.forEach((b) => {
        const bt = document.createElement("button"); bt.className = "chip"; bt.textContent = "Mostrar " + BLOCOS[b].titulo;
        bt.onclick = () => { const L = layout(); L.escondidos = L.escondidos.filter((x) => x !== b); salvarLayout(L); desenharGeral(); };
        esc_.appendChild(bt);
      });
    }
  }

  function blocoNumeros(el) {
    const f = filaEfetiva(), agora = new Date(), em7 = new Date(Date.now() + 7 * 864e5), ha14 = new Date(Date.now() - 14 * 864e5);
    const prox7 = f.filter((p) => p.ativo && !p.passou && new Date(p.quando) < em7).length;
    const noBuffer = f.filter((p) => p.sit === "no Buffer").length;
    const parados = f.filter((p) => !p.ativo && new Date(p.quando) > agora).length;
    const perdidos = f.filter((p) => p.sit === "perdido" && new Date(p.quando) > ha14).length;
    const probl = S.robos.filter((r) => ["falha", "atraso"].includes(r.sit)).length;
    const prazos7 = S.prazos ? S.prazos.filter((p) => p.dia >= hojeChave() && p.dia <= somaDias(hojeChave(), 7)).length : "–";
    const n = [[prox7, "posts nos próximos 7 dias", "fila"], [noBuffer, "já no Buffer", "fila"], [parados, "parados pelo painel", "fila"],
      [perdidos, "perdidos em 14 dias", "fila"], [probl, "robôs com problema", "robos"], [prazos7, "prazos nos próximos 7 dias", null]];
    el.innerHTML = `<div class="numeros">${n.map(([v, t, aba]) => `<div class="numero${aba ? " clica" : ""}" ${aba ? `data-ir="${aba}" tabindex="0" role="button"` : ""}><b>${esc(v)}</b><span>${esc(t)}</span></div>`).join("")}</div>`;
    el.querySelectorAll("[data-ir]").forEach((x) => x.addEventListener("click", () => abrirAba(x.dataset.ir)));
  }

  function blocoProximos(el) {
    const f = filaEfetiva().filter((p) => !p.passou && S.redes.has(p.rede)).slice(0, 8);
    if (!f.length) { el.innerHTML = `<p class="vazio">Nada na fila.</p>`; return; }
    el.innerHTML = `<ul class="lista">${f.map((p) => { const r = rotuloPost(p); return `<li data-id="${esc(p.id)}" tabindex="0" role="button">
      <span class="quando">${esc(quandoCurto(p.quando))}</span><span class="resto"><span class="mk ${C.redes[p.rede]?.classe || ""}"></span>${esc(C.redes[p.rede]?.nome || p.rede)} · ${esc(r.tipo)} ${p.sit !== "no Buffer" && p.sit !== "na fila" ? `<b>${esc(p.sit)}</b>` : ""}<small>${esc(r.nome)}</small></span></li>`; }).join("")}</ul>`;
    el.querySelectorAll("li[data-id]").forEach((li) => li.addEventListener("click", () => abrirPost(li.dataset.id)));
  }

  function blocoPrazos(el) {
    if (S.prazos === null) { el.innerHTML = `<p class="vazio">Os prazos vêm do quadro de produção, no repositório privado. Entre com a chave para ver.</p>`; return; }
    if (!S.prazos.length) { el.innerHTML = `<p class="vazio">Nenhuma peça com prazo em aberto.</p>`; return; }
    const hoje = hojeChave();
    el.innerHTML = `<ul class="lista">${S.prazos.slice(0, 9).map((p) => `<li><span class="quando">${esc(rotuloDia(p.dia))}${p.dia < hoje ? "<br><small class='erro'>passou</small>" : ""}</span>
      <span class="resto">${esc(p.item)}<small>${esc(p.status)} · ${esc(p.quem)}</small></span></li>`).join("")}</ul>`;
  }

  const etiqueta = (r) => `<span class="estado e-${r.sit}"><i></i>${esc(r.rotulo)}</span>`;
  function blocoRobos(el) {
    const ordem = { falha: 0, atraso: 1, rodando: 2, pausado: 3, nada: 4, ok: 5 };
    const rs = [...S.robos].sort((a, b) => ordem[a.sit] - ordem[b.sit]);
    el.innerHTML = `<ul class="lista">${rs.map((r) => `<li data-robo="${esc(r.arquivo)}" tabindex="0" role="button"><span class="resto">${esc(r.nome)}<small>${r.ultima ? "última rodada " + esc(haQuanto(r.ultima)) : ""}</small></span>${etiqueta(r)}</li>`).join("")}</ul>`;
    el.querySelectorAll("li[data-robo]").forEach((li) => li.addEventListener("click", () => abrirRobo(li.dataset.robo)));
  }

  function listaMudancas(el, limite) {
    const cmds = Object.entries(S.controle.comandos || {});
    const fila = Object.fromEntries(filaEfetiva().map((p) => [p.id, p]));
    const nome = { pausar: "pausado", cancelar: "cancelado", mudar: "mudado" };
    let html = "";
    if (cmds.length) {
      html += `<ul class="lista">${cmds.slice(0, limite || 999).map(([id, c]) => {
        const p = fila[id]; const r = p ? rotuloPost(p) : { tipo: "", nome: id };
        const det = c.acao === "mudar" ? [c.quando ? "nova hora " + quandoCurto(deLocal(c.quando)) : "", c.texto ? "legenda nova" : ""].filter(Boolean).join(", ") : "";
        return `<li><span class="quando">${esc(nome[c.acao])}</span><span class="resto">${esc(p ? C.redes[p.rede]?.nome + " · " : "")}${esc(r.nome)}
          <small>${esc(det)}${det ? " · " : ""}${p?.aplicado ? "o robô já aplicou" : "esperando o robô"} · ${esc(c.por || "")} ${c.em ? esc(quandoCurto(deLocal(c.em))) : ""}</small></span>
          <button class="sec" data-desfaz="${esc(id)}" ${podeMudar() ? "" : "disabled"}>Desfazer</button></li>`;
      }).join("")}</ul>`;
    } else html += `<p class="vazio">Nenhuma mudança ativa. Tudo sai como os robôs montaram.</p>`;
    const h = (S.controle.historico || []).slice(0, limite ? 4 : 30);
    if (h.length) html += `<p class="dica">Últimas ações: ${h.map((x) => esc(`${quandoCurto(deLocal(x.em))} ${x.acao}`)).join(" · ")}</p>`;
    el.innerHTML = html;
    el.querySelectorAll("[data-desfaz]").forEach((b) => b.addEventListener("click", async () => {
      const id = b.dataset.desfaz, p = fila[id];
      if (await confirmar("Desfazer a mudança?", `O post volta a sair como o robô montou${p ? ": " + quandoCurto(p.original?.quando || p.quando) : ""}.`, "Desfazer"))
        gravarComandos([{ id, cmd: null }], `desfazer ${id}`);
    }));
  }

  /* ---------- gráfico: posts por dia, empilhado por rede ---------- */
  function graficoDias(el, fila, dias) {
    const ini = hojeChave(), ks = Array.from({ length: dias }, (_, i) => somaDias(ini, i));
    const redes = Object.keys(C.redes).filter((r) => S.redes.has(r));
    const cont = Object.fromEntries(ks.map((k) => [k, Object.fromEntries([...redes, "parado"].map((r) => [r, 0]))]));
    for (const p of fila) {
      if (!cont[p.dia] || !S.redes.has(p.rede)) continue;
      if (!p.ativo) { if (S.mostrarParados) cont[p.dia].parado++; } else cont[p.dia][p.rede]++;
    }
    const series = [...redes, ...(S.mostrarParados ? ["parado"] : [])];
    const max = Math.max(1, ...ks.map((k) => series.reduce((s, r) => s + cont[k][r], 0)));
    const W = Math.max(560, el.clientWidth || 800), H = 210, m = { t: 22, r: 8, b: 34, l: 28 };
    const bw = (W - m.l - m.r) / dias, bar = Math.min(34, bw * 0.62), y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
    const passo = max <= 5 ? 1 : max <= 12 ? 2 : 5;
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Posts por dia nos próximos ${dias} dias, por rede">`;
    for (let v = passo; v <= max; v += passo) svg += `<line class="grade" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    svg += `<line class="eixo" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}"/>`;
    ks.forEach((k, i) => {
      const x = m.l + i * bw + (bw - bar) / 2; let acc = 0; const tot = series.reduce((s, r) => s + cont[k][r], 0);
      const visiveis = series.filter((r) => cont[k][r] > 0);
      visiveis.forEach((r, j) => {
        const v = cont[k][r], y0 = y(acc), y1 = y(acc + v), topo = j === visiveis.length - 1;
        const h = Math.max(0, y0 - y1 - (topo ? 0 : 2));
        const cls = r === "parado" ? "" : C.redes[r].classe;
        const fill = r === "parado" ? ` style="fill:var(--neutro)"` : "";
        if (topo && h > 4) svg += `<path class="${cls}"${fill} d="M${x},${y0} V${y1 + 4} Q${x},${y1} ${x + 4},${y1} H${x + bar - 4} Q${x + bar},${y1} ${x + bar},${y1 + 4} V${y0} Z"/>`;
        else svg += `<rect class="${cls}"${fill} x="${x}" y="${y0 - h}" width="${bar}" height="${h}"/>`;
        acc += v;
      });
      if (tot) svg += `<text x="${x + bar / 2}" y="${y(tot) - 5}" text-anchor="middle">${tot}</text>`;
      const d = new Date(k + "T12:00:00-03:00");
      svg += `<text x="${x + bar / 2}" y="${H - m.b + 14}" text-anchor="middle">${esc(fDiaSem.format(d).replace(".", "").slice(0, 3))}</text><text x="${x + bar / 2}" y="${H - m.b + 27}" text-anchor="middle">${esc(fDM.format(d))}</text>`;
      svg += `<rect class="alvo" data-dia="${k}" x="${m.l + i * bw}" y="${m.t}" width="${bw}" height="${H - m.t}"/>`;
    });
    svg += `</svg>`;
    const leg = series.map((r) => `<span><span class="mk ${r === "parado" ? "" : C.redes[r].classe}"${r === "parado" ? ' style="background:var(--neutro)"' : ""}></span>${esc(r === "parado" ? "Pausado ou cancelado" : C.redes[r].nome)}</span>`).join("");
    el.innerHTML = `<div class="legenda">${leg}</div>` + svg;
    el.querySelectorAll(".alvo").forEach((a) => {
      const k = a.dataset.dia;
      a.addEventListener("mousemove", (ev) => dica(ev, `<b>${esc(rotuloDia(k))}</b><br>${series.map((r) => `${esc(r === "parado" ? "Parados" : C.redes[r].nome)}: ${cont[k][r]}`).join("<br>")}<br><small>Clique para ver no calendário</small>`));
      a.addEventListener("mouseleave", () => dica());
      a.addEventListener("click", () => { abrirAba("fila"); setTimeout(() => document.getElementById("dia-" + k)?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" }), 60); });
    });
  }
  function dica(ev, html) {
    const d = $("#dica"); if (!ev) { d.hidden = true; return; }
    d.innerHTML = html; d.hidden = false;
    const x = Math.min(ev.clientX + 14, innerWidth - d.offsetWidth - 8), y = Math.max(8, ev.clientY - d.offsetHeight - 10);
    d.style.left = x + "px"; d.style.top = y + "px";
  }

  /* ---------- fila de publicação ---------- */
  function desenharFila() {
    const filtros = $("#filtros-fila");
    filtros.innerHTML = `<div class="chips">${Object.entries(C.redes).map(([k, r]) => `<button class="chip" data-rede="${k}" aria-pressed="${S.redes.has(k)}"><span class="mk ${r.classe}"></span>${esc(r.nome)}</button>`).join("")}
      <button class="chip" data-parados aria-pressed="${S.mostrarParados}">Mostrar parados</button>
      ${[7, 14, 30, 45].map((d) => `<button class="chip" data-dias="${d}" aria-pressed="${S.dias === d}">${d} dias</button>`).join("")}</div>
      <button id="btn-aplicar" ${podeMudar() ? "" : "disabled"}>Aplicar agora</button>`;
    filtros.querySelectorAll("[data-rede]").forEach((b) => b.onclick = () => { S.redes.has(b.dataset.rede) ? S.redes.delete(b.dataset.rede) : S.redes.add(b.dataset.rede); desenhar(); });
    filtros.querySelector("[data-parados]").onclick = () => { S.mostrarParados = !S.mostrarParados; desenhar(); };
    filtros.querySelectorAll("[data-dias]").forEach((b) => b.onclick = () => { S.dias = Number(b.dataset.dias); desenharFila(); });
    $("#btn-aplicar").onclick = aplicarAgora;

    const f = filaEfetiva(), hoje = hojeChave(), fim = somaDias(hoje, S.dias - 1);
    const vis = f.filter((p) => S.redes.has(p.rede) && p.dia >= hoje && p.dia <= fim && (S.mostrarParados || p.ativo));
    $("#fila-resumo").textContent = `${vis.filter((p) => p.ativo).length} posts ativos em ${S.dias} dias, ${vis.filter((p) => p.sit === "no Buffer").length} já no Buffer.`;
    graficoDias($("#grafico-fila"), f, S.dias);

    const cal = $("#calendario"); cal.innerHTML = "";
    for (let i = 0; i < S.dias; i++) {
      const k = somaDias(hoje, i), col = document.createElement("div");
      col.className = "dia" + (i === 0 ? " hoje" : ""); col.id = "dia-" + k; col.dataset.dia = k;
      const posts = vis.filter((p) => p.dia === k);
      col.innerHTML = `<h3>${esc(rotuloDia(k))}${i === 0 ? " (hoje)" : ""} · ${posts.filter((p) => p.ativo).length}</h3>` + posts.map(htmlPost).join("");
      col.addEventListener("dragover", (ev) => { if (!podeMudar()) return; ev.preventDefault(); col.classList.add("sobre"); });
      col.addEventListener("dragleave", () => col.classList.remove("sobre"));
      col.addEventListener("drop", (ev) => { col.classList.remove("sobre"); const id = ev.dataTransfer.getData("text/post"); const alvo = ev.target.closest(".post"); if (!id) return; ev.preventDefault();
        if (alvo && alvo.dataset.id !== id) trocar(id, alvo.dataset.id); else moverParaDia(id, k); });
      cal.appendChild(col);
    }
    cal.querySelectorAll(".post").forEach((el) => {
      el.addEventListener("click", () => abrirPost(el.dataset.id));
      el.addEventListener("keydown", (ev) => { if (ev.key === "Enter") abrirPost(el.dataset.id); });
      el.addEventListener("dragstart", (ev) => { ev.dataTransfer.setData("text/post", el.dataset.id); });
      el.addEventListener("dragover", () => el.classList.add("sobre"));
      el.addEventListener("dragleave", () => el.classList.remove("sobre"));
      el.addEventListener("drop", () => el.classList.remove("sobre"));
    });
    listaMudancas($("#mudancas"));
  }
  function htmlPost(p) {
    const r = rotuloPost(p), movivel = podeMudar() && !p.passou;
    const tags = [];
    if (p.sit === "no Buffer") tags.push("no Buffer");
    if (p.sit === "pausado" || p.sit === "cancelado" || p.sit === "perdido" || p.sit === "erro") tags.push(p.sit);
    if (p.controle === "mudar") tags.push("mudado");
    const avisoT = (S.filaCrua.find((x) => x.id === p.id) || {}).controle_aviso;
    return `<div class="post r-${esc(p.rede)} c-${esc(p.controle || "")}" data-id="${esc(p.id)}" tabindex="0" draggable="${movivel}" title="${esc(C.redes[p.rede]?.nome)} · ${esc(r.formato)}">
      <span class="h">${esc(hora(p.quando))}</span> <span>${esc(C.redes[p.rede]?.nome || p.rede)} ${esc(r.formato !== "post" ? r.formato : "")}</span>${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}${avisoT ? `<span class="tag aviso-t">aviso</span>` : ""}
      <div class="t">${esc(r.tipo)}: ${esc(r.nome)}</div></div>`;
  }
  async function moverParaDia(id, dia) {
    const p = filaEfetiva().find((x) => x.id === id); if (!p || p.dia === dia) return;
    const novo = `${dia}T${hora(p.quando)}`;
    if (cedoDemais(novo)) { avisar("Esse horário já passou ou está perto demais. Escolha um dia à frente.", "erro"); return; }
    if (await confirmar("Mudar o dia do post?", `${C.redes[p.rede].nome}: ${rotuloPost(p).nome}\nDe ${quandoCurto(p.quando)} para ${quandoCurto(deLocal(novo))}.`, "Mudar"))
      gravarComandos([{ id, cmd: cmdMudar(p, { quando: novo }) }], `mudar ${id} para ${novo}`);
  }
  async function trocar(idA, idB) {
    const f = filaEfetiva(), a = f.find((x) => x.id === idA), b = f.find((x) => x.id === idB); if (!a || !b) return;
    if (b.passou || a.passou) { avisar("Post que já saiu não troca de lugar.", "erro"); return; }
    const qa = local16(b.quando), qb = local16(a.quando);
    if (cedoDemais(qa) || cedoDemais(qb)) { avisar("Um dos horários está perto demais de agora para trocar.", "erro"); return; }
    if (await confirmar("Trocar os horários?", `${rotuloPost(a).nome} passa para ${quandoCurto(b.quando)}.\n${rotuloPost(b).nome} passa para ${quandoCurto(a.quando)}.`, "Trocar"))
      gravarComandos([{ id: idA, cmd: cmdMudar(a, { quando: qa }) }, { id: idB, cmd: cmdMudar(b, { quando: qb }) }], `trocar horários de ${idA} e ${idB}`);
  }
  async function aplicarAgora() {
    if (!(await confirmar("Rodar o robô de publicação agora?", "Ele monta a fila de novo, aplica as mudanças do painel e mexe no Buffer. Leva alguns minutos.", "Rodar"))) return;
    try { await GH.rodar("site", "publicar.yml"); avisar("Pedi ao robô Publicar nas redes para rodar. Clique em Atualizar daqui a uns minutos.", "ok"); }
    catch (e) { avisar("Não consegui rodar: " + e.message, "erro"); }
  }

  /* ---------- gaveta: editar um post ---------- */
  function abrirPost(id) {
    const p = filaEfetiva().find((x) => x.id === id); if (!p) return;
    const r = rotuloPost(p), g = $("#gaveta"), pode = podeMudar() && !p.passou;
    const crua = S.filaCrua.find((x) => x.id === id) || {};
    const est = S.estado[id] || {};
    g.innerHTML = `<button class="sec fecha" data-fecha>Fechar</button>
      <h2>${esc(C.redes[p.rede]?.nome)} · ${esc(r.formato)} · ${esc(r.tipo)}</h2>
      <p class="dica">${esc(p.id)}<br>Situação: <b>${esc(p.sit)}</b>${p.cmd ? ` · mudado pelo painel (${p.aplicado ? "o robô já aplicou" : "esperando o robô"})` : ""}</p>
      ${crua.controle_aviso ? `<p class="erro">${esc(crua.controle_aviso)}</p>` : ""}
      ${est.situacao === "no_buffer" && !p.passou ? `<p class="dica">Este post já está no Buffer. Ao salvar, pausar ou cancelar, o robô tira ele do Buffer e, se for mudança, agenda de novo do jeito novo.</p>` : ""}
      ${p.passou ? `<p class="dica">Este horário já passou, então não dá para mudar.</p>` : ""}
      <label>Dia e hora (Brasília) <input type="datetime-local" id="ed-quando" value="${esc(local16(p.quando))}" ${pode && p.ativo ? "" : "disabled"}></label>
      ${p.original && p.original.quando !== p.quando ? `<p class="dica">Hora original: ${esc(quandoCurto(p.original.quando))}</p>` : ""}
      ${p.texto || p.tipo !== "story" ? `<label>Legenda <textarea id="ed-texto" rows="9" ${pode && p.ativo ? "" : "disabled"}>${esc(p.texto)}</textarea></label>` : `<p class="dica">Story não tem legenda.</p>`}
      <p class="dica">${(p.midias || []).length} arquivo(s) de imagem ou vídeo.</p>
      <div class="botoes">
        <button id="ed-salvar" ${pode && p.ativo ? "" : "disabled"}>Salvar mudança</button>
        ${p.sit === "pausado" ? `<button class="sec" id="ed-retomar" ${pode ? "" : "disabled"}>Voltar a publicar</button>` : `<button class="sec" id="ed-pausar" ${pode && p.ativo ? "" : "disabled"}>Pausar</button>`}
        ${p.sit === "cancelado" ? `<button class="sec" id="ed-retomar" ${pode ? "" : "disabled"}>Descancelar</button>` : `<button class="perigo" id="ed-cancelar" ${pode && p.ativo ? "" : "disabled"}>Cancelar este post</button>`}
        ${p.cmd ? `<button class="sec" id="ed-desfazer" ${podeMudar() ? "" : "disabled"}>Desfazer tudo</button>` : ""}
      </div>
      ${!podeMudar() ? `<p class="dica">Entre com a chave para mudar.</p>` : ""}`;
    g.hidden = false;
    const fecha = () => { g.hidden = true; };
    $("[data-fecha]", g).onclick = fecha;
    const salvar = $("#ed-salvar", g);
    if (salvar) salvar.onclick = async () => {
      const q = $("#ed-quando", g).value, t = $("#ed-texto", g)?.value;
      if (q && cedoDemais(q)) { avisar("Esse horário já passou ou está perto demais.", "erro"); return; }
      const cmd = cmdMudar(p, { quando: q, ...(t !== undefined ? { texto: t } : {}) });
      if (!cmd && !p.cmd) { avisar("Nada mudou."); return; }
      if (await gravarComandos([{ id, cmd }], cmd ? `mudar ${id}` : `desfazer ${id}`)) fecha();
    };
    const acao = (sel, cmd, titulo, texto, botao, desc) => { const b = $(sel, g); if (b) b.onclick = async () => { if (await confirmar(titulo, texto, botao) && await gravarComandos([{ id, cmd }], desc)) fecha(); }; };
    acao("#ed-pausar", { acao: "pausar" }, "Pausar este post?", "Ele não sai até você mandar voltar. Se estiver no Buffer, sai de lá.", "Pausar", `pausar ${id}`);
    acao("#ed-cancelar", { acao: "cancelar" }, "Cancelar este post?", "Ele não sai mais. Dá para descancelar depois, se o horário ainda não tiver passado.", "Cancelar post", `cancelar ${id}`);
    acao("#ed-retomar", null, "Voltar a publicar?", "O post volta para a fila no horário original.", "Voltar", `retomar ${id}`);
    acao("#ed-desfazer", null, "Desfazer tudo neste post?", "Volta hora e legenda originais.", "Desfazer", `desfazer ${id}`);
  }

  /* ---------- robôs: mapa e tabela ---------- */
  function desenharRobos() {
    desenharMapa();
    const t = $("#tabela-robos");
    t.innerHTML = `<table class="tab"><thead><tr><th>Robô</th><th>Situação</th><th>Última rodada</th><th>Últimas 10</th><th></th></tr></thead><tbody>
      ${S.robos.map((r) => `<tr><td>${esc(r.nome)}<br><small class="dica">${esc(r.arquivo)}${r.repo === "cerebro" ? " (cérebro)" : ""}</small></td><td>${etiqueta(r)}</td>
      <td>${r.ultima ? esc(haQuanto(r.ultima)) : "–"}</td><td>${quadradinhos(r)}</td><td><button class="sec" data-robo="${esc(r.arquivo)}">Abrir</button></td></tr>`).join("")}</tbody></table>`;
    t.querySelectorAll("[data-robo]").forEach((b) => b.onclick = () => abrirRobo(b.dataset.robo));
  }
  const quadradinhos = (r) => `<span class="rodadas" aria-label="Últimas rodadas">${[...r.rodadas].reverse().map((x) => `<span class="${x.conclusion === "success" ? "ok" : ["failure", "timed_out", "startup_failure"].includes(x.conclusion) ? "falha" : "outro"}" title="${esc(quandoCurto(x.created_at))}: ${esc(x.conclusion || x.status)}"></span>`).join("")}</span>`;

  function desenharMapa() {
    const M = C.mapa, NW = 200, NH = 44, GAP = 12, COLX = [0, 330, 660], W = 860, top = 30;
    const pos = {};
    M.entradas.forEach((n, i) => { pos[n.id] = { x: COLX[0], y: top + i * (NH + GAP) * 1.6, col: 0, n }; });
    M.robos.forEach((r, i) => { pos["robo:" + r.arquivo] = { x: COLX[1], y: top + i * (NH + GAP), col: 1, n: r }; });
    M.saidas.forEach((n, i) => { pos[n.id] = pos[n.id] && pos[n.id].col === 0 ? pos[n.id] : { x: COLX[2], y: top + i * (NH + GAP) * 1.6, col: 2, n }; });
    const H = Math.max(...Object.values(pos).map((p) => p.y)) + NH + 20;
    const lig = [];
    for (const r of M.robos) {
      for (const de of r.recebe || []) if (pos[de]) lig.push([de, "robo:" + r.arquivo]);
      for (const para of r.liga || []) if (pos[para]) lig.push(["robo:" + r.arquivo, para]);
    }
    for (const s of M.saidas) for (const para of s.liga || []) lig.push([s.id, para]);
    const caminho = ([a, b]) => {
      const A = pos[a], B = pos[b];
      if (A.col === B.col) { const x = A.x + NW, y1 = A.y + NH / 2, y2 = B.y + NH / 2; return `M${x},${y1} C${x + 50},${y1} ${x + 50},${y2} ${x},${y2}`; }
      const vai = A.col < B.col, x1 = vai ? A.x + NW : A.x, x2 = vai ? B.x : B.x + NW, y1 = A.y + NH / 2, y2 = B.y + NH / 2, mx = (x1 + x2) / 2;
      return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
    };
    const robo = (arq) => S.robos.find((x) => x.arquivo === arq) || { sit: "nada", rotulo: "" };
    let svg = `<svg viewBox="-4 0 ${W + 60} ${H}" width="100%" style="min-width:760px" role="img" aria-label="Mapa dos robôs: entradas, robôs e saídas">`;
    svg += `<text class="coluna" x="${COLX[0]}" y="16">De onde vem</text><text class="coluna" x="${COLX[1]}" y="16">Robôs</text><text class="coluna" x="${COLX[2]}" y="16">Para onde vai</text>`;
    lig.forEach((l, i) => { const vai = pos[l[0]].col <= pos[l[1]].col; svg += `<path class="liga" data-l="${esc(l[0])}|${esc(l[1])}" d="${caminho(l)}"${vai ? "" : ' stroke-dasharray="4 4"'}/>`; });
    for (const [id, p] of Object.entries(pos)) {
      const ehRobo = id.startsWith("robo:"), r = ehRobo ? robo(p.n.arquivo) : null;
      svg += `<g class="no${ehRobo ? " robo" : ""}" data-no="${esc(id)}" transform="translate(${p.x},${p.y})" ${ehRobo ? `tabindex="0" role="button" aria-label="${esc(p.n.nome)}: ${esc(r.rotulo)}"` : ""}>
        <rect width="${NW}" height="${NH}" rx="8"/>`;
      if (ehRobo) svg += `<rect class="barra-${r.sit}" width="6" height="${NH}" rx="3"/><text x="16" y="18">${esc(p.n.nome)}</text><text class="rotulo-estado${r.sit === "falha" ? " falha" : ""}" x="16" y="34">${esc(r.rotulo)}${r.ultima ? " · " + esc(haQuanto(r.ultima)) : ""}</text>`;
      else svg += `<text x="12" y="${NH / 2 + 4}">${esc(p.n.nome)}</text>`;
      svg += `</g>`;
    }
    svg += `</svg>`;
    const el = $("#mapa"); el.innerHTML = svg;
    el.querySelectorAll(".no").forEach((g) => {
      const id = g.dataset.no;
      const realce = (on) => el.querySelectorAll("path.liga").forEach((p) => { const [a, b] = p.dataset.l.split("|"); p.classList.toggle("realce", on && (a === id || b === id)); });
      g.addEventListener("mouseenter", () => realce(true)); g.addEventListener("mouseleave", () => realce(false));
      g.addEventListener("focus", () => realce(true)); g.addEventListener("blur", () => realce(false));
      if (id.startsWith("robo:")) { const abre = () => abrirRobo(id.slice(5)); g.addEventListener("click", abre); g.addEventListener("keydown", (ev) => { if (ev.key === "Enter") abre(); }); }
    });
    $("#legenda-mapa").innerHTML = [["ok", "ok"], ["falha", "falhou"], ["atraso", "atrasado (passou do tempo de sempre)"], ["rodando", "rodando agora"], ["pausado", "pausado ou sem rodadas"]]
      .map(([k, t]) => `<span class="estado e-${k}"><i></i>${esc(t)}</span>`).join("") + `<span>Linha tracejada: o resultado volta como entrada.</span>`;
  }

  function abrirRobo(arquivo) {
    const r = S.robos.find((x) => x.arquivo === arquivo); if (!r) return;
    const g = $("#gaveta"), pode = podeMudar(), pausado = r.sit === "pausado";
    g.innerHTML = `<button class="sec fecha" data-fecha>Fechar</button><h2>${esc(r.nome)}</h2>
      <p class="dica">${esc(r.arquivo)} no ${r.repo === "cerebro" ? "cérebro (privado)" : "site"}${r.horas_max ? ` · roda pelo menos a cada ${r.horas_max} h` : " · roda quando alguém pede"}</p>
      <p>${etiqueta(r)}${r.ultima ? " · última rodada " + esc(haQuanto(r.ultima)) : ""}</p>
      ${r.erro ? `<p class="erro">${esc(r.erro)}</p>` : ""}
      <h3>Últimas rodadas</h3>${quadradinhos(r)}
      <ul class="lista">${r.rodadas.slice(0, 6).map((x) => `<li><span class="quando">${esc(quandoCurto(x.created_at))}</span><span class="resto">${esc({ success: "deu certo", failure: "falhou", cancelled: "cancelada", skipped: "pulada" }[x.conclusion] || x.status)}<small>${esc(x.event === "schedule" ? "pelo relógio" : x.event === "workflow_dispatch" ? "pedida à mão" : x.event)}</small></span></li>`).join("")}</ul>
      <div class="botoes"><button id="rb-rodar" ${pode && !pausado ? "" : "disabled"}>Rodar agora</button>
      ${pausado ? `<button class="sec" id="rb-religar" ${pode ? "" : "disabled"}>Religar</button>` : `<button class="perigo" id="rb-pausar" ${pode ? "" : "disabled"}>Pausar este robô</button>`}</div>
      ${!pode ? `<p class="dica">Entre com a chave para rodar ou pausar.</p>` : ""}`;
    g.hidden = false;
    $("[data-fecha]", g).onclick = () => { g.hidden = true; };
    const faz = (sel, fn, titulo, texto, botao, ok) => { const b = $(sel, g); if (b) b.onclick = async () => {
      if (!(await confirmar(titulo, texto, botao))) return;
      try { await fn(r.repo, r.arquivo); avisar(ok, "ok"); g.hidden = true; setTimeout(async () => { await carregarRobos(); desenhar(); }, 6000); }
      catch (e) { avisar("Não deu: " + e.message, "erro"); } }; };
    faz("#rb-rodar", GH.rodar, `Rodar ${r.nome} agora?`, "Ele roda uma vez fora do horário de sempre.", "Rodar", `Pedi para ${r.nome} rodar.`);
    faz("#rb-pausar", GH.pausar, `Pausar ${r.nome}?`, "Ele para de rodar pelo relógio até você religar. Nada é apagado.", "Pausar robô", `${r.nome} está pausado.`);
    faz("#rb-religar", GH.religar, `Religar ${r.nome}?`, "Ele volta a rodar nos horários de sempre.", "Religar", `${r.nome} voltou a rodar.`);
  }

  /* ---------- abas e chave ---------- */
  function abrirAba(nome) {
    document.querySelectorAll("[data-aba]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.aba === nome)));
    document.querySelectorAll(".aba").forEach((s) => { s.hidden = s.id !== "aba-" + nome; });
    if (S.carregado) desenhar();
  }
  document.querySelectorAll("[data-aba]").forEach((b) => b.addEventListener("click", () => abrirAba(b.dataset.aba)));
  $("#btn-atualizar").onclick = carregar;
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") $("#gaveta").hidden = true; });

  function dialogoChave() {
    const d = $("#dlg-chave"), nova = !GH.Chave.guardada();
    $("#chave-nova").hidden = !nova; $("#chave-abrir").hidden = nova; $("#btn-esquecer").hidden = nova; $("#chave-erro").textContent = "";
    $("#btn-ok-chave").textContent = nova ? "Guardar e entrar" : "Entrar";
    d.querySelectorAll("input").forEach((i) => { i.value = ""; });
    d.showModal();
  }
  $("#btn-chave").onclick = () => {
    if (GH.Chave.aberta()) { GH.Chave.trancar(); S.usuario = ""; sessionStorage.removeItem("awhuuu-painel-usuario"); avisar("Chave trancada. O painel ficou só de leitura."); carregar(); return; }
    dialogoChave();
  };
  $("#btn-esquecer").onclick = async () => {
    $("#dlg-chave").close();
    if (await confirmar("Esquecer a chave neste navegador?", "Você vai precisar colar a chave de novo para mudar coisas.", "Esquecer")) { GH.Chave.esquecer(); avisar("Chave apagada deste navegador."); carregar(); }
  };
  $("#btn-ok-chave").onclick = async () => {
    const erro = $("#chave-erro"); erro.textContent = "";
    try {
      if (!GH.Chave.guardada()) {
        const tk = $("#in-token").value.trim(), p1 = $("#in-pin1").value, p2 = $("#in-pin2").value;
        if (!/^(github_pat_|ghp_)/.test(tk)) { erro.textContent = "Isso não parece uma chave do GitHub (começa com github_pat_)."; return; }
        if (p1.length < 4 || p1 !== p2) { erro.textContent = "O PIN precisa ter 4 ou mais dígitos e ser igual nas duas vezes."; return; }
        await GH.Chave.guardar(tk, p1);
      } else {
        await GH.Chave.abrir($("#in-pin").value);
      }
    } catch (_) { erro.textContent = "PIN errado."; return; }
    try { S.usuario = (await GH.eu()).login || ""; sessionStorage.setItem("awhuuu-painel-usuario", S.usuario); }
    catch (e) { if (e.status === 401) { GH.Chave.trancar(); erro.textContent = e.message; return; } }
    $("#dlg-chave").close(); avisar("Pronto, com a chave.", "ok"); carregar();
  };

  window.addEventListener("resize", () => { clearTimeout(window.__rz); window.__rz = setTimeout(() => S.carregado && desenhar(), 200); });
  carregar().then(() => { if (GH.Chave.guardada() && !GH.Chave.aberta()) dialogoChave(); });
  window.__PAINEL_ESTADO = S; // para teste
})();
