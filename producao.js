/* Painel do AWHUUU: aba Produção (o quadro da equipe).
   Lê painel/dados/quadro.json (gerado pelo robô Quadro no cérebro) e grava em equipe/pecas.json.
   Cada mudança feita aqui é um commit no cérebro; o robô Quadro refaz o quadro em ~1 minuto.
   Decisões do Evandro (20/12/2026): papéis fixos, agentes deixam em "pronta" e o Diretor libera. */
(function () {
  "use strict";
  const C = window.PAINEL, GH = window.GH;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ARQ_QUADRO = "painel/dados/quadro.json", ARQ_PECAS = "equipe/pecas.json";
  const ETAPAS = ["ideia", "aprovada", "em_producao", "pronta", "na_fila", "publicada", "medida"];
  const NOME = { ideia: "Congelador (ideias)", aprovada: "Aprovada", em_producao: "Em produção", pronta: "Pronta", na_fila: "Na fila", publicada: "Publicada", medida: "Medida" };
  const TIPOS_SUGERIDOS = ["materia", "corte", "podcast", "hq", "tirinha", "post", "carta", "pedido", "medicao", "campanha", "decisao", "proposta", "infra"];
  const GUARDA = "awhuuu-painel-producao";
  const fDia = new Intl.DateTimeFormat("pt-BR", { timeZone: C.fuso, day: "2-digit", month: "2-digit" });
  const fDiaHora = new Intl.DateTimeFormat("pt-BR", { timeZone: C.fuso, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const fSem = new Intl.DateTimeFormat("pt-BR", { timeZone: C.fuso, weekday: "short", day: "2-digit", month: "2-digit" });

  const P = { quadro: null, erro: "", filtro: { papel: "", tipo: "", busca: "", antigas: false }, vista: "quadro", escondidas: [] };
  try { Object.assign(P, JSON.parse(localStorage.getItem(GUARDA) || "{}")); } catch (_) {}
  const guardar = () => { try { localStorage.setItem(GUARDA, JSON.stringify({ vista: P.vista, escondidas: P.escondidas, filtro: { ...P.filtro, busca: "" } })); } catch (_) {} };

  const data = (s) => { if (!s) return null; s = String(s); if (/^\d{4}-\d{2}$/.test(s)) s += "-01"; if (s.length === 10) s += "T12:00"; return new Date(s.slice(0, 16) + ":00-03:00"); };
  const rotData = (s) => { if (!s) return ""; s = String(s); if (/^\d{4}-\d{2}$/.test(s)) return "em " + s.slice(5, 7) + "/" + s.slice(0, 4); return s.length === 10 ? fDia.format(data(s)) : fDiaHora.format(data(s)).replace(",", ""); };
  const local16 = (s) => { if (!s) return ""; s = String(s); if (/^\d{4}-\d{2}$/.test(s)) return ""; return (s.length === 10 ? s + "T12:00" : s).slice(0, 16); };
  const papeis = () => (P.quadro?.equipe || []);
  const nomePapel = (k) => papeis().find((r) => r.papel === k)?.nome || k;

  function aviso(texto, tipo = "") {
    const a = $("#aviso"); a.className = "aviso " + tipo; a.textContent = texto; a.hidden = !texto;
    if (tipo === "ok") setTimeout(() => { if (a.textContent === texto) a.hidden = true; }, 9000);
  }
  function confirmar(titulo, texto, botao = "Confirmar") {
    const d = $("#dlg-confirma"); $("#conf-titulo").textContent = titulo; $("#conf-texto").textContent = texto; $("#conf-sim").textContent = botao;
    d.returnValue = ""; d.showModal();
    return new Promise((ok) => d.addEventListener("close", () => ok(d.returnValue === "sim"), { once: true }));
  }

  async function carregar() {
    P.erro = "";
    if (!GH.Chave.aberta()) { P.quadro = null; P.erro = "chave"; return; }
    try { P.quadro = await GH.json("cerebro", ARQ_QUADRO); }
    catch (e) { P.quadro = null; P.erro = e.status === 404 ? "O robô Quadro ainda não rodou." : e.message; }
  }

  /* ---------- gravar no equipe/pecas.json (só os campos mudados) ---------- */
  async function gravar(id, mudancas, mensagem) {
    try {
      const r = await GH.comSha("cerebro", ARQ_PECAS);
      const doc = r.texto ? JSON.parse(r.texto) : { pecas: [] };
      doc.pecas ||= [];
      let p = doc.pecas.find((x) => x.id === id);
      if (!p) { p = { id }; doc.pecas.push(p); }
      for (const [k, v] of Object.entries(mudancas)) { if (v === "" || v === null || (Array.isArray(v) && !v.length)) delete p[k]; else p[k] = v; }
      await GH.gravar("cerebro", ARQ_PECAS, JSON.stringify(doc, null, 1) + "\n", r.sha, `Painel: ${mensagem}`);
      const q = P.quadro.pecas.find((x) => x.id === id);
      if (q) Object.assign(q, mudancas); else P.quadro.pecas.push({ ...mudancas, id, atrasada: false, travada: false, travas: [] });
      aviso(`Salvo. O quadro se atualiza em cerca de 1 minuto.`, "ok");
      desenhar();
      return true;
    } catch (e) { aviso("Não salvou: " + e.message, "erro"); return false; }
  }

  /* ---------- filtros ---------- */
  function visiveis() {
    const f = P.filtro, b = f.busca.trim().toLowerCase(), limite = Date.now() - 14 * 864e5;
    return (P.quadro?.pecas || []).filter((p) =>
      (!f.papel || p.papel === f.papel) && (!f.tipo || p.tipo === f.tipo)
      && (!b || `${p.titulo} ${p.nota || ""} ${p.id}`.toLowerCase().includes(b))
      && (f.antigas || !["publicada", "medida"].includes(p.etapa) || (data(p.data) && data(p.data).getTime() > limite)));
  }
  function barraFiltros(el) {
    const tipos = [...new Set((P.quadro?.pecas || []).map((p) => p.tipo))].sort();
    const chip = (grupo, valor, rotulo) => `<button class="chip" data-f="${grupo}" data-v="${esc(valor)}" aria-pressed="${P.filtro[grupo] === valor}">${esc(rotulo)}</button>`;
    el.innerHTML = `<div class="chips">${chip("papel", "", "Todos os papéis")}${papeis().map((r) => chip("papel", r.papel, r.nome)).join("")}</div>
      <div class="chips">${chip("tipo", "", "Todos os tipos")}${tipos.map((t) => chip("tipo", t, t)).join("")}</div>
      <div class="chips"><input id="pr-busca" type="search" placeholder="Buscar (título, nota)" value="${esc(P.filtro.busca)}" style="width:220px">
        <label class="dica" style="margin:0"><input type="checkbox" id="pr-antigas" ${P.filtro.antigas ? "checked" : ""} style="width:auto"> mostrar publicadas antigas</label>
        <span class="chips">${["quadro", "calendario", "lista"].map((v) => `<button class="chip" data-vista="${v}" aria-pressed="${P.vista === v}">${{ quadro: "Colunas", calendario: "Calendário", lista: "Lista" }[v]}</button>`).join("")}</span>
        <button id="pr-nova">+ Nova peça</button></div>`;
    $$("[data-f]", el).forEach((b) => b.onclick = () => { P.filtro[b.dataset.f] = b.dataset.v; guardar(); desenhar(); });
    $$("[data-vista]", el).forEach((b) => b.onclick = () => { P.vista = b.dataset.vista; guardar(); desenhar(); });
    const busca = $("#pr-busca", el); busca.oninput = () => { P.filtro.busca = busca.value; desenharCorpo(); };
    $("#pr-antigas", el).onchange = (ev) => { P.filtro.antigas = ev.target.checked; guardar(); desenharCorpo(); };
    $("#pr-nova", el).onclick = () => abrirPeca(null);
  }

  /* ---------- cartão de peça ---------- */
  function cartao(p) {
    const quando = p.data ? `sai ${rotData(p.data)}` : (p.prazo ? `prazo ${rotData(p.prazo)}` : "");
    const marcas = [p.atrasada ? `<span class="marca-peca m-atraso">atrasada</span>` : "", p.travada ? `<span class="marca-peca m-trava">travada</span>` : "",
      p.liberada_em ? `<span class="marca-peca m-ok">liberada</span>` : ""].join("");
    return `<div class="peca" draggable="${GH.Chave.aberta()}" data-peca="${esc(p.id)}" tabindex="0" role="button">
      <b>${esc(p.titulo)}</b>
      <small>${esc(nomePapel(p.papel))} · ${esc(p.tipo)}${quando ? " · " + esc(quando) : ""}</small>
      ${marcas ? `<span class="marcas">${marcas}</span>` : ""}
      ${p.bloqueio ? `<small class="erro">${esc(p.bloqueio)}</small>` : ""}</div>`;
  }
  function ligarCartoes(el) {
    $$(".peca", el).forEach((c) => {
      c.onclick = () => abrirPeca(c.dataset.peca);
      c.onkeydown = (ev) => { if (ev.key === "Enter") abrirPeca(c.dataset.peca); };
      c.ondragstart = (ev) => ev.dataTransfer.setData("text/plain", c.dataset.peca);
    });
  }

  /* ---------- vistas ---------- */
  function vistaQuadro(el) {
    const ps = visiveis();
    const cols = ETAPAS.filter((e) => e !== "medida");
    el.innerHTML = `<div class="barra"><p class="dica">Arraste um cartão para outra coluna para mudar a etapa, ou clique para abrir. Colunas escondidas: ${P.escondidas.length ? P.escondidas.map((e) => `<button class="chip" data-mostra="${e}">${esc(NOME[e])} ↺</button>`).join(" ") : "nenhuma"}</p></div>
      <div class="kanban">${cols.filter((e) => !P.escondidas.includes(e)).map((e) => {
        const lista = ps.filter((p) => p.etapa === e || (e === "publicada" && p.etapa === "medida"));
        return `<div class="coluna" data-etapa="${e}"><div class="col-cab"><b>${esc(NOME[e])}</b> <span class="dica">${lista.length}</span>
          <button class="sec mini" data-esconde="${e}" title="Esconder esta coluna">–</button></div>${lista.map(cartao).join("") || `<p class="vazio">vazio</p>`}</div>`;
      }).join("")}</div>`;
    ligarCartoes(el);
    $$("[data-esconde]", el).forEach((b) => b.onclick = () => { P.escondidas.push(b.dataset.esconde); guardar(); desenharCorpo(); });
    $$("[data-mostra]", el).forEach((b) => b.onclick = () => { P.escondidas = P.escondidas.filter((x) => x !== b.dataset.mostra); guardar(); desenharCorpo(); });
    $$(".coluna", el).forEach((c) => {
      c.ondragover = (ev) => { ev.preventDefault(); c.classList.add("alvo"); };
      c.ondragleave = () => c.classList.remove("alvo");
      c.ondrop = async (ev) => {
        ev.preventDefault(); c.classList.remove("alvo");
        const id = ev.dataTransfer.getData("text/plain"), p = P.quadro.pecas.find((x) => x.id === id), e = c.dataset.etapa;
        if (!p || p.etapa === e) return;
        if (!(await confirmar("Mudar a etapa?", `"${p.titulo}": ${NOME[p.etapa]} → ${NOME[e]}.`, "Mudar"))) return;
        gravar(id, { etapa: e }, `${id} para ${e}`);
      };
    });
  }

  function vistaCalendario(el) {
    const ps = visiveis().filter((p) => data(p.data || p.prazo));
    const hoje = new Date(); const ini = new Date(hoje); ini.setDate(ini.getDate() - ((ini.getDay() + 6) % 7));
    const chave = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: C.fuso }).format(d);
    const dias = Array.from({ length: 56 }, (_, i) => { const d = new Date(ini); d.setDate(d.getDate() + i); return d; });
    el.innerHTML = `<p class="dica">8 semanas a partir desta. Peças pela data em que saem (ou pelo prazo, se não têm data).</p>
      <div class="cal-peca">${dias.map((d) => {
        const k = chave(d), doDia = ps.filter((p) => chave(data(p.data || p.prazo)) === k);
        return `<div class="dia-peca${k === chave(hoje) ? " hoje" : ""}"><small>${esc(fSem.format(d))}</small>${doDia.map(cartao).join("")}</div>`;
      }).join("")}</div>`;
    ligarCartoes(el);
  }

  function vistaLista(el) {
    const ps = visiveis().sort((a, b) => (data(a.data || a.prazo) || 9e15) - (data(b.data || b.prazo) || 9e15));
    el.innerHTML = `<div class="rolagem"><table class="tab"><thead><tr><th>Peça</th><th>Papel</th><th>Etapa</th><th>Sai</th><th>Prazo</th><th>Nota</th></tr></thead><tbody>
      ${ps.map((p) => `<tr class="peca-linha" data-peca="${esc(p.id)}" tabindex="0"><td><b>${esc(p.titulo)}</b>${p.atrasada ? ' <span class="marca-peca m-atraso">atrasada</span>' : ""}${p.travada ? ' <span class="marca-peca m-trava">travada</span>' : ""}</td>
        <td>${esc(nomePapel(p.papel))}</td><td>${esc(NOME[p.etapa])}</td><td>${esc(rotData(p.data))}</td><td>${esc(rotData(p.prazo))}</td><td class="dica">${esc(p.bloqueio || p.nota || "")}</td></tr>`).join("")}
      </tbody></table></div>`;
    $$(".peca-linha", el).forEach((r) => { r.onclick = () => abrirPeca(r.dataset.peca); r.onkeydown = (ev) => { if (ev.key === "Enter") abrirPeca(r.dataset.peca); }; });
  }

  /* ---------- gaveta: abrir, editar, liberar, criar ---------- */
  function abrirPeca(id) {
    const nova = !id, p = nova ? { id: "", tipo: "", titulo: "", papel: "", etapa: "ideia" } : P.quadro.pecas.find((x) => x.id === id);
    if (!p) return;
    const pode = GH.Chave.aberta(), g = $("#gaveta");
    const dl = (lid, itens) => `<datalist id="${lid}">${itens.map((t) => `<option value="${esc(t)}">`).join("")}</datalist>`;
    g.innerHTML = `<button class="sec fecha" data-fecha>Fechar</button>
      <h2>${nova ? "Nova peça" : esc(p.titulo)}</h2>
      ${nova ? "" : `<p class="dica">${esc(p.id)}${p.auto ? " · matéria lida do site (título e data mudam no arquivo da matéria)" : ""}</p>`}
      ${p.atrasada ? `<p class="erro">Atrasada.</p>` : ""}${p.travas?.length ? `<p class="erro">Espera: ${esc(p.travas.join(", "))}</p>` : ""}
      ${nova ? `<label>Identificador (curto, sem espaço; ex.: materia:nome, post:nome) <input id="pc-id" list="pc-dl-tipo-id" placeholder="materia:nome-da-peca"></label>` : ""}
      <label>Título <input id="pc-titulo" value="${esc(p.titulo)}" ${p.auto ? "disabled" : ""}></label>
      <label>Tipo (escreva ou escolha) <input id="pc-tipo" list="pc-dl-tipo" value="${esc(p.tipo)}"></label>${dl("pc-dl-tipo", TIPOS_SUGERIDOS)}
      <label>Papel dono <select id="pc-papel">${papeis().map((r) => `<option value="${esc(r.papel)}" ${r.papel === p.papel ? "selected" : ""}>${esc(r.nome)} (${esc(r.ocupa)})</option>`).join("")}</select></label>
      <label>Etapa <select id="pc-etapa">${ETAPAS.map((e) => `<option value="${e}" ${e === p.etapa ? "selected" : ""}>${esc(NOME[e])}</option>`).join("")}</select></label>
      <label>Sai em (Brasília) <input type="datetime-local" id="pc-data" value="${esc(local16(p.data))}" ${p.auto ? "disabled" : ""}></label>
      <label>Prazo do trabalho <input type="datetime-local" id="pc-prazo" value="${esc(local16(p.prazo))}"></label>
      <label>Nota (uma frase) <textarea id="pc-nota" rows="3">${esc(p.nota || "")}</textarea></label>
      <label>Trava (o que impede de andar; vazio = nada) <input id="pc-bloqueio" value="${esc(p.bloqueio || "")}"></label>
      <label>Depende de (identificadores separados por vírgula) <input id="pc-dep" list="pc-dl-ids" value="${esc((p.depende_de || []).join(", "))}"></label>${dl("pc-dl-ids", (P.quadro?.pecas || []).map((x) => x.id))}
      ${(p.arquivos || []).length ? `<p class="dica">Arquivos: ${(p.arquivos || []).map(esc).join("<br>")}</p>` : ""}
      ${(p.fila || []).length ? `<p class="dica">Na fila de publicação como: ${(p.fila || []).map(esc).join(", ")}</p>` : ""}
      <div class="botoes">
        <button id="pc-salvar" ${pode ? "" : "disabled"}>${nova ? "Criar" : "Salvar"}</button>
        ${!nova && p.etapa === "pronta" && !p.liberada_em ? `<button class="sec" id="pc-liberar" ${pode ? "" : "disabled"}>Liberar para a fila</button>` : ""}
        ${!nova && p.etapa === "ideia" ? `<button class="sec" id="pc-aprovar" ${pode ? "" : "disabled"}>Aprovar (sai do congelador)</button>` : ""}
      </div>
      ${p.liberada_em ? `<p class="dica">Liberada em ${esc(rotData(p.liberada_em))}; a Redação põe na fila.</p>` : ""}
      ${!pode ? `<p class="dica">Entre com a chave para mudar.</p>` : ""}`;
    g.hidden = false;
    $("[data-fecha]", g).onclick = () => { g.hidden = true; };
    const val = (s) => $(s, g)?.value.trim() ?? "";
    $("#pc-salvar", g).onclick = async () => {
      const novoId = nova ? val("#pc-id") : p.id;
      if (!novoId || !/^[\w:.-]+$/.test(novoId)) { aviso("Identificador vazio ou com espaço.", "erro"); return; }
      if (nova && P.quadro.pecas.some((x) => x.id === novoId)) { aviso("Já existe uma peça com esse identificador.", "erro"); return; }
      if (nova && !val("#pc-titulo")) { aviso("Falta o título.", "erro"); return; }
      const m = { tipo: val("#pc-tipo"), papel: val("#pc-papel"), etapa: val("#pc-etapa"), prazo: val("#pc-prazo"), nota: val("#pc-nota"), bloqueio: val("#pc-bloqueio"),
        depende_de: val("#pc-dep").split(",").map((s) => s.trim()).filter(Boolean) };
      if (!p.auto) { m.titulo = val("#pc-titulo"); m.data = val("#pc-data"); }
      const mud = nova ? m : Object.fromEntries(Object.entries(m).filter(([k, v]) => JSON.stringify(v || "") !== JSON.stringify(p[k] || (Array.isArray(v) ? [] : ""))));
      if (!nova && !Object.keys(mud).length) { aviso("Nada mudou."); return; }
      if (await gravar(novoId, mud, nova ? `nova peça ${novoId}` : `muda ${novoId}`)) g.hidden = true;
    };
    const lib = $("#pc-liberar", g);
    if (lib) lib.onclick = async () => { if (await gravar(p.id, { liberada_em: new Date().toISOString().slice(0, 16) }, `libera ${p.id}`)) g.hidden = true; };
    const apr = $("#pc-aprovar", g);
    if (apr) apr.onclick = async () => { if (await gravar(p.id, { etapa: "aprovada" }, `aprova ${p.id}`)) g.hidden = true; };
  }

  /* ---------- cabeçalho e corpo ---------- */
  function topo(el) {
    const ps = P.quadro.pecas, agora = Date.now(), semana = agora + 7 * 864e5;
    const mes = new Intl.DateTimeFormat("en-CA", { timeZone: C.fuso }).format(new Date()).slice(0, 7);
    const n = [[ps.filter((p) => p.atrasada).length, "atrasadas"], [ps.filter((p) => p.travada && !["publicada", "medida"].includes(p.etapa)).length, "travadas"],
      [ps.filter((p) => data(p.data) && data(p.data) >= agora && data(p.data) < semana).length, "saem em 7 dias"],
      [ps.filter((p) => p.etapa === "pronta" && !p.liberada_em).length, "prontas esperando você"],
      [ps.filter((p) => p.etapa === "ideia").length, "no congelador"]];
    el.innerHTML = `<p><b>Meta do mês:</b> ${esc(P.quadro.meta_do_mes?.[mes] || "sem meta definida")}</p>
      <div class="numeros">${n.map(([v, t]) => `<div class="numero"><b>${v}</b><span>${esc(t)}</span></div>`).join("")}</div>
      <p class="dica">Equipe: ${papeis().map((r) => `${esc(r.nome)} = ${r.ativo ? esc(r.ocupa) : "VAGO"}`).join(" · ")}. Quadro montado ${esc(rotData(P.quadro.gerado_em))}; o robô refaz duas vezes por dia e a cada mudança.</p>`;
  }
  function desenharCorpo() {
    const el = $("#pr-corpo"); if (!el) return;
    ({ quadro: vistaQuadro, calendario: vistaCalendario, lista: vistaLista }[P.vista] || vistaQuadro)(el);
  }
  function desenhar() {
    const sec = $("#aba-producao"); if (!sec) return;
    if (!P.quadro) {
      sec.innerHTML = `<div class="cartao"><p class="vazio">${P.erro === "chave" ? "O quadro de produção vem do cérebro (privado). Entre com a chave para ver." : esc(P.erro || "Carregando…")}</p></div>`;
      return;
    }
    sec.innerHTML = `<div class="cartao" id="pr-topo"></div><div class="barra filtros" id="pr-filtros"></div><div class="cartao" id="pr-corpo"></div>`;
    topo($("#pr-topo")); barraFiltros($("#pr-filtros")); desenharCorpo();
  }

  /* prazos para o bloco da visão geral (substitui a leitura do PAINEL congelado) */
  function prazos() {
    if (!P.quadro) return null;
    const chave = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: C.fuso }).format(d);
    return P.quadro.pecas.filter((p) => ["aprovada", "em_producao", "pronta"].includes(p.etapa) && (p.prazo || p.data))
      .map((p) => ({ dia: chave(data(p.prazo || p.data)), item: p.titulo, status: NOME[p.etapa] + (p.atrasada ? " · atrasada" : ""), quem: nomePapel(p.papel), prazo: rotData(p.prazo || p.data) }))
      .sort((a, b) => a.dia.localeCompare(b.dia));
  }

  window.PainelProducao = { carregar, desenhar, prazos, _estado: P };
})();
