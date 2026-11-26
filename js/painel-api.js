// Camada de dados do painel (front estático -> Supabase). Sem segredo aqui:
// a URL e a chave PUBLICÁVEL vêm de js/config.js, gerado no deploy por build.sh a partir de variáveis de ambiente.
// Todo dado é protegido no banco (login + RLS + lista painel.usuarios).
import { createClient } from './vendor/supabase-js-2.45.4.js'   // bundle ESM local (sem CDN de terceiros)
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js'

// URL antes do supabase-js ler e limpar. Com PKCE o link de "Esqueci a senha" volta como
// login.html?recuperar=1&code=... (o supabase-js 2.45 não avisa que é recuperação, então marcamos no redirect).
export const HASH_INICIAL = typeof location !== 'undefined' ? location.hash : ''
export const BUSCA_INICIAL = typeof location !== 'undefined' ? location.search : ''

// "Manter conectada": marcado guarda a sessão no navegador (localStorage); desmarcado, só até fechar a aba.
const LEMBRAR = 'painel.lembrar'
const guarda = (tipo) => { try { return window[tipo] } catch (e) { return null } }
const lembrar = () => { try { return guarda('localStorage')?.getItem(LEMBRAR) !== '0' } catch (e) { return true } }
export function manterConectada(sim) { try { guarda('localStorage')?.setItem(LEMBRAR, sim ? '1' : '0') } catch (e) { /* sem storage */ } }
const armazenamento = {
  getItem: (k) => { try { return guarda('sessionStorage')?.getItem(k) ?? guarda('localStorage')?.getItem(k) ?? null } catch (e) { return null } },
  setItem: (k, v) => {
    try {
      // o verificador PKCE fica sempre no localStorage: o link do e-mail abre em outra aba
      const [usa, limpa] = lembrar() || k.endsWith('-code-verifier') ? ['localStorage', 'sessionStorage'] : ['sessionStorage', 'localStorage']
      guarda(usa)?.setItem(k, v); guarda(limpa)?.removeItem(k)
    } catch (e) { /* sem storage */ }
  },
  removeItem: (k) => { try { guarda('localStorage')?.removeItem(k); guarda('sessionStorage')?.removeItem(k) } catch (e) { /* sem storage */ } },
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storage: armazenamento },
  db: { schema: 'painel' },
})

// ---------------------------------------------------------------- login
export const entrar = (email, senha) => supabase.auth.signInWithPassword({ email: String(email).trim(), password: senha })
export const sair = () => supabase.auth.signOut()
export const sessao = async () => (await supabase.auth.getSession()).data.session
// Linha do usuário em painel.usuarios (null = sem acesso ao painel).
export async function meuAcesso() {
  const s = await sessao()
  if (!s) return null
  const { data, error, status } = await supabase.from('usuarios').select('papel,email').eq('user_id', s.user.id).maybeSingle()
  if (error) { const e = new Error(error.message); e.status = status || 0; throw e }
  return data   // null = logada, mas fora de painel.usuarios
}
export const novaSenha = (senha) => supabase.auth.updateUser({ password: senha })
export const redefinirSenha = (email) =>
  supabase.auth.resetPasswordForEmail(String(email).trim(), { redirectTo: `${location.origin}/login.html?recuperar=1` })


// ---------------------------------------------------------------- leitura (modo "só Meta")
// Tudo protegido no banco: RLS exige login + painel.usuarios.
const contaOk = (c) => /^act_[0-9]{5,25}$/.test(c)
const dataOk = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
async function q(p) { const { data, error } = await p; if (error) throw new Error(error.message); return data }

// Insights diários por anúncio (painel.meta_insights), em páginas de 1000 linhas.
export async function insights(contas, inicio, fim) {
  const ids = (contas || []).filter(contaOk).slice(0, 50)
  if (!ids.length || !dataOk(inicio) || !dataOk(fim)) return []
  const campos = 'data,conta_id,campaign_id,campaign_nome,adset_id,adset_nome,ad_id,ad_nome,gasto,impressoes,cliques_link,landing_page_view,initiate_checkout,compras_meta,valor_compras_meta'
  const out = []
  for (let de = 0; de < 100000; de += 1000) {
    const pagina = await q(supabase.from('meta_insights').select(campos).in('conta_id', ids)
      .gte('data', inicio).lte('data', fim).order('data').order('ad_id').range(de, de + 999))
    out.push(...(pagina || []))
    if (!pagina || pagina.length < 1000) break
  }
  return out
}
// Status e orçamento de campanhas/conjuntos (painel.meta_objetos)
export const objetos = (contas) => {
  const ids = (contas || []).filter(contaOk).slice(0, 50)
  return ids.length ? q(supabase.from('meta_objetos').select('id,nivel,nome,effective_status,orcamento_diario,campaign_id,adset_id,conta_id').in('conta_id', ids).in('nivel', ['campaign', 'adset'])) : Promise.resolve([])
}
// Contas cadastradas (ativa, último sync e último erro do Meta)
export const contasCadastradas = () => q(supabase.from('contas_anuncio').select('id,nome,ativa,ultimo_sync,ultimo_erro'))
// Imposto global que já existe em painel.config (usado se o projeto não tiver imposto próprio)
export const impostoGlobal = async () => Number((await q(supabase.from('config').select('imposto_pct').eq('id', 1).maybeSingle()))?.imposto_pct) || 0

// Botão "Sincronizar agora" (só admin; a função confere no servidor).
export async function sincronizarMeta({ conta, dias } = {}) {
  const s = await sessao()
  if (!s) throw new Error('faça login')
  const r = await fetch(`${SUPABASE_URL}/functions/v1/meta-sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.access_token}` },
    body: JSON.stringify({ ...(conta ? { conta } : {}), ...(dias ? { dias: Number(dias) } : {}) }),
  })
  return r.json()
}
