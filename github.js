/* Conversa com o GitHub direto do navegador e guarda a chave trancada com PIN (WebCrypto). */
(function () {
  const API = "https://api.github.com";
  const GUARDA = "awhuuu-painel-chave";
  let token = sessionStorage.getItem("awhuuu-painel-sessao") || "";

  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const deb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function chaveDoPin(pin, sal) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: sal, iterations: 310000, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  const Chave = {
    guardada: () => !!localStorage.getItem(GUARDA),
    aberta: () => !!token,
    async guardar(tk, pin) {
      const sal = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      const k = await chaveDoPin(pin, sal);
      const cifra = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(tk));
      localStorage.setItem(GUARDA, JSON.stringify({ v: 1, sal: b64(sal), iv: b64(iv), dado: b64(cifra) }));
      token = tk; sessionStorage.setItem("awhuuu-painel-sessao", tk);
    },
    async abrir(pin) {
      const g = JSON.parse(localStorage.getItem(GUARDA));
      const k = await chaveDoPin(pin, deb64(g.sal));
      const claro = await crypto.subtle.decrypt({ name: "AES-GCM", iv: deb64(g.iv) }, k, deb64(g.dado)); // PIN errado = erro
      token = new TextDecoder().decode(claro); sessionStorage.setItem("awhuuu-painel-sessao", token);
    },
    trancar() { token = ""; sessionStorage.removeItem("awhuuu-painel-sessao"); },
    esquecer() { Chave.trancar(); localStorage.removeItem(GUARDA); }
  };

  async function chamar(caminho, { metodo = "GET", corpo, cru = false } = {}) {
    const cab = { Accept: cru ? "application/vnd.github.raw+json" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (token) cab.Authorization = "Bearer " + token;
    if (corpo !== undefined) cab["Content-Type"] = "application/json";
    const r = await fetch(API + caminho, { method: metodo, headers: cab, body: corpo === undefined ? undefined : JSON.stringify(corpo), cache: "no-store" });
    if (r.status === 204) return null;
    const txt = await r.text();
    if (!r.ok) {
      const e = new Error(msgErro(r.status, txt)); e.status = r.status; throw e;
    }
    return cru ? txt : (txt ? JSON.parse(txt) : null);
  }

  function msgErro(status, txt) {
    let m = ""; try { m = JSON.parse(txt).message || ""; } catch (_) {}
    if (status === 401) return "A chave não foi aceita (vencida ou errada).";
    if (status === 403 && /rate limit/i.test(m)) return "O GitHub pediu uma pausa: muitas leituras sem chave. Entre com a chave ou espere uma hora.";
    if (status === 403) return "A chave não tem permissão para isso. " + m;
    if (status === 404) return "Não encontrado (ou a chave não alcança esse repositório).";
    if (status === 409) return "Alguém mudou o arquivo ao mesmo tempo. Tente de novo.";
    return `Erro ${status}: ${m}`;
  }

  const P = () => window.PAINEL;
  const rp = (qual) => `/repos/${P().dono}/${P()[qual]}`;
  const utf8b64 = (s) => { const b = new TextEncoder().encode(s); let t = ""; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(t); };
  const b64utf8 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, "")), (c) => c.charCodeAt(0)));

  const GH = {
    Chave,
    texto: (qual, arq) => chamar(`${rp(qual)}/contents/${arq}?ref=main`, { cru: true }),
    async json(qual, arq) { return JSON.parse(await GH.texto(qual, arq)); },
    /* arquivo pequeno com sha, para gravar depois */
    async comSha(qual, arq) {
      try {
        const d = await chamar(`${rp(qual)}/contents/${arq}?ref=main`);
        return { sha: d.sha, texto: b64utf8(d.content) };
      } catch (e) { if (e.status === 404) return { sha: null, texto: null }; throw e; }
    },
    /* arquivo binário (foto): conteúdo em base64, para virar data: na tela */
    async base64(qual, arq) { const d = await chamar(`${rp(qual)}/contents/${arq}?ref=main`); return { sha: d.sha, b64: (d.content || "").replace(/\n/g, "") }; },
    gravarBase64: (qual, arq, b64, sha, mensagem) =>
      chamar(`${rp(qual)}/contents/${arq}`, { metodo: "PUT", corpo: { message: mensagem, content: b64, branch: "main", ...(sha ? { sha } : {}) } }),
    gravar: (qual, arq, texto, sha, mensagem) =>
      chamar(`${rp(qual)}/contents/${arq}`, { metodo: "PUT", corpo: { message: mensagem, content: utf8b64(texto), branch: "main", ...(sha ? { sha } : {}) } }),
    fluxos: (qual) => chamar(`${rp(qual)}/actions/workflows?per_page=100`),
    rodadas: (qual, n = 100) => chamar(`${rp(qual)}/actions/runs?per_page=${n}&exclude_pull_requests=true`),
    rodadasDe: (qual, arq, n = 12) => chamar(`${rp(qual)}/actions/workflows/${arq}/runs?per_page=${n}`),
    rodar: (qual, arq) => chamar(`${rp(qual)}/actions/workflows/${arq}/dispatches`, { metodo: "POST", corpo: { ref: "main" } }),
    pausar: (qual, arq) => chamar(`${rp(qual)}/actions/workflows/${arq}/disable`, { metodo: "PUT" }),
    religar: (qual, arq) => chamar(`${rp(qual)}/actions/workflows/${arq}/enable`, { metodo: "PUT" }),
    eu: () => chamar(`/user`)
  };
  window.GH = GH;
})();
