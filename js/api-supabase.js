/* api-supabase.js — window.api em modo "só Meta".
   Os números vêm de painel.meta_insights (sincronizado do Meta Ads pela edge function meta-sync).
   Faturamento e compras = o que o Meta atribui aos anúncios (pixel + API de Conversões da Greenn).
   Projetos, contas, produtos, custos e imposto: js/projetos.js (sem migração no banco).
   Sem sessão (ou sem acesso em painel.usuarios) a página vai para o login. */
import * as P from './painel-api.js'
import { PROJETOS } from './projetos.js'

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100
const n0 = (v) => Number(v) || 0
const pad = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const dataOk = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
const irParaLogin = () => location.replace('login.html')
const div = (a, b) => (b ? a / b : null)
const SEM_PRODUTO = '(sem produto)'
const SEM_CONEXAO = 'Não foi possível conectar. Tente de novo.'
// rede fora ou servidor com problema (status 0 / 5xx / fetch falhou) — diferente de senha errada
const erroDeRede = (e) => !!e && (e.status === 0 || e.status >= 500 || /failed to fetch|load failed|networkerror|network request|timeout|retryable/i.test(`${e.name || ''} ${e.message || ''}`))
const normal = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()

/* ---------- mapa estático de projetos ---------- */
const CONTAS = new Map()      // act_... -> { conta, projeto }
const PRODUTOS = new Map()    // id -> { produto, projeto }
for (const pr of PROJETOS) {
  for (const c of pr.contas) CONTAS.set(c.id, { conta: c, projeto: pr })
  for (const p of pr.produtos) PRODUTOS.set(p.id, { produto: p, projeto: pr })
}
// produto da linha: conta inteira de um produto, ou pelo nome da campanha (null = sem produto)
function produtoDe(contaId, campanha) {
  const c = CONTAS.get(contaId)?.conta
  if (!c) return null
  if (c.produto) return c.produto
  const nome = normal(campanha)
  for (const r of c.regras || []) if (r.trechos.some((t) => nome.includes(normal(t)))) return r.produto
  return null
}
const nomeProduto = (id) => (id ? PRODUTOS.get(id)?.produto.nome || id : SEM_PRODUTO)

/* ---------- projeto escolhido no seletor (null = todos) ---------- */
const CHAVE_PROJETO = 'painel.projeto'
let projeto = (() => {
  try { const v = localStorage.getItem(CHAVE_PROJETO); return v === 'all' ? null : PROJETOS.some((p) => p.id === v) ? v : PROJETOS[0]?.id ?? null } catch (e) { return PROJETOS[0]?.id ?? null }
})()
const projetosNoEscopo = () => (projeto === null ? PROJETOS : PROJETOS.filter((p) => p.id === projeto))

/* ---------- contas no banco (inativas ficam de fora) ---------- */
let inativas = new Set()
let contasBanco = []
async function lerContasBanco() {
  try { contasBanco = (await P.contasCadastradas()) || [] } catch (e) { contasBanco = [] }
  inativas = new Set(contasBanco.filter((c) => !c.ativa).map((c) => c.id))
  return contasBanco
}

/* ---------- leitura com cache curto ---------- */
const cache = new Map()
function lembrar(chave, fn, ms = 15000) {
  const c = cache.get(chave)
  if (c && Date.now() - c.t < ms) return c.p
  const p = fn().catch((e) => { cache.delete(chave); throw e })
  cache.set(chave, { t: Date.now(), p })
  return p
}
const limparCache = () => cache.clear()
let impostoPadrao = null
async function impostoGlobal() { if (impostoPadrao === null) { try { impostoPadrao = await P.impostoGlobal() } catch (e) { impostoPadrao = 0 } } return impostoPadrao }
async function impostoPorConta() {
  const padrao = await impostoGlobal()
  return (contaId) => { const pr = CONTAS.get(contaId)?.projeto; return pr && pr.imposto_pct != null ? pr.imposto_pct : padrao }
}

// contas do escopo (projeto + filtro de conta), sem as inativas
function contasDoFiltro(f = {}) {
  let ids = projetosNoEscopo().flatMap((p) => p.contas.map((c) => c.id)).filter((id) => !inativas.has(id))
  if (f.accountId && f.accountId !== 'all') ids = ids.filter((id) => id === f.accountId)
  return ids
}
function anterior(f) {
  const a = new Date(f.from + 'T00:00'), b = new Date(f.to + 'T00:00')
  const n = Math.round((b - a) / 864e5) + 1
  const pb = new Date(a); pb.setDate(pb.getDate() - 1)
  const pa = new Date(pb); pa.setDate(pa.getDate() - (n - 1))
  return { ...f, from: iso(pa), to: iso(pb) }
}
// linhas de insights do período, já com o produto e o filtro de produto aplicados
async function linhas(f) {
  if (!dataOk(f.from) || !dataOk(f.to)) return []
  const ids = contasDoFiltro(f)
  const rows = await lembrar('ins' + ids.join(',') + f.from + f.to, () => P.insights(ids, f.from, f.to))
  return rows
    .map((r) => ({ ...r, produto: produtoDe(r.conta_id, r.campaign_nome) }))
    .filter((r) => !f.productId || f.productId === 'all' || r.produto === f.productId)
}

/* ---------- somas ---------- */
// lucro = faturamento − gasto − imposto (% do faturamento) − custo do produto × compras
function somar(rows, imposto) {
  const t = { revenue: 0, spend: 0, purchases: 0, impressions: 0, clicks: 0, lpv: 0, ic: 0, productCosts: 0, taxes: 0 }
  for (const r of rows) {
    const rev = n0(r.valor_compras_meta), comp = n0(r.compras_meta)
    t.revenue += rev; t.spend += n0(r.gasto); t.purchases += comp
    t.impressions += n0(r.impressoes); t.clicks += n0(r.cliques_link); t.lpv += n0(r.landing_page_view); t.ic += n0(r.initiate_checkout)
    t.productCosts += comp * n0(PRODUTOS.get(r.produto)?.produto.custo)
    t.taxes += rev * n0(imposto(r.conta_id)) / 100
  }
  const profit = t.revenue - t.spend - t.taxes - t.productCosts
  return {
    revenue: r2(t.revenue), spend: r2(t.spend), purchases: Math.round(t.purchases * 100) / 100,
    taxes: r2(t.taxes), productCosts: r2(t.productCosts), profit: r2(profit),
    roas: div(t.revenue, t.spend), cpa: div(t.spend, t.purchases), avgTicket: div(t.revenue, t.purchases),
    roi: div(profit, t.spend), margin: div(profit, t.revenue),
    ctr: t.impressions ? (t.clicks / t.impressions) * 100 : null, cpc: div(t.spend, t.clicks),
    cpm: t.impressions ? (t.spend / t.impressions) * 1000 : null,
    impressions: t.impressions, clicks: t.clicks, lpv: t.lpv, ic: t.ic,
  }
}

/* ===================================================================== API usada pelas telas */
window.api = {
  async login(email, password) {
    email = String(email || '').trim()
    if (!/^\S+@\S+\.\S+$/.test(email) || !password) return { ok: false, error: 'E-mail ou senha incorretos.' }
    let res
    try { res = await P.entrar(email, password) } catch (e) { return { ok: false, error: SEM_CONEXAO } }
    const { data, error } = res || {}
    if (error || !data?.session) {
      if (erroDeRede(error)) return { ok: false, error: SEM_CONEXAO }
      const msg = /confirm/i.test(error?.message || '') ? 'Confirme o seu e-mail antes de entrar.' : 'E-mail ou senha incorretos.'
      return { ok: false, error: msg }
    }
    let acesso = null
    try { acesso = await P.meuAcesso() } catch (e) {
      if (erroDeRede(e)) return { ok: false, error: SEM_CONEXAO }   // não desloga por falha de rede
    }
    if (!acesso) { await P.sair(); return { ok: false, error: 'Este e-mail ainda não tem acesso ao painel.' } }
    return { ok: true, user: { name: nomeDe(data.user), email: data.user.email } }
  },
  async getUser() {
    const s = await P.sessao()
    if (!s) { irParaLogin(); return { name: '…', email: '' } }
    return { name: nomeDe(s.user), email: s.user.email }
  },
  now() { return new Date() },
  async logout() { try { await P.sair() } finally { irParaLogin() } },

  /* ----- projetos (fixos em js/projetos.js) ----- */
  async getProjects() { return PROJETOS.map((p) => ({ id: p.id, name: p.nome })) },
  getProject() { return projeto },
  getProjectName() { return projeto === null ? 'Todos os projetos' : PROJETOS.find((p) => p.id === projeto)?.nome || 'Projeto' },
  setProject(id) {
    projeto = id === 'all' || id === null ? null : PROJETOS.some((p) => p.id === id) ? id : projeto
    try { localStorage.setItem(CHAVE_PROJETO, projeto === null ? 'all' : projeto) } catch (e) { /* sem storage */ }
    limparCache()
    return projeto
  },

  async getFilterOptions() {
    await lerContasBanco()
    const prs = projetosNoEscopo()
    return {
      accounts: prs.flatMap((p) => p.contas).filter((c) => !inativas.has(c.id)).map((c) => ({ id: c.id, name: c.nome })),
      products: prs.flatMap((p) => p.produtos).map((p) => ({ id: p.id, name: p.nome })),
    }
  },

  /** Última sincronização do Meta nas contas do escopo (null = nunca). */
  async getLastSync() {
    const ids = new Set(contasDoFiltro())
    const datas = contasBanco.filter((c) => ids.has(c.id) && c.ultimo_sync).map((c) => new Date(c.ultimo_sync).getTime())
    return datas.length ? new Date(Math.max(...datas)).toISOString() : null
  },
  async syncNow() {
    let aviso = null
    try {
      const r = await P.sincronizarMeta({})
      if (r?.status === 'unauthorized') aviso = 'Números recarregados. Só a administradora sincroniza o Meta.'
      else if (r?.status === 'sem_contas') aviso = 'Números recarregados. Nenhuma conta ativa para sincronizar.'
      else if (r?.status === 'sem_token') aviso = 'Números recarregados. O token do Meta ainda não foi configurado.'
      else if (r && r.ok === false) aviso = 'Números recarregados, mas o Meta respondeu com erro em alguma conta.'
    } catch (e) { aviso = 'Números recarregados. Não foi possível falar com o Meta agora.' }
    limparCache(); await lerContasBanco()
    return { lastSync: await this.getLastSync(), aviso }
  },

  /** Avisos de primeiros passos do escopo atual. */
  async getSetup() {
    await lerContasBanco()
    const ids = projetosNoEscopo().flatMap((p) => p.contas.map((c) => c.id))
    const banco = new Map(contasBanco.map((c) => [c.id, c]))
    return {
      accounts: ids.length,
      notRegistered: ids.filter((id) => !banco.has(id)),
      inactive: ids.filter((id) => banco.get(id) && !banco.get(id).ativa).map((id) => CONTAS.get(id)?.conta.nome || id),
      metaSynced: ids.some((id) => banco.get(id)?.ultimo_sync),
      inactiveAll: ids.length > 0 && ids.every((id) => banco.get(id) && !banco.get(id).ativa),
      accountErrors: ids.map((id) => banco.get(id)).filter((c) => c && c.ativa && c.ultimo_erro)
        .map((c) => ({ id: c.id, name: CONTAS.get(c.id)?.conta.nome || c.nome || c.id, error: c.ultimo_erro })),
    }
  },

  /** Tudo do painel de uma vez:
   *  { current, previous, daily:[{date,revenue,spend}], funnel:[{key,label,value}], byProduct:[{id,name,count,revenue,spend}], topCampaigns:[...] } */
  async getDashboard(f, fDaily) {
    const imposto = await impostoPorConta()
    const fd = fDaily || f
    const [atual, ant, dia] = await Promise.all([linhas(f), linhas(anterior(f)), linhas(fd)])
    const c = somar(atual, imposto)
    const daily = []
    for (let d = new Date(fd.from + 'T00:00'); iso(d) <= fd.to; d.setDate(d.getDate() + 1)) daily.push({ date: iso(d), revenue: 0, spend: 0 })
    const idx = Object.fromEntries(daily.map((o, i) => [o.date, i]))
    for (const r of dia) { const i = idx[r.data]; if (i != null) { daily[i].revenue += n0(r.valor_compras_meta); daily[i].spend += n0(r.gasto) } }
    daily.forEach((o) => { o.revenue = r2(o.revenue); o.spend = r2(o.spend) })
    const grupo = (chave, nome) => {
      const m = new Map()
      for (const r of atual) {
        const k = chave(r) ?? ''
        const g = m.get(k) || { id: k, name: nome(r), count: 0, revenue: 0, spend: 0 }
        g.count += n0(r.compras_meta); g.revenue += n0(r.valor_compras_meta); g.spend += n0(r.gasto)
        m.set(k, g)
      }
      return [...m.values()].map((g) => ({ ...g, count: Math.round(g.count * 100) / 100, revenue: r2(g.revenue), spend: r2(g.spend) }))
    }
    const byProduct = grupo((r) => r.produto, (r) => nomeProduto(r.produto)).filter((g) => g.count > 0 || g.revenue > 0)
      .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
    const topCampaigns = grupo((r) => r.campaign_id, (r) => r.campaign_nome || r.campaign_id || '(sem nome)').filter((g) => g.revenue > 0)
      .sort((a, b) => b.revenue - a.revenue).slice(0, 5)
    return {
      current: c, previous: somar(ant, imposto), daily,
      funnel: [
        { key: 'clicks', label: 'Cliques no link', value: c.clicks },
        { key: 'lpv', label: 'Visualizações da página', value: c.lpv },
        { key: 'ic', label: 'Checkouts iniciados', value: c.ic },
        { key: 'purchase', label: 'Compras (Meta)', value: c.purchases },
      ],
      byProduct, topCampaigns,
    }
  },

  /** Tabela de campanhas / conjuntos / anúncios.
   *  [{ id, name, parentName, campaignName, product, status, budget, spend, purchases, revenue, profit, roas, cpa, ctr, cpc, cpm, impressions, clicks }] */
  async getCampaignTable(level, f) {
    const imposto = await impostoPorConta()
    const rows = await linhas(f)
    const ids = contasDoFiltro(f)
    const objs = await lembrar('obj' + ids.join(','), () => P.objetos(ids), 60000).catch(() => [])
    const obj = new Map((objs || []).map((o) => [o.id, o]))
    const chave = level === 'adset' ? 'adset_id' : level === 'ad' ? 'ad_id' : 'campaign_id'
    const nome = level === 'adset' ? 'adset_nome' : level === 'ad' ? 'ad_nome' : 'campaign_nome'
    const m = new Map()
    for (const r of rows) {
      const k = r[chave] || '(sem id)'
      if (!m.has(k)) m.set(k, { id: k, name: r[nome] || k, campaignName: r.campaign_nome || '', adsetName: r.adset_nome || '', adsetId: r.adset_id, produto: r.produto, rows: [] })
      m.get(k).rows.push(r)
    }
    return [...m.values()].map((g) => {
      const s = somar(g.rows, imposto)
      const o = obj.get(level === 'ad' ? g.adsetId : g.id)   // anúncio: usa o status do conjunto
      const st = o?.effective_status
      return {
        id: g.id, name: g.name, campaignName: g.campaignName,
        parentName: level === 'adset' ? g.campaignName : level === 'ad' ? g.adsetName : null,
        product: nomeProduto(g.produto),
        status: st ? (st === 'ACTIVE' ? 'ativa' : 'pausada') : 'sem_status',
        budget: level !== 'ad' && o?.orcamento_diario != null ? Number(o.orcamento_diario) : null,
        spend: s.spend, purchases: s.purchases, revenue: s.revenue, profit: s.profit, roas: s.roas, cpa: s.cpa,
        ctr: s.ctr, cpc: s.cpc, cpm: s.cpm, impressions: s.impressions, clicks: s.clicks,
      }
    })
  },

  /** Configurações (só leitura): [{ id, name, taxPct, products:[{id,name,cost}], accounts:[{id,name,rule,registered,active,lastSync,error}] }] */
  async getSettings() {
    await lerContasBanco()
    const banco = new Map(contasBanco.map((c) => [c.id, c]))
    const padrao = await impostoGlobal()
    return projetosNoEscopo().map((pr) => ({
      id: pr.id, name: pr.nome, taxPct: pr.imposto_pct != null ? pr.imposto_pct : padrao,
      products: pr.produtos.map((p) => ({ id: p.id, name: p.nome, cost: p.custo })),
      accounts: pr.contas.map((c) => {
        const b = banco.get(c.id)
        return {
          id: c.id, name: c.nome,
          rule: c.produto ? `Toda a conta: ${nomeProduto(c.produto)}`
            : (c.regras || []).map((r) => `campanhas com ${r.trechos.join(' ou ')} → ${nomeProduto(r.produto)}`).join(' · ') + ' · demais: sem produto',
          registered: !!b, active: b ? b.ativa : false, lastSync: b?.ultimo_sync || null, error: b?.ultimo_erro || null, note: c.obs || null,
        }
      }),
    }))
  },
}

function nomeDe(u) {
  const m = u?.user_metadata || {}
  const n = String(m.name || m.nome || m.full_name || (u?.email || '').split('@')[0] || 'Você').trim()
  return n.charAt(0).toUpperCase() + n.slice(1)
}

/* ---------- guarda da página: só abre o painel com sessão e acesso ---------- */
function falhaDeConexao() {
  document.documentElement.classList.remove('carregando')
  const d = document.createElement('div')
  d.className = 'falha-conexao'
  d.setAttribute('role', 'alert')
  d.innerHTML = '<div><b>Não foi possível conectar ao painel.</b><p>Confira a internet e tente de novo. Você continua conectada.</p><button type="button" class="btn btn-primary">Tentar de novo</button></div>'
  d.querySelector('button').addEventListener('click', () => location.reload())
  document.body.append(d)
}
if (document.body?.dataset.page === 'painel') {
  let estado = 'ok'
  try {
    if (!(await P.sessao())) estado = 'sem_sessao'
    else if (!(await P.meuAcesso())) estado = 'sem_acesso'
  } catch (e) { estado = erroDeRede(e) ? 'rede' : 'sem_acesso' }
  if (estado === 'rede') falhaDeConexao()
  else if (estado !== 'ok') {
    if (estado === 'sem_acesso') { try { await P.sair() } catch (e) { /* ignora */ } }
    irParaLogin()
  } else {
    await lerContasBanco()
    P.supabase.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') irParaLogin() })
    document.documentElement.classList.remove('carregando')
    await import('./app.js')
  }
}
