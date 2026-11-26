// Aplica o tema salvo antes de desenhar a página (evita piscar). Arquivo próprio por causa do CSP (sem script inline).
try { var t = localStorage.getItem('painel.theme'); if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t } catch (e) { /* sem storage */ }
// Não deixa o painel abrir dentro de iframe de outro site (o GitHub Pages não envia frame-ancestors).
if (window.top !== window.self) {
  document.documentElement.style.display = 'none'
  try { window.top.location.replace(window.self.location.href) } catch (e) { /* bloqueado: a página fica escondida */ }
}
