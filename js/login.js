// Tela de login: entrar, "Esqueci a senha" (reset do Supabase) e definir a nova senha ao voltar pelo link do e-mail.
// Arquivo próprio por causa do CSP (sem script inline).
import * as P from './painel-api.js'
import './api-supabase.js'

const busca = new URLSearchParams(P.BUSCA_INICIAL)
const recuperando = /type=recovery/.test(P.HASH_INICIAL) || (busca.get('recuperar') === '1' && busca.has('code'))
const erroNoLink = busca.get('error_description') || new URLSearchParams(P.HASH_INICIAL.replace(/^#/, '')).get('error_description')

const $ = (id) => document.getElementById(id)
const form = $('loginForm'), err = $('formError'), btn = $('submitBtn')
const EYE = '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'
const EYE_OFF = '<path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'
const emailOk = (e) => /^\S+@\S+\.\S+$/.test(e) && e.length <= 254
const aviso = (t, bom) => { err.style.color = bom ? 'var(--muted)' : ''; err.textContent = t }
let modo = 'entrar'

$('togglePass').addEventListener('click', (e) => {
  const i = $('senha')
  const show = i.type === 'password'
  i.type = show ? 'text' : 'password'
  $('eyeIcon').innerHTML = show ? EYE_OFF : EYE
  e.currentTarget.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha')
  e.currentTarget.setAttribute('aria-pressed', String(show))
})

// "Esqueci a senha": manda o link de redefinição para o e-mail digitado
let ultimoReset = 0
$('forgot').addEventListener('click', async (e) => {
  e.preventDefault()
  const email = form.email.value.trim()
  if (!emailOk(email)) { aviso('Digite o seu e-mail acima e clique de novo em "Esqueci a senha".'); form.email.focus(); return }
  if (Date.now() - ultimoReset < 60000) { aviso('Já enviamos o link. Aguarde um minuto para pedir de novo.', true); return }
  ultimoReset = Date.now()
  await P.redefinirSenha(email).catch(() => null)
  // mesma resposta exista ou não o e-mail (não revela quem tem conta)
  aviso('Se este e-mail tiver acesso, você vai receber um link para criar uma nova senha.', true)
})

// Voltou pelo link do e-mail: troca o formulário para "Nova senha"
function modoNovaSenha() {
  if (modo === 'nova') return
  modo = 'nova'
  form.querySelector('h1').textContent = 'Nova senha'
  form.querySelector('h1 + p').textContent = 'Crie uma senha nova para entrar no painel.'
  form.email.closest('.field').hidden = true
  form.querySelector('.login-row').hidden = true
  form.querySelector('label[for=senha]').textContent = 'Nova senha (mínimo 8 caracteres)'
  form.senha.autocomplete = 'new-password'
  btn.textContent = 'Salvar nova senha'
  aviso('')
  form.senha.focus()
}
P.supabase.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') modoNovaSenha() })
if (recuperando) modoNovaSenha()
if (erroNoLink) aviso('O link expirou ou já foi usado. Peça um novo em "Esqueci a senha".')

// Sair (link do menu) e sessão já aberta
if (new URLSearchParams(location.search).has('sair')) await P.sair().catch(() => null)
else if (!recuperando) {
  try { if ((await P.sessao()) && (await P.meuAcesso()) && modo !== 'nova') location.replace('index.html') } catch (e) { /* segue no login */ }
} else {
  // PKCE: espera a troca do código pela sessão; sem sessão o link expirou ou foi aberto em outro navegador
  try { if (!(await P.sessao())) aviso('O link expirou ou foi aberto em outro navegador. Peça um novo em "Esqueci a senha" neste mesmo navegador.') } catch (e) { /* segue */ }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  aviso('')
  const senha = form.senha.value
  if (modo === 'nova') {
    if (senha.length < 8 || senha.length > 72) { aviso('A senha precisa ter de 8 a 72 caracteres.'); form.senha.focus(); return }
    btn.disabled = true; btn.textContent = 'Salvando…'
    const { error } = await P.novaSenha(senha)
    if (!error) { history.replaceState(null, '', 'login.html'); location.replace('index.html'); return }
    btn.disabled = false; btn.textContent = 'Salvar nova senha'
    aviso('Não foi possível salvar. Peça um novo link em "Esqueci a senha".')
    return
  }
  const email = form.email.value.trim()
  if (!emailOk(email)) { aviso('Digite um e-mail válido.'); form.email.focus(); return }
  if (senha.length < 8 || senha.length > 72) { aviso('A senha precisa ter pelo menos 8 caracteres.'); form.senha.focus(); return }
  P.manterConectada($('lembrar').checked)
  btn.disabled = true; btn.textContent = 'Entrando…'
  let res
  try { res = await window.api.login(email, senha) } catch (e2) { res = { ok: false, error: 'Sem conexão. Tente de novo.' } }
  if (res.ok) { location.replace('index.html'); return }
  btn.disabled = false; btn.textContent = 'Entrar'
  aviso(res.error)
})
