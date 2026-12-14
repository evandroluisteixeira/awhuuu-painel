/* Painel do AWHUUU: vendas, visitas e jogos.
   Vendas e comissões: lançadas por você no painel (painel/dados/vendas.json no cérebro).
   Visitas e cliques nas lojas: robô Medição do site lê o Umami todo dia (painel/dados/medicao.json no cérebro).
   Jogos: lidos direto do banco do site, só o resumo (função painel_jogos). */
(function () {
  "use strict";
  const C = window.PAINEL, GH = window.GH;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ARQ_VENDAS = "painel/dados/vendas.json", ARQ_MEDICAO = "painel/dados/medicao.json";
  const real = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const num = new Intl.NumberFormat("pt-BR");
  const fDM = new Intl.DateTimeFormat("pt-BR", { timeZone: C.fuso, day: "2-digit", month: "2-digit" });
  const fDiaSem = new Intl.DateTimeFormat("pt-BR", { timeZone: C.fuso, weekday: "short" });
  const fMes = new Intl.DateTimeFormat("pt-BR", { timeZone: C.fuso, month: "short", year: "2-digit" });
  const fChave = new Intl.DateTimeFormat("pt-BR", { timeZone: C.fuso, year: "numeric", month: "2-digit", day: "2-digit" });
  const chaveDia = (d) => { const [dd, mm, aa] = fChave.format(d).split("/"); return `${aa}-${mm}-${dd}`; };
  const somaDias = (k, n) => { const d = new Date(k + "T12:00:00-03:00"); d.setUTCDate(d.getUTCDate() + n); return chaveDia(d); };
  const mesAtual = () => chaveDia(new Date()).slice(0, 7);
  const somaMes = (m, n) => { let [a, b] = m.split("-").map(Number); b += n; while (b < 1) { b += 12; a--; } while (b > 12) { b -= 12; a++; } return `${a}-${String(b).padStart(2, "0")}`; };
  const rotMes = (m) => fMes.format(new Date(m + "-15T12:00:00-03:00")).replace(".", "").replace(" de ", " ");
  const haQuanto = (iso) => { const h = (Date.now() - new Date(iso)) / 36e5; return h < 1 ? "há menos de 1 h" : h < 48 ? `há ${Math.round(h)} h` : `há ${Math.round(h / 24)} dias`; };
  const nomeJogo = (j) => (C.jogos && C.jogos[j]) || j;

  const N = {
    vendas: null, vendasSha: null, medicao: null, jogos: null,
    erro: { vendas: "", medicao: "", jogos: "" }, mes: mesAtual(), rascunho: null
  };

  async function lerSupabase() {
    const r = await fetch(`${C.supabase.url}/rest/v1/rpc/painel_jogos`, {
      method: "POST", cache: "no-store",
      headers: { apikey: C.supabase.chave, Authorization: `Bearer ${C.supabase.chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_dias: C.diasNegocio || 30 })
    });
    if (r.status === 404) { const e = new Error("A leitura dos jogos ainda não foi liberada no banco."); e.falta = true; throw e; }
    if (!r.ok) throw new Error(`Banco dos jogos respondeu ${r.status}.`);
    return r.json();
  }

  async function carregar() {
    N.erro = { vendas: "", medicao: "", jogos: "" };
    const comChave = GH.Chave.aberta();
    await Promise.all([
      (async () => {
        if (!comChave) { N.erro.vendas = "chave"; return; }
        try {
          const r = await GH.comSha("cerebro", ARQ_VENDAS);
          N.vendasSha = r.sha; N.vendas = r.texto ? JSON.parse(r.texto) : { lojas: ["Amazon", "Mercado Livre", "Magalu", "Shopee"], meses: {}, historico: [] };
          N.vendas.meses ||= {}; N.vendas.lojas ||= []; N.vendas.historico ||= [];
        } catch (e) { N.erro.vendas = e.message; }
      })(),
      (async () => {
        if (!comChave) { N.erro.medicao = "chave"; return; }
        try { N.medicao = await GH.json("cerebro", ARQ_MEDICAO); }
        catch (e) { N.medicao = null; N.erro.medicao = e.status === 404 ? "O robô Medição do site ainda não rodou." : e.message; }
      })(),
      (async () => {
        try { N.jogos = await lerSupabase(); }
        catch (e) { N.jogos = null; N.erro.jogos = e.falta ? "falta" : e.message; }
      })()
    ]);
    N.rascunho = null;
  }

  /* ---------- contas ---------- */
  const mesDados = (m) => Object.fromEntries(Object.entries((N.vendas && N.vendas.meses[m]) || {}).filter(([k]) => !k.startsWith("_")));
  const totalMes = (m) => Object.values(mesDados(m)).reduce((s, v) => ({ vendas: s.vendas + (Number(v.vendas) || 0), comissao: s.comissao + (Number(v.comissao) || 0) }), { vendas: 0, comissao: 0 });
  const cliquesLoja = () => {
    const out = {}; for (const x of (N.medicao && N.medicao.cliques_lojas) || []) out[x.nome] = x.total; return out;
  };
  const partidas30 = () => ((N.jogos && N.jogos.por_dia) || []).reduce((s, x) => s + (x.partidas || 0), 0);
  const medicaoOk = () => N.medicao && ["ok", "parcial"].includes(N.medicao.status);

  /* ---------- gráficos pequenos ---------- */
  // barras na horizontal, uma cor, rótulo e valor em texto
  function barrasH(el, itens, classe, vazio, formato = (v) => num.format(v)) {
    if (!itens.length || itens.every((x) => !x.total)) { el.innerHTML = `<p class="dica">${esc(vazio)}</p>`; return; }
    const max = Math.max(...itens.map((x) => x.total), 1);
    el.innerHTML = `<div class="barrash">${itens.map((x) => `<div class="bh"><span class="bh-nome" title="${esc(x.nome)}">${esc(x.nome)}</span>
      <span class="bh-trilho"><span class="bh-barra ${classe}" style="width:${Math.max(2, (x.total / max) * 100)}%"></span></span><b>${esc(formato(x.total))}</b></div>`).join("")}</div>`;
  }
  // barras por dia (uma série), com tooltip
  function barrasDia(el, pontos, classe, rotulo, extra) {
    const n = pontos.length; if (!n) { el.innerHTML = ""; return; }
    const max = Math.max(1, ...pontos.map((p) => p.v));
    const W = Math.max(560, el.clientWidth || 800), H = 190, m = { t: 20, r: 8, b: 34, l: 32 };
    const bw = (W - m.l - m.r) / n, bar = Math.max(2, Math.min(26, bw * 0.66)), y = (v) => H - m.b - (v / max) * (H - m.t - m.b);
    const passos = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000], passo = passos.find((p) => max / p <= 5) || 10000;
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(rotulo)} por dia">`;
    for (let v = passo; v <= max; v += passo) svg += `<line class="grade" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${num.format(v)}</text>`;
    svg += `<line class="eixo" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}"/>`;
    const cada = Math.ceil(n / 15);
    pontos.forEach((p, i) => {
      const x = m.l + i * bw + (bw - bar) / 2, y1 = y(p.v), h = y(0) - y1;
      if (h > 4) svg += `<path class="${classe}" d="M${x},${y(0)} V${y1 + 3} Q${x},${y1} ${x + 3},${y1} H${x + bar - 3} Q${x + bar},${y1} ${x + bar},${y1 + 3} V${y(0)} Z"/>`;
      else if (h > 0) svg += `<rect class="${classe}" x="${x}" y="${y1}" width="${bar}" height="${h}"/>`;
      if (i % cada === 0 || i === n - 1) {
        const d = new Date(p.dia + "T12:00:00-03:00");
        svg += `<text x="${x + bar / 2}" y="${H - m.b + 14}" text-anchor="middle">${esc(fDiaSem.format(d).replace(".", "").slice(0, 3))}</text><text x="${x + bar / 2}" y="${H - m.b + 27}" text-anchor="middle">${esc(fDM.format(d))}</text>`;
      }
      svg += `<rect class="alvo" data-i="${i}" x="${m.l + i * bw}" y="${m.t}" width="${bw}" height="${H - m.t}"/>`;
    });
    el.innerHTML = svg + "</svg>";
    el.querySelectorAll(".alvo").forEach((a) => {
      const p = pontos[Number(a.dataset.i)];
      a.style.cursor = "default";
      a.addEventListener("mousemove", (ev) => dica(ev, `<b>${esc(fDiaSem.format(new Date(p.dia + "T12:00:00-03:00")))} ${esc(fDM.format(new Date(p.dia + "T12:00:00-03:00")))}</b><br>${esc(rotulo)}: ${num.format(p.v)}${extra ? "<br>" + extra(p) : ""}`));
      a.addEventListener("mouseleave", () => dica());
    });
  }
  function dica(ev, html) {
    const d = $("#dica"); if (!ev) { d.hidden = true; return; }
    d.innerHTML = html; d.hidden = false;
    d.style.left = Math.min(ev.clientX + 14, innerWidth - d.offsetWidth - 8) + "px"; d.style.top = Math.max(8, ev.clientY - d.offsetHeight - 10) + "px";
  }
  // os últimos N dias, com zero onde não houve nada
  function serieDias(mapa, dias) {
    const hoje = chaveDia(new Date()), ks = Array.from({ length: dias }, (_, i) => somaDias(hoje, i - dias + 1));
    return ks.map((k) => ({ dia: k, ...(mapa[k] || {}), v: (mapa[k] && mapa[k].v) || 0 }));
  }

  /* ---------- avisos do que falta ---------- */
  function avisos() {
    const a = [];
    if (N.erro.vendas === "chave") a.push("Entre com a chave para ver e lançar vendas e visitas (os arquivos ficam no cérebro, que é privado).");
    else if (N.erro.vendas) a.push("Vendas: " + N.erro.vendas);
    if (N.erro.medicao && N.erro.medicao !== "chave") a.push("Visitas: " + N.erro.medicao);
    else if (N.medicao && N.medicao.status === "sem_chave") a.push("Visitas e cliques: falta o segredo UMAMI_API_KEY no cérebro. Enquanto isso, esta parte fica vazia.");
    else if (N.medicao && N.medicao.status === "erro") a.push("Visitas e cliques: o robô não conseguiu ler o Umami na última rodada. " + (N.medicao.erros || []).slice(0, 2).join(" | "));
    if (N.erro.jogos === "falta") a.push("Jogos: falta liberar no banco a leitura do resumo (função painel_jogos). Até lá, esta parte fica vazia.");
    else if (N.erro.jogos) a.push("Jogos: " + N.erro.jogos);
    $("#negocio-avisos").innerHTML = a.map((t) => `<div class="aviso">${esc(t)}</div>`).join("");
  }

  /* ---------- números do mês ---------- */
  function numeros(el, compacto, irPara) {
    const t = totalMes(mesAtual()), cl = cliquesLoja(), cliques = Object.values(cl).reduce((s, v) => s + v, 0);
    const r = (N.medicao && N.medicao.resumo_30d) || {};
    const lancado = N.vendas && Object.keys(mesDados(mesAtual())).length > 0;
    const itens = [
      [N.vendas ? real.format(t.comissao) : "–", lancado ? "em comissões este mês" : "em comissões este mês (nada lançado)"],
      [N.vendas ? num.format(t.vendas) : "–", "vendas este mês"],
      [medicaoOk() ? num.format(cliques) : "–", "cliques para as lojas em 30 dias"],
      [medicaoOk() ? num.format(r.visits || 0) : "–", "visitas em 30 dias"],
      [N.jogos ? num.format(partidas30()) : "–", "partidas em 30 dias"],
      [N.jogos ? num.format(N.jogos.copa ? N.jogos.copa.votos : 0) : "–", "votos na Copa do Rock"]
    ];
    if (medicaoOk() && cliques && t.vendas) itens.splice(3, 0, [`${num.format(Math.round((t.vendas / cliques) * 1000) / 10)}%`, "das idas às lojas viraram venda (aprox.)"]);
    el.innerHTML = `<div class="numeros">${itens.map(([v, txt]) => `<div class="numero${irPara ? " clica" : ""}" ${irPara ? 'tabindex="0" role="button"' : ""}><b>${esc(v)}</b><span>${esc(txt)}</span></div>`).join("")}</div>`
      + (compacto ? "" : "");
    if (irPara) el.querySelectorAll(".numero").forEach((x) => x.addEventListener("click", irPara));
  }

  /* ---------- vendas: tabela editável ---------- */
  function desenharVendas() {
    const el = $("#ng-vendas");
    if (!N.vendas) { el.innerHTML = `<p class="dica">${N.erro.vendas === "chave" ? "Entre com a chave para ver e lançar." : esc(N.erro.vendas || "Carregando...")}</p>`; return; }
    const m = N.mes, dados = N.rascunho || JSON.parse(JSON.stringify(mesDados(m)));
    N.rascunho = dados;
    const lojas = [...new Set([...N.vendas.lojas, ...Object.keys(dados)])];
    const cl = cliquesLoja(), podeGravar = GH.Chave.aberta();
    const linhas = lojas.map((l) => {
      const v = dados[l] || {};
      return `<tr data-loja="${esc(l)}"><td>${esc(l)}</td>
        <td><input type="number" min="0" step="1" inputmode="numeric" data-campo="vendas" value="${esc(v.vendas ?? "")}" placeholder="0" aria-label="Vendas na ${esc(l)}"></td>
        <td><input type="number" min="0" step="0.01" inputmode="decimal" data-campo="comissao" value="${esc(v.comissao ?? "")}" placeholder="0,00" aria-label="Comissão na ${esc(l)} em reais"></td>
        <td class="num">${m === mesAtual() && medicaoOk() ? num.format(cl[l] || 0) : "–"}</td>
        <td><input type="text" data-campo="nota" value="${esc(v.nota ?? "")}" placeholder="opcional" aria-label="Nota sobre a ${esc(l)}"></td></tr>`;
    }).join("");
    const tot = Object.values(dados).reduce((s, v) => ({ vendas: s.vendas + (Number(v.vendas) || 0), comissao: s.comissao + (Number(v.comissao) || 0) }), { vendas: 0, comissao: 0 });
    const meses = Array.from({ length: 12 }, (_, i) => somaMes(mesAtual(), i - 11));
    const historico = meses.map((mm) => ({ nome: rotMes(mm), total: totalMes(mm).comissao }));
    el.innerHTML = `<div class="barra"><label class="inline">Mês <input type="month" id="ng-mes" value="${esc(m)}" max="${esc(mesAtual())}"></label>
        <span class="dica">${Object.keys(mesDados(m)).length ? "Lançado em " + esc(N.vendas.meses[m]._em || "") + (N.vendas.meses[m]._por ? " por " + esc(N.vendas.meses[m]._por) : "") : "Nada lançado neste mês ainda."}</span></div>
      <div class="rolagem"><table class="tab vendas"><thead><tr><th>Loja</th><th>Vendas</th><th>Comissão (R$)</th><th>Cliques (30 dias)</th><th>Nota</th></tr></thead>
      <tbody>${linhas}</tbody><tfoot><tr><th>Total</th><th>${num.format(tot.vendas)}</th><th>${real.format(tot.comissao)}</th><th></th><th></th></tr></tfoot></table></div>
      <div class="barra"><div class="inline-form"><input type="text" id="ng-nova-loja" placeholder="Outra loja ou fonte (ex.: Substack, merch)" aria-label="Nome de outra loja"><button class="sec" id="ng-add-loja" type="button">Adicionar</button></div>
        <button id="ng-salvar" type="button" ${podeGravar ? "" : "disabled title='Entre com a chave para salvar'"}>Salvar ${esc(rotMes(m))}</button></div>
      <h3 class="subtitulo">Comissões nos últimos 12 meses</h3><div id="ng-hist-vendas"></div>`;
    barrasH($("#ng-hist-vendas"), historico.filter((x) => x.total).length ? historico : [], "s3", "Nenhuma comissão lançada até agora. Quando você lançar um mês, ele aparece aqui.", (v) => real.format(v));
    $("#ng-mes").onchange = (ev) => { if (ev.target.value) { N.mes = ev.target.value; N.rascunho = null; desenharVendas(); } };
    el.querySelectorAll("tbody input").forEach((inp) => inp.addEventListener("input", () => {
      const loja = inp.closest("tr").dataset.loja, campo = inp.dataset.campo;
      const d = (N.rascunho[loja] ||= {});
      if (campo === "nota") d.nota = inp.value.slice(0, 200);
      else d[campo] = inp.value === "" ? undefined : Math.max(0, Number(inp.value));
    }));
    $("#ng-add-loja").onclick = () => {
      const nome = $("#ng-nova-loja").value.trim().slice(0, 40); if (!nome) return;
      if (!N.vendas.lojas.includes(nome)) N.vendas.lojas.push(nome);
      N.rascunho[nome] ||= {}; desenharVendas();
    };
    $("#ng-salvar").onclick = salvarMes;
  }

  async function salvarMes() {
    const m = N.mes, bt = $("#ng-salvar"); bt.disabled = true;
    const limpo = {};
    for (const [loja, v] of Object.entries(N.rascunho || {})) {
      if (loja.startsWith("_")) continue;
      const x = {};
      if (Number.isFinite(v.vendas)) x.vendas = Math.round(v.vendas);
      if (Number.isFinite(v.comissao)) x.comissao = Math.round(v.comissao * 100) / 100;
      if (v.nota) x.nota = v.nota;
      if (Object.keys(x).length) limpo[loja] = x;
    }
    const quem = sessionStorage.getItem("awhuuu-painel-usuario") || "painel";
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      try {
        const r = await GH.comSha("cerebro", ARQ_VENDAS);
        const atual = r.texto ? JSON.parse(r.texto) : { lojas: [], meses: {}, historico: [] };
        atual.meses ||= {}; atual.historico ||= []; atual.lojas = [...new Set([...(atual.lojas || []), ...N.vendas.lojas])];
        if (Object.keys(limpo).length) atual.meses[m] = { ...limpo, _em: new Date().toLocaleString("pt-BR", { timeZone: C.fuso }), _por: quem };
        else delete atual.meses[m];
        const t = Object.values(limpo).reduce((s, v) => s + (v.comissao || 0), 0);
        atual.historico.unshift({ em: new Date().toISOString(), por: quem, mes: m, resumo: `${Object.keys(limpo).length} lojas, ${real.format(t)}` });
        atual.historico = atual.historico.slice(0, 200);
        await GH.gravar("cerebro", ARQ_VENDAS, JSON.stringify(atual, null, 1) + "\n", r.sha, `Painel: vendas de ${m} (${quem})`);
        N.vendas = atual; N.rascunho = null;
        aviso(`Vendas de ${rotMes(m)} salvas.`, "ok"); desenhar(); return;
      } catch (e) {
        if (e.status === 409 && tentativa < 2) continue;
        aviso("Não salvou: " + e.message, "erro"); bt.disabled = false; return;
      }
    }
  }
  function aviso(t, tipo) { const a = $("#aviso"); a.textContent = t; a.className = "aviso " + (tipo || ""); a.hidden = false; clearTimeout(aviso._t); aviso._t = setTimeout(() => { a.hidden = true; }, 7000); }

  /* ---------- visitas e cliques ---------- */
  function desenharMedicao() {
    const md = N.medicao, ok = medicaoOk();
    const vazio = N.erro.medicao === "chave" ? "Entre com a chave para ver." : (md && md.status === "sem_chave") ? "Falta ligar o Umami (segredo UMAMI_API_KEY)." : "Sem dados ainda.";
    $("#ng-atualizado").textContent = md && md.gerado ? `visitas lidas ${haQuanto(md.gerado)}` : "";
    const cl = ok ? md.cliques_lojas : [];
    // junta as lojas do catálogo de vendas para mostrar zero com honestidade
    const lojas = N.vendas ? N.vendas.lojas : [];
    const mapa = Object.fromEntries(lojas.map((l) => [l, 0])); for (const x of cl) mapa[x.nome] = x.total;
    barrasH($("#ng-cliques"), ok ? Object.entries(mapa).map(([nome, total]) => ({ nome, total })).sort((a, b) => b.total - a.total) : [], "s2",
      ok ? "Ninguém clicou para uma loja nos últimos 30 dias." : vazio);
    barrasH($("#ng-produtos"), ok ? md.cliques_produtos.slice(0, 10) : [], "s2", ok ? "Nenhum produto clicado nos últimos 30 dias." : vazio);
    barrasH($("#ng-paginas"), ok ? md.paginas_top.slice(0, 10) : [], "s1", ok ? "Sem visitas registradas." : vazio);
    barrasH($("#ng-origens"), ok ? md.origens.slice(0, 8) : [], "s1", ok ? "Sem origens registradas." : vazio);
    const elv = $("#ng-visitas");
    if (!ok || !md.por_dia.length) { elv.innerHTML = `<p class="dica">${esc(ok ? "Sem visitas registradas no período." : vazio)}</p>`; $("#ng-visitas-sub").textContent = ""; return; }
    const mapaDias = Object.fromEntries(md.por_dia.map((p) => [p.dia, { v: p.visitas, pv: p.paginas_vistas }]));
    const serie = serieDias(mapaDias, C.diasNegocio || 30);
    const r = md.resumo_30d || {};
    $("#ng-visitas-sub").textContent = `${num.format(r.visits || 0)} visitas e ${num.format(r.pageviews || 0)} páginas vistas em 30 dias`;
    barrasDia(elv, serie, "s1", "Visitas", (p) => `Páginas vistas: ${num.format(p.pv || 0)}`);
  }

  /* ---------- jogos ---------- */
  function desenharJogos() {
    const el = $("#ng-jogos"), j = N.jogos;
    if (!j) { el.innerHTML = `<p class="dica">${esc(N.erro.jogos === "falta" ? "Falta liberar a leitura do resumo dos jogos no banco." : N.erro.jogos || "Carregando...")}</p>`; $("#ng-jogos-sub").textContent = ""; return; }
    const tot = partidas30();
    $("#ng-jogos-sub").textContent = `${num.format(tot)} partidas nos últimos ${j.dias} dias · lido agora do banco`;
    const mapa = {}; for (const p of j.por_dia) { const m = (mapa[p.dia] ||= { v: 0, por: {} }); m.v += p.partidas; m.por[p.jogo] = p.partidas; }
    const serie = serieDias(mapa, j.dias);
    const linhas = Object.keys(C.jogos).map((id) => {
      const t = j.total.find((x) => x.jogo === id) || {};
      const top = j.top.filter((x) => x.jogo === id);
      return `<tr><td>${esc(nomeJogo(id))}</td><td class="num">${num.format(t.partidas || 0)}</td><td class="num">${num.format(t.jogadores || 0)}</td>
        <td class="num">${t.melhor != null ? num.format(t.melhor) : "–"}</td><td>${t.ultima ? esc(haQuanto(t.ultima)) : "nunca"}</td>
        <td>${top.length ? top.map((x, i) => `${i + 1}. ${esc(x.apelido)} (${num.format(x.pontos)})`).join("<br>") : '<span class="dica">ninguém ainda</span>'}</td></tr>`;
    }).join("");
    el.innerHTML = (tot ? `<div id="ng-jogos-graf"></div>` : `<p class="dica">Nenhuma partida registrada nos últimos ${j.dias} dias. O ranking só conta as versões novas dos jogos depois que elas entram no ar.</p>`)
      + `<div class="rolagem"><table class="tab"><thead><tr><th>Jogo</th><th>Partidas</th><th>Jogadores</th><th>Melhor</th><th>Última</th><th>Top 5 da edição atual</th></tr></thead><tbody>${linhas}</tbody></table></div>`
      + `<p class="dica">Copa do Rock (votação antiga): ${num.format(j.copa.votos)} votos de ${num.format(j.copa.pessoas)} pessoas no total.</p>`;
    if (tot) barrasDia($("#ng-jogos-graf"), serie, "s3", "Partidas", (p) => Object.entries(p.por || {}).map(([k, v]) => `${esc(nomeJogo(k))}: ${v}`).join("<br>"));
  }

  function desenhar() {
    if (!$("#aba-negocio")) return;
    avisos();
    numeros($("#ng-numeros"));
    desenharVendas(); desenharMedicao(); desenharJogos();
  }

  /* bloco da visão geral */
  function resumo(el, ir) { numeros(el, true, ir); }

  window.PainelNegocio = { carregar, desenhar, resumo, _estado: N };
})();
