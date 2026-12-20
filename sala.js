/* Painel do AWHUUU: aba Sala de reunião.
   A equipe de produção (gente comum da cena, inventada; docs/equipe/PERSONAGENS.md) com ficha, foto e um relatório curto de cada um.
   Lê equipe/equipe.json, o quadro (painel/dados/quadro.json, via PainelProducao) e o diário do mês (equipe/diario/AAAA-MM.md).
   Grava só a foto (equipe/fotos/<papel>.<ext>) e o campo "foto"/"recado" no equipe.json. Pedido do Evandro, 20/12/2026 00h42. */
(function () {
  "use strict";
  const C = window.PAINEL, GH = window.GH;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ARQ_EQUIPE = "equipe/equipe.json";
  const GUARDA = "awhuuu-painel-sala";
  const fDH = new Intl.DateTimeFormat("pt-BR", { timeZone: C.fuso, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const S = { equipe: null, sha: null, diario: [], fotos: {}, erro: "", ordem: [], slide: 0, apresentando: false };
  try { S.ordem = JSON.parse(localStorage.getItem(GUARDA) || "{}").ordem || []; } catch (_) {}
  const guardar = () => { try { localStorage.setItem(GUARDA, JSON.stringify({ ordem: S.ordem })); } catch (_) {} };

  function aviso(texto, tipo = "") {
    const a = $("#aviso"); a.className = "aviso " + tipo; a.textContent = texto; a.hidden = !texto;
    if (tipo === "ok") setTimeout(() => { if (a.textContent === texto) a.hidden = true; }, 9000);
  }
  const data = (s) => { if (!s) return null; s = String(s); if (/^\d{4}-\d{2}$/.test(s)) s += "-01"; if (s.length === 10) s += "T12:00"; return new Date(s.slice(0, 16) + ":00-03:00"); };
  const rot = (s) => (data(s) ? fDH.format(data(s)).replace(",", "").replace(" 12:00", "") : "");
  const iniciais = (n) => String(n || "?").split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase();
  const primeiro = (n) => String(n || "").split(/\s+/)[0];

  async function carregar() {
    S.erro = "";
    if (!GH.Chave.aberta()) { S.equipe = null; S.erro = "chave"; return; }
    try {
      const r = await GH.comSha("cerebro", ARQ_EQUIPE);
      S.sha = r.sha; S.equipe = JSON.parse(r.texto);
    } catch (e) { S.equipe = null; S.erro = e.message; return; }
    const mes = new Intl.DateTimeFormat("en-CA", { timeZone: C.fuso }).format(new Date()).slice(0, 7);
    try { S.diario = (await GH.texto("cerebro", `equipe/diario/${mes}.md`)).split("\n").filter((l) => l.startsWith("- ")); }
    catch (_) { S.diario = []; }
    await Promise.all(S.equipe.papeis.filter((p) => p.foto && !S.fotos[p.papel]).map(async (p) => {
      try { const f = await GH.base64("cerebro", p.foto); S.fotos[p.papel] = `data:${tipoImg(p.foto)};base64,${f.b64}`; } catch (_) {}
    }));
  }
  const tipoImg = (arq) => ({ webp: "image/webp", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" }[arq.split(".").pop().toLowerCase()] || "image/webp");

  /* relatório de cada um, montado do quadro e do diário */
  function relatorio(p) {
    const q = window.PainelProducao?._estado?.quadro;
    const pecas = (q?.pecas || []).filter((x) => x.papel === p.papel);
    const agora = Date.now(), semana = agora + 7 * 864e5;
    const nome = primeiro(p.personagem);
    return {
      emProducao: pecas.filter((x) => x.etapa === "em_producao"),
      atrasadas: pecas.filter((x) => x.atrasada),
      travadas: pecas.filter((x) => x.travada && !["publicada", "medida"].includes(x.etapa)),
      saem: pecas.filter((x) => data(x.data) && data(x.data) >= agora && data(x.data) < semana),
      aFazer: pecas.filter((x) => x.etapa === "aprovada"),
      feitos: S.diario.filter((l) => l.includes(`[${nome}]`)).slice(-4).reverse().map((l) => l.replace(/^- /, "").replace(`[${nome}] `, "")),
    };
  }

  function foto(p, grande) {
    const src = S.fotos[p.papel];
    return src ? `<img class="sala-foto${grande ? " g" : ""}" src="${src}" alt="Retrato de ${esc(p.personagem)}">`
      : `<div class="sala-foto vazia${grande ? " g" : ""}" style="--cor:${esc(p.cor || "#888")}" aria-hidden="true">${esc(iniciais(p.personagem))}</div>`;
  }
  const lista = (itens, vazio) => itens.length ? `<ul class="sala-lista">${itens.map((x) => `<li>${x}</li>`).join("")}</ul>` : `<p class="dica">${esc(vazio)}</p>`;
  const itemPeca = (x) => `${esc(x.titulo)}${x.data ? ` <small>· sai ${esc(rot(x.data))}</small>` : x.prazo ? ` <small>· prazo ${esc(rot(x.prazo))}</small>` : ""}`;

  function cartao(p) {
    const r = relatorio(p), situacao = p.ativo ? `trabalha com: ${esc(p.quem_trabalha || "—")}` : "VAGO (modo mínimo)";
    const alerta = r.atrasadas.length ? `<span class="marca-peca m-atraso">${r.atrasadas.length} atrasada(s)</span>` : r.travadas.length ? `<span class="marca-peca m-trava">${r.travadas.length} travada(s)</span>` : `<span class="marca-peca m-ok">em dia</span>`;
    return `<article class="sala-cartao" draggable="true" data-papel="${esc(p.papel)}" style="--cor:${esc(p.cor || "#888")}">
      <header>${foto(p)}<div><h3>${esc(p.personagem)}${p.idade ? `, ${p.idade}` : ""}</h3><p class="dica">${esc(p.nome)} · ${situacao}</p>${alerta}</div></header>
      ${p.recado ? `<blockquote class="sala-recado">${esc(p.recado)}</blockquote>` : ""}
      <div class="sala-cols">
        <div><h4>Na mesa agora</h4>${lista(r.emProducao.map(itemPeca), "nada em produção")}</div>
        <div><h4>Sai nos próximos 7 dias</h4>${lista(r.saem.map(itemPeca), "nada marcado")}</div>
      </div>
      ${r.atrasadas.length || r.travadas.length ? `<div><h4>Precisa de atenção</h4>${lista([...r.atrasadas, ...r.travadas.filter((x) => !r.atrasadas.includes(x))].map((x) => `${itemPeca(x)}${x.bloqueio ? `<br><small class="erro">${esc(x.bloqueio)}</small>` : ""}`), "")}</div>` : ""}
      <div><h4>Últimas entregas</h4>${lista(r.feitos.map(esc), "nada no diário deste mês ainda")}</div>
      <details><summary>Ficha</summary>
        <p><b>De onde vem:</b> ${esc(p.origem || "")}</p><p>${esc(p.historia || "")}</p>
        <p><b>O lado bom:</b> ${esc(p.bom || "")}</p><p><b>O lado ruim:</b> ${esc(p.ruim || "")}</p>
        <p><b>A regra:</b> ${esc(p.regra || "")}</p>
        ${(p.ferramentas || []).length ? `<p><b>Ferramentas:</b> ${p.ferramentas.map(esc).join(", ")}</p>` : ""}
        <p class="dica">${r.aFazer.length} peça(s) aprovada(s) esperando a vez.</p>
      </details>
      <div class="botoes"><button class="sec mini" data-foto="${esc(p.papel)}">Trocar foto</button><button class="sec mini" data-recado="${esc(p.papel)}">Recado da semana</button></div>
    </article>`;
  }

  function ordenados() {
    const ps = [...(S.equipe?.papeis || [])];
    return ps.sort((a, b) => (S.ordem.indexOf(a.papel) + 1 || 99) - (S.ordem.indexOf(b.papel) + 1 || 99));
  }

  function pauta(el) {
    const q = window.PainelProducao?._estado?.quadro, ps = q?.pecas || [];
    const mes = new Intl.DateTimeFormat("en-CA", { timeZone: C.fuso }).format(new Date()).slice(0, 7);
    const doDiretor = ps.filter((x) => x.papel === "diretor" && ["aprovada", "em_producao"].includes(x.etapa));
    el.innerHTML = `<div class="cab"><h2>Pauta da reunião</h2><span class="sub">${q ? "quadro de " + esc(rot(q.gerado_em)) : ""}</span></div>
      <p><b>Meta do mês:</b> ${esc(q?.meta_do_mes?.[mes] || "sem meta definida")}</p>
      <div class="numeros">
        <div class="numero"><b>${ps.filter((x) => x.atrasada).length}</b><span>peças atrasadas</span></div>
        <div class="numero"><b>${ps.filter((x) => x.travada && !["publicada", "medida"].includes(x.etapa)).length}</b><span>travadas</span></div>
        <div class="numero"><b>${doDiretor.length}</b><span>decisões suas</span></div>
      </div>
      ${doDiretor.length ? `<h4>Para o Diretor</h4>${lista(doDiretor.map((x) => `${esc(x.titulo)}${x.nota ? `<br><small>${esc(x.nota)}</small>` : ""}`), "")}` : ""}
      <div class="botoes"><button id="sala-apresentar">Apresentação: um de cada vez</button></div>`;
    $("#sala-apresentar", el).onclick = () => { S.apresentando = true; S.slide = 0; desenhar(); };
  }

  function apresentacao(sec) {
    const ps = ordenados().filter((p) => p.papel !== "diretor"), p = ps[S.slide % ps.length], r = relatorio(p);
    sec.innerHTML = `<div class="sala-slide" style="--cor:${esc(p.cor || "#888")}">
      <div class="sala-slide-topo"><button class="sec" id="sl-sair">Sair da apresentação</button><span class="dica">${S.slide + 1} de ${ps.length} · setas do teclado para passar</span></div>
      <div class="sala-slide-corpo">${foto(p, true)}
        <div><p class="dica">${esc(p.nome)}</p><h2 class="sala-nome">${esc(p.personagem)}</h2>
          ${p.recado ? `<blockquote class="sala-recado">${esc(p.recado)}</blockquote>` : `<p class="dica">${esc(p.historia || "")}</p>`}
          <div class="numeros">
            <div class="numero"><b>${r.emProducao.length}</b><span>na mesa</span></div>
            <div class="numero"><b>${r.saem.length}</b><span>saem em 7 dias</span></div>
            <div class="numero"><b>${r.atrasadas.length}</b><span>atrasadas</span></div>
            <div class="numero"><b>${r.aFazer.length}</b><span>na fila de trabalho</span></div>
          </div>
          <h4>O que entregou</h4>${lista(r.feitos.map(esc), "nada no diário deste mês ainda")}
          <h4>O que vem</h4>${lista([...r.emProducao, ...r.saem.filter((x) => !r.emProducao.includes(x))].slice(0, 5).map(itemPeca), "nada marcado")}
        </div></div>
      <div class="botoes sala-nav"><button class="sec" id="sl-ant">← anterior</button><button id="sl-prox">próximo →</button></div></div>`;
    $("#sl-sair", sec).onclick = () => { S.apresentando = false; desenhar(); };
    $("#sl-ant", sec).onclick = () => { S.slide = (S.slide - 1 + ps.length) % ps.length; desenhar(); };
    $("#sl-prox", sec).onclick = () => { S.slide = (S.slide + 1) % ps.length; desenhar(); };
  }
  document.addEventListener("keydown", (ev) => {
    if (!S.apresentando || $("#aba-sala")?.hidden) return;
    if (ev.key === "ArrowRight") $("#sl-prox")?.click();
    else if (ev.key === "ArrowLeft") $("#sl-ant")?.click();
    else if (ev.key === "Escape") $("#sl-sair")?.click();
  });

  async function gravarEquipe(papel, mud, msg) {
    const r = await GH.comSha("cerebro", ARQ_EQUIPE), doc = JSON.parse(r.texto);
    Object.assign(doc.papeis.find((x) => x.papel === papel), mud);
    await GH.gravar("cerebro", ARQ_EQUIPE, JSON.stringify(doc, null, 2) + "\n", r.sha, `Painel: ${msg}`);
    Object.assign(S.equipe.papeis.find((x) => x.papel === papel), mud);
  }

  function trocarFoto(papel) {
    const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/webp,image/png,image/jpeg";
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      if (f.size > 900 * 1024) { aviso("A foto passa de 900 KB. Use uma menor (o ideal é um quadrado de 512 px).", "erro"); return; }
      const ext = (f.name.split(".").pop() || "webp").toLowerCase(), arq = `equipe/fotos/${papel}.${ext}`;
      const dataUrl = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(f); });
      try {
        let sha = null; try { sha = (await GH.base64("cerebro", arq)).sha; } catch (_) {}
        await GH.gravarBase64("cerebro", arq, dataUrl.split(",")[1], sha, `foto de ${papel}`);
        await gravarEquipe(papel, { foto: arq }, `foto de ${papel}`);
        S.fotos[papel] = dataUrl; aviso("Foto trocada.", "ok"); desenhar();
      } catch (e) { aviso("Não trocou a foto: " + e.message, "erro"); }
    };
    inp.click();
  }

  function escreverRecado(papel) {
    const p = S.equipe.papeis.find((x) => x.papel === papel), g = $("#gaveta");
    g.innerHTML = `<button class="sec fecha" data-fecha>Fechar</button><h2>Recado da semana: ${esc(p.personagem)}</h2>
      <p class="dica">Uma frase, na voz dele ou dela. Cada um atualiza na própria rodada; você também pode escrever.</p>
      <label>Recado <textarea id="rc-texto" rows="3">${esc(p.recado || "")}</textarea></label>
      <div class="botoes"><button id="rc-salvar">Salvar</button></div>`;
    g.hidden = false;
    $("[data-fecha]", g).onclick = () => { g.hidden = true; };
    $("#rc-salvar", g).onclick = async () => {
      try { await gravarEquipe(papel, { recado: $("#rc-texto", g).value.trim() }, `recado de ${papel}`); g.hidden = true; aviso("Recado salvo.", "ok"); desenhar(); }
      catch (e) { aviso("Não salvou: " + e.message, "erro"); }
    };
  }

  function desenhar() {
    const sec = $("#aba-sala"); if (!sec) return;
    if (!S.equipe) { sec.innerHTML = `<div class="cartao"><p class="vazio">${S.erro === "chave" ? "A sala de reunião vem do cérebro (privado). Entre com a chave para ver." : esc(S.erro || "Carregando…")}</p></div>`; return; }
    if (S.apresentando) { apresentacao(sec); return; }
    sec.innerHTML = `<div class="cartao" id="sala-pauta"></div>
      <p class="dica" style="margin:0 0 10px">Arraste os cartões para mudar a ordem (fica guardada neste navegador). "Ficha" abre a história de cada um.</p>
      <div class="sala-grade">${ordenados().map(cartao).join("")}</div>`;
    pauta($("#sala-pauta", sec));
    $$("[data-foto]", sec).forEach((b) => b.onclick = () => trocarFoto(b.dataset.foto));
    $$("[data-recado]", sec).forEach((b) => b.onclick = () => escreverRecado(b.dataset.recado));
    $$(".sala-cartao", sec).forEach((c) => {
      c.ondragstart = (ev) => ev.dataTransfer.setData("text/plain", c.dataset.papel);
      c.ondragover = (ev) => { ev.preventDefault(); c.classList.add("alvo"); };
      c.ondragleave = () => c.classList.remove("alvo");
      c.ondrop = (ev) => {
        ev.preventDefault(); c.classList.remove("alvo");
        const de = ev.dataTransfer.getData("text/plain"), para = c.dataset.papel; if (!de || de === para) return;
        const ordem = ordenados().map((p) => p.papel), i = ordem.indexOf(de); ordem.splice(i, 1); ordem.splice(ordem.indexOf(para), 0, de);
        S.ordem = ordem; guardar(); desenhar();
      };
    });
  }

  window.PainelSala = { carregar, desenhar, _estado: S };
})();
