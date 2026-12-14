/* Painel do AWHUUU: configuração. Pode editar à vontade (nomes, ordem, ligações do mapa).
   Nada aqui é segredo: a chave fica só no navegador, trancada com o PIN. */
window.PAINEL = {
  dono: "evandroluisteixeira",
  site: "awhuuu-site",      // repositório público do site e dos robôs
  cerebro: "awhuuu-cerebro", // repositório privado (PAINEL, saúde, pedidos do Muse)
  fuso: "America/Sao_Paulo",
  diasFaixa: 14,

  redes: {
    instagram: { nome: "Instagram", classe: "s1" },
    facebook:  { nome: "Facebook",  classe: "s2" },
    tiktok:    { nome: "TikTok",    classe: "s3" }
  },

  /* Mapa dos robôs: três colunas (entradas, robôs, saídas). "liga" diz para onde cada coisa vai. */
  mapa: {
    entradas: [
      { id: "materias", nome: "Matérias" },
      { id: "achados", nome: "Achados do lobo" },
      { id: "avulsos", nome: "Posts avulsos" },
      { id: "lojas", nome: "Lojas parceiras" },
      { id: "fontes", nome: "Fontes de shows" },
      { id: "painel", nome: "Este painel" }
    ],
    robos: [
      { repo: "site", arquivo: "espera.yml", nome: "Matérias na espera", horas_max: 8, recebe: ["materias"], liga: ["site"] },
      { repo: "site", arquivo: "deploy.yml", nome: "Publicar o site", horas_max: 8, recebe: ["materias", "achados"], liga: ["site"] },
      { repo: "site", arquivo: "publicar.yml", nome: "Publicar nas redes", horas_max: 8, recebe: ["materias", "achados", "avulsos", "painel"], liga: ["buffer"] },
      { repo: "site", arquivo: "garimpo.yml", nome: "Garimpo do lobo", horas_max: 100, recebe: ["lojas"], liga: ["achados", "site"] },
      { repo: "site", arquivo: "precos.yml", nome: "Preços e estoque", horas_max: 100, recebe: ["lojas"], liga: ["site"] },
      { repo: "site", arquivo: "shopee.yml", nome: "Vitrine Shopee", horas_max: 192, recebe: ["lojas"], liga: ["site"] },
      { repo: "site", arquivo: "shopee-precos.yml", nome: "Preços da Shopee", horas_max: 100, recebe: ["lojas"], liga: ["site"] },
      { repo: "site", arquivo: "busca-magalu.yml", nome: "Buscar na Magalu", horas_max: 0, recebe: ["lojas"], liga: ["site"] },
      { repo: "site", arquivo: "videos-presentes.yml", nome: "Vídeos de presente", horas_max: 0, recebe: ["lojas"], liga: ["site"] },
      { repo: "site", arquivo: "agenda.yml", nome: "Agenda de shows", horas_max: 192, recebe: ["fontes"], liga: ["site"] },
      { repo: "site", arquivo: "bilhete.yml", nome: "Bilhete do Lobo", horas_max: 192, recebe: ["fontes"], liga: ["substack"] },
      { repo: "site", arquivo: "bonde.yml", nome: "Último Bonde", horas_max: 192, recebe: ["fontes"], liga: ["avulsos", "substack"] },
      { repo: "site", arquivo: "carta.yml", nome: "Carta mensal", horas_max: 800, recebe: ["materias"], liga: ["substack"] },
      { repo: "cerebro", arquivo: "saude.yml", nome: "Painel de saúde", horas_max: 30, recebe: ["site"], liga: ["saude"] },
      { repo: "cerebro", arquivo: "copia-drive.yml", nome: "Cópia para o Drive", horas_max: 0, recebe: [], liga: ["drive"] },
      { repo: "cerebro", arquivo: "copia-merch.yml", nome: "Artes do merch", horas_max: 0, recebe: [], liga: ["drive"] }
    ],
    saidas: [
      { id: "site", nome: "Site awhuuu.com.br" },
      { id: "buffer", nome: "Buffer", liga: ["instagram", "facebook", "tiktok"] },
      { id: "instagram", nome: "Instagram" },
      { id: "facebook", nome: "Facebook" },
      { id: "tiktok", nome: "TikTok" },
      { id: "substack", nome: "Substack e e-mail" },
      { id: "saude", nome: "Saúde (cérebro)" },
      { id: "drive", nome: "Google Drive" }
    ]
  },

  blocosPadrao: ["numeros", "faixa", "prazos", "robos", "mudancas"]
};
