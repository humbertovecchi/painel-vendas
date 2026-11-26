/* app.js — telas do painel Vecchi (modo "só Meta"). Só conversa com window.api (js/api-supabase.js, que carrega este arquivo depois do login). */
(function () {
  'use strict';

  /* ================= formatação ================= */
  const fBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fInt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  const f2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const f1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const DASH = '<span class="dash">—</span>';
  const brl = (v) => (v == null || isNaN(v) ? DASH : fBRL.format(v));
  const brlShort = (v) => {
    const a = Math.abs(v);
    if (a >= 1e6) return 'R$ ' + f1.format(v / 1e6) + ' mi';
    if (a >= 1e3) return 'R$ ' + (a >= 1e4 ? fInt.format(v / 1e3) : f1.format(v / 1e3)) + ' mil';
    return 'R$ ' + fInt.format(v);
  };
  const int = (v) => (v == null ? DASH : fInt.format(v));
  const pct = (v, d = 1) => (v == null || !isFinite(v) ? DASH : (d === 2 ? f2 : d === 0 ? fInt : f1).format(v * 100) + '%');
  const mult = (v) => (v == null || !isFinite(v) ? DASH : f2.format(v) + '×');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dm = (s) => { const [, m, d] = s.split('-'); return `${d}/${m}`; };
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const ico = (id) => `<svg><use href="#${id}"/></svg>`;
  const methodLabel = { pix: 'Pix', cartao: 'Cartão', boleto: 'Boleto', outros: 'Outros' };
  const statusLabel = { aprovada: 'Aprovada', pendente: 'Pendente', recusada: 'Recusada', expirada: 'Expirada', reembolsada: 'Reembolsada', chargeback: 'Chargeback', ativa: 'Ativa', pausada: 'Pausada', sem_status: 'Sem status' };
  const pill = (s) => `<span class="pill ${esc(s)}">${esc(statusLabel[s] || s)}</span>`;
  const shortName = (n) => String(n || '').replace(/^\[[^\]]+\]\s*/, '');
  const normal = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.toggle('show', false), 2200);
  }

  /* ================= estado dos filtros ================= */
  const NOW = api.now();
  const state = { preset: '7d', from: null, to: null, accountId: 'all', productId: 'all', platform: 'all' };
  try { Object.assign(state, JSON.parse(localStorage.getItem('painel.filters')) || {}); } catch (e) { /* sem storage */ }

  function rangeFor(preset) {
    const t = new Date(NOW); t.setHours(0, 0, 0, 0);
    const d = (n) => { const x = new Date(t); x.setDate(x.getDate() - n); return iso(x); };
    switch (preset) {
      case 'today': return { from: d(0), to: d(0) };
      case 'yesterday': return { from: d(1), to: d(1) };
      case '30d': return { from: d(29), to: d(0) };
      case 'month': return { from: iso(new Date(t.getFullYear(), t.getMonth(), 1)), to: d(0) };
      case 'custom': return { from: state.from || d(13), to: state.to || d(0) };
      default: return { from: d(6), to: d(0) };
    }
  }
  function filters() {
    const r = rangeFor(state.preset);
    return { from: r.from, to: r.to, accountId: state.accountId, productId: state.productId, platform: state.platform };
  }
  // now: "nos últimos 7 dias" · de: "da semana anterior" · short: rótulo curto para os cards
  function periodWords(f) {
    switch (state.preset) {
      case 'today': return { now: 'hoje', prev: 'ontem', de: 'de ontem', short: 'ontem' };
      case 'yesterday': return { now: 'ontem', prev: 'anteontem', de: 'de anteontem', short: 'anteontem' };
      case '7d': return { now: 'nos últimos 7 dias', prev: 'semana anterior', de: 'da semana anterior', short: 'semana ant.' };
      case '30d': return { now: 'nos últimos 30 dias', prev: '30 dias anteriores', de: 'dos 30 dias anteriores', short: '30 dias ant.' };
      case 'month': return { now: 'neste mês', prev: 'período anterior', de: 'do período anterior', short: 'período ant.' };
      default: return { now: `de ${dm(f.from)} a ${dm(f.to)}`, prev: 'período anterior', de: 'do período anterior', short: 'período ant.' };
    }
  }
  function saveState() { try { localStorage.setItem('painel.filters', JSON.stringify(state)); } catch (e) { /* sem storage */ } }

  /* ================= filtros (um só bloco, movido entre as telas) ================= */
  let filterEl, rangeEl;
  async function buildFilters() {
    const frag = $('#tplFilters').content.cloneNode(true);
    filterEl = frag.querySelector('.filters');
    rangeEl = frag.querySelector('.custom-range');
    const opts = await api.getFilterOptions();
    const fill = (sel, all, list) => { sel.innerHTML = `<option value="all">${all}</option>` + list.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join(''); };
    fill(filterEl.querySelector('[data-filter=accountId]'), 'Todas as contas', opts.accounts);
    fill(filterEl.querySelector('[data-filter=productId]'), 'Todos os produtos', opts.products);
    if (!opts.accounts.some((a) => a.id === state.accountId)) state.accountId = 'all';
    if (!opts.products.some((p) => p.id === state.productId)) state.productId = 'all';

    $$('[data-filter]', filterEl).forEach((s) => {
      s.value = state[s.dataset.filter];
      s.addEventListener('change', () => {
        state[s.dataset.filter] = s.value; saveState(); syncPresetUI();
        if (s.dataset.filter === 'preset' && s.value === 'custom') { rangeEl.querySelector('input').focus(); return; }
        refreshView();
      });
    });
    rangeEl.querySelector('.range-apply').addEventListener('click', () => {
      const [a, b] = $$('input', rangeEl).map((i) => i.value);
      if (!a || !b) { toast('Escolha a data inicial e a data final'); return; }
      if (a > b) { toast('A data inicial precisa ser antes da data final'); return; }
      state.from = a; state.to = b; saveState(); refreshView();
    });
    syncPresetUI();
  }
  function syncPresetUI() {
    rangeEl.classList.toggle('open', state.preset === 'custom');
    const r = rangeFor('custom'); const [a, b] = $$('input', rangeEl);
    a.value = r.from; b.value = r.to; a.max = b.max = iso(NOW);
  }
  async function rebuildFilters() {
    const host = filterEl.parentElement;
    filterEl.replaceWith(); rangeEl.replaceWith();
    await buildFilters();
    if (host) host.append(filterEl, rangeEl);
  }

  /* ================= sincronização ================= */
  async function showSync() {
    const last = await api.getLastSync();
    const t = last ? new Date(last) : null;
    const min = t ? Math.max(0, Math.round((Date.now() - t) / 60000)) : null;
    const label = !t ? 'Ainda sem sincronização' : min < 1 ? 'Atualizado agora' : min < 60 ? `Atualizado há ${min} min`
      : min < 1440 ? `Atualizado às ${hm(t)}` : `Atualizado em ${dm(iso(t))} às ${hm(t)}`;
    $$('.js-sync-time').forEach((e) => (e.textContent = label));
  }
  async function doSync() {
    const btns = [...$$('.js-refresh'), $('#mRefresh')];
    btns.forEach((b) => { b.disabled = true; b.classList.add('is-loading'); });
    let res = {};
    try { res = await api.syncNow(); } catch (e) { console.error(e); res = { aviso: 'Não foi possível atualizar agora' }; }
    btns.forEach((b) => { b.disabled = false; b.classList.toggle('is-loading', false); });
    await showSync(); await refreshView(); toast(res.aviso || 'Dados atualizados');
  }

  /* ================= variação vs período anterior (texto discreto) ================= */
  // good: 'up' (subir é bom), 'down' (cair é bom), 'none' (neutro)
  function delta(cur, prev, good, kind, prevWord) {
    const tail = prevWord ? ` vs ${prevWord}` : '';
    const flat = (t) => `<div class="delta"><b>${t}</b>${tail}</div>`;
    if (cur == null || prev == null) return flat('—');
    let txt, diff;
    if (kind === 'pp' && cur === 0 && prev === 0) return flat('—');
    if (kind === 'pp') { diff = (cur - prev) * 100; txt = (diff > 0 ? '+' : diff < 0 ? '−' : '') + f1.format(Math.abs(diff)) + ' p.p.'; }
    else if (prev === 0 || cur === 0) return flat('—');
    else if (kind === 'brl' && (prev < 0 || Math.abs((cur - prev) / prev) > 3)) {
      // base pequena ou negativa: % não diz nada, mostra a diferença em reais
      diff = cur - prev; txt = (diff > 0 ? '+' : '−') + fBRL.format(Math.abs(diff));
    }
    else { diff = (cur - prev) / Math.abs(prev); txt = (diff > 0 ? '+' : diff < 0 ? '−' : '') + f1.format(Math.abs(diff) * 100) + '%'; }
    if (Math.abs(diff) < 0.0005) return flat(kind === 'pp' ? '0 p.p.' : '0%');
    const cls = good === 'none' ? '' : ((diff > 0) === (good === 'up') ? 'good' : 'bad');
    return `<div class="delta"><b class="${cls}">${txt}</b>${tail}</div>`;
  }

  /* ================= tema ================= */
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('painel.theme', t); } catch (e) { /* sem storage */ }
    $$('.js-theme').forEach((b) => {
      b.querySelector('use').setAttribute('href', t === 'dark' ? '#i-sun' : '#i-moon');
      const sp = b.querySelector('span'); if (sp) sp.textContent = t === 'dark' ? 'Tema claro' : 'Tema escuro';
      b.setAttribute('aria-label', t === 'dark' ? 'Usar tema claro' : 'Usar tema escuro');
    });
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#0b0c0e' : '#f5f6f8';
  }

  /* ================= tooltip dos ícones "i" ================= */
  function bindTips() {
    const tip = $('#tip');
    const show = (el) => {
      tip.textContent = el.dataset.tip; tip.classList.add('show');
      tip.style.maxWidth = Math.min(260, window.innerWidth - 24) + 'px';
      const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
      const x = Math.min(Math.max(12, r.right - tw), window.innerWidth - tw - 12);
      let y = r.bottom + 8; if (y + th > window.innerHeight - 12) y = r.top - th - 8;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    };
    const hide = () => tip.classList.toggle('show', false);
    document.addEventListener('mouseover', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); else hide(); });
    document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); });
    document.addEventListener('focusout', hide);
    document.addEventListener('click', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); else hide(); });
    window.addEventListener('scroll', hide, { passive: true });
  }
  const info = (t) => `<span class="info" tabindex="0" role="button" aria-label="${esc(t)}" data-tip="${esc(t)}">${ico('i-info')}</span>`;

  /* ================= gráficos (Chart.js) ================= */
  const charts = {};
  function chartTheme() {
    if (!window.Chart) return;
    Chart.defaults.font.family = '"Inter", system-ui, sans-serif';
    Chart.defaults.font.size = 12;
    Chart.defaults.color = cssVar('--faint');
    Chart.defaults.animation = false;
    Object.assign(Chart.defaults.plugins.tooltip, {
      backgroundColor: '#14161a', titleColor: '#fff', bodyColor: '#e6e8ec', footerColor: '#b0b5bd', padding: 10, cornerRadius: 8, caretSize: 0,
      titleFont: { weight: '600', size: 12 }, bodyFont: { size: 12 }, footerFont: { weight: '400', size: 12 }, boxWidth: 8, boxHeight: 8, boxPadding: 4, usePointStyle: true,
    });
    Chart.defaults.plugins.legend.display = false;
  }
  function draw(id, cfg) {
    if (!window.Chart) { $('#' + id).parentElement.innerHTML = '<p class="empty">Gráfico indisponível sem internet (Chart.js via CDN).</p>'; return; }
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart($('#' + id), cfg);
  }
  const axisY = (fmt) => ({ beginAtZero: true, border: { display: false }, grid: { color: cssVar('--chart-grid'), drawTicks: false }, ticks: { padding: 8, maxTicksLimit: 5, callback: fmt } });
  const axisX = (max) => ({ border: { color: cssVar('--border') }, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: max, padding: 6 } });
  // porcentagem escrita em cada fatia do donut (fatias de 6% ou mais)
  const sliceLabels = {
    id: 'sliceLabels',
    afterDatasetsDraw(chart) {
      const ds = chart.data.datasets[0], tot = ds.data.reduce((a, b) => a + b, 0); if (!tot) return;
      const { ctx } = chart;
      chart.getDatasetMeta(0).data.forEach((arc, i) => {
        const v = ds.data[i] / tot; if (v < 0.05) return;
        const a = (arc.startAngle + arc.endAngle) / 2, r = (arc.innerRadius + arc.outerRadius) / 2;
        ctx.save(); ctx.fillStyle = '#ffffff'; ctx.font = '600 9px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(fInt.format(v * 100) + '%', arc.x + Math.cos(a) * r, arc.y + Math.sin(a) * r); ctx.restore();
      });
    },
  };

  /* ================= PAINEL (dados do Meta Ads) ================= */
  const prodPalette = () => [cssVar('--pay-card'), cssVar('--pay-pix'), cssVar('--pay-boleto'), cssVar('--pay-other'), '#8a6fd1', '#3fb6c6', '#c2569b'];
  async function renderPainel() {
    chartTheme();
    const f = filters();
    const w = periodWords(f);
    const days = Math.round((new Date(f.to + 'T00:00') - new Date(f.from + 'T00:00')) / 864e5) + 1;
    // período de 1 dia: o gráfico diário mostra os 7 dias até a data
    const fDaily = days < 2 ? { ...f, from: iso(new Date(new Date(f.to + 'T00:00').getTime() - 6 * 864e5)) } : f;
    const dash = await api.getDashboard(f, fDaily);
    const c = dash.current, p = dash.previous, daily = dash.daily, funnel = dash.funnel;
    renderSetup('#setupPainel');

    // frase do topo
    let finding;
    if (!c.purchases && !c.revenue) finding = c.spend ? `Sem compras no período · gasto de <b>${brl(c.spend)}</b> em anúncios` : 'Sem compras no período';
    else {
      finding = `Lucro de <b>${brl(c.profit)}</b>`;
      if (p.profit && Math.abs(c.profit - p.profit) < 0.005) finding += ` · mesmo lucro ${w.de}`;
      else if (p.profit) {
        const d = (c.profit - p.profit) / Math.abs(p.profit);
        finding += p.profit < 0 || Math.abs(d) > 3
          ? ` · ${fBRL.format(Math.abs(c.profit - p.profit))} ${d >= 0 ? 'a mais' : 'a menos'} que ${w.prev}`
          : ` · ${f1.format(Math.abs(d) * 100)}% ${d >= 0 ? 'acima' : 'abaixo'} ${w.de}`;
      }
    }
    $('#finding').innerHTML = finding;

    // indicadores
    const tone = (v, zero = 0) => (v == null ? '' : v > zero ? 'good' : v < zero ? 'bad' : '');
    const card = (label, value, tip, d, cls = '') => `<div class="kpi ${cls}"><div class="kpi-label">${label}</div>${info(tip)}<div class="kpi-value">${value}</div>${d}</div>`;
    const s = w.short;
    const pct2 = (v) => (v == null ? DASH : f2.format(v) + '%');
    $('#kpiGrid').innerHTML = [
      card('Faturamento', brl(c.revenue), 'Valor das compras que o Meta atribui aos anúncios (pixel e API de Conversões da Greenn), pela janela de atribuição da conta.', delta(c.revenue, p.revenue, 'up', '', s)),
      card('Gasto com anúncios', brl(c.spend), 'Soma do gasto no Meta Ads das contas do projeto no período.', delta(c.spend, p.spend, 'none', '', s)),
      card('ROAS', mult(c.roas), 'Faturamento ÷ gasto. Acima de 1,00× o anúncio trouxe mais do que custou.', delta(c.roas, p.roas, 'up', '', s), tone(c.roas, 1)),
      card('Lucro', brl(c.profit), 'Faturamento − gasto − imposto − custo dos produtos (valores de Configurações).', delta(c.profit, p.profit, 'up', 'brl', s), tone(c.profit)),
      card('Compras', int(c.purchases), 'Compras que o Meta atribui aos anúncios.', delta(c.purchases, p.purchases, 'up', '', s)),
      card('CPA', brl(c.cpa), 'Custo por compra: gasto ÷ compras.', delta(c.cpa, p.cpa, 'down', '', s)),
      card('Ticket médio', brl(c.avgTicket), 'Faturamento ÷ compras.', delta(c.avgTicket, p.avgTicket, 'up', '', s)),
      card('ROI', pct(c.roi, 0), 'Lucro ÷ gasto com anúncios.', delta(c.roi, p.roi, 'up', 'pp', s), tone(c.roi)),
      card('Margem', pct(c.margin), 'Lucro ÷ faturamento.', delta(c.margin, p.margin, 'up', 'pp', s), tone(c.margin)),
      card('CTR', pct2(c.ctr), 'Cliques no link ÷ impressões.', delta(c.ctr, p.ctr, 'up', '', s)),
      card('CPC', brl(c.cpc), 'Gasto ÷ cliques no link.', delta(c.cpc, p.cpc, 'down', '', s)),
      card('CPM', brl(c.cpm), 'Custo por mil impressões.', delta(c.cpm, p.cpm, 'down', '', s)),
    ].join('');

    // para onde foi o faturamento
    const parts = [
      { k: 'spend', label: 'Anúncios', color: '#7f8a99' },
      { k: 'taxes', label: 'Imposto', color: '#a9b2bf' },
      { k: 'productCosts', label: 'Custo dos produtos', color: '#c6ccd5' },
      { k: 'profit', label: 'Lucro', color: c.profit < 0 ? cssVar('--negative') : cssVar('--positive') },
    ];
    const base = c.revenue || 1;
    if (!c.revenue) {
      $('#where').innerHTML = `<span class="where-title">Sem faturamento no período${c.spend ? ` · gasto de <b>${brl(c.spend)}</b> em anúncios` : ''}</span>
        <div class="where-bar is-empty" role="img" aria-label="Sem faturamento no período"><span style="flex-grow:1;background:var(--rule)"></span></div>
        <ul class="where-keys">${parts.map((x) => `<li><i style="background:${x.k === 'profit' ? cssVar('--rule') : x.color}"></i>${x.label}<b>${DASH}</b></li>`).join('')}</ul>`;
    } else {
      $('#where').innerHTML = `<span class="where-title">Para onde foi o faturamento de <b>${brl(c.revenue)}</b></span>
        <div class="where-bar" role="img" aria-label="Divisão do faturamento">${parts.map((x) => `<span style="flex-grow:${Math.max(0, c[x.k]) / base};background:${x.color}" title="${x.label}: ${fBRL.format(c[x.k])}"></span>`).join('')}</div>
        <ul class="where-keys">${parts.map((x) => `<li title="${x.label}: ${fBRL.format(c[x.k])}"><i style="background:${x.color}"></i>${x.label}<b>${x.k === 'profit' && c.profit < 0 ? brl(c.profit) : c[x.k] / base > 1 ? '&gt;100%' : pct(c[x.k] / base, 0)}</b></li>`).join('')}</ul>`;
    }

    // compras por produto (donut no estilo do de pagamento)
    const prods = dash.byProduct;
    const pal = prodPalette();
    const colorOf = (x, i) => (x.id ? pal[i % pal.length] : cssVar('--chart-spend'));
    const totC = prods.reduce((t, x) => t + x.count, 0);
    $('#payTotal').textContent = fInt.format(totC);
    const track = document.documentElement.dataset.theme === 'dark' ? '#2a2d33' : '#e6e8ec';
    draw('chPay', {
      type: 'doughnut',
      data: totC
        ? { labels: prods.map((x) => x.name), datasets: [{ data: prods.map((x) => x.count), backgroundColor: prods.map(colorOf), borderColor: cssVar('--surface'), borderWidth: 2, hoverOffset: 0 }] }
        : { labels: ['Sem compras'], datasets: [{ data: [1], backgroundColor: [track], borderWidth: 0, hoverOffset: 0 }] },
      options: { cutout: '74%', maintainAspectRatio: false, plugins: { tooltip: { enabled: !!totC, displayColors: true, callbacks: {
        title: (it) => it[0].label,
        label: (ctx) => { const x = prods[ctx.dataIndex]; return [` ${fBRL.format(x.revenue)}`, ` ${fInt.format(x.count)} ${x.count === 1 ? 'compra' : 'compras'} · ${fInt.format(Math.round((x.count / totC) * 100))}% do total`, ` ROAS ${x.spend ? f2.format(x.revenue / x.spend) + '×' : '—'}`]; },
      } } } },
      plugins: totC ? [sliceLabels] : [],
    });
    $('#payLegend').innerHTML = totC ? prods.map((x, i) => `<li><i style="background:${colorOf(x, i)}"></i>${esc(x.name)}</li>`).join('') : '<li>Sem compras no período</li>';

    // faturamento x gasto
    $('#dailyTitle').textContent = days < 2 ? 'Faturamento x gasto, 7 dias até ' + dm(f.to) : 'Faturamento x gasto por dia';
    $('#dailyNote').textContent = fDaily.to === iso(NOW) ? 'Hoje parcial: o Meta atualiza ao longo do dia.' : '';
    const c1 = cssVar('--chart-1'), cs = cssVar('--chart-spend');
    draw('chDaily', {
      type: 'line',
      data: {
        labels: daily.map((d) => dm(d.date)),
        datasets: [
          { label: 'Faturamento', data: daily.map((d) => d.revenue), borderColor: c1, backgroundColor: c1 + '1f', fill: 'origin', borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, pointHoverBackgroundColor: c1, tension: 0 },
          { label: 'Gasto', data: daily.map((d) => d.spend), borderColor: cs, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, pointHoverBackgroundColor: cs, tension: 0, fill: false },
        ],
      },
      options: {
        maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: { y: { ...axisY((v) => brlShort(v)), suggestedMax: daily.some((d) => d.revenue || d.spend) ? undefined : 100 }, x: axisX(window.innerWidth < 760 ? 4 : 8) },
        plugins: { tooltip: { callbacks: {
          label: (ctx) => ` ${ctx.dataset.label}: ${fBRL.format(ctx.parsed.y)}`,
          footer: (items) => { const r = items[0].parsed.y, sp = items[1] ? items[1].parsed.y : 0; return sp ? `ROAS ${f2.format(r / sp)}×` : ''; },
        } } },
      },
    });

    // campanhas que mais faturaram
    const tc = dash.topCampaigns;
    const maxT = tc.length ? tc[0].revenue : 1;
    $('#topCamp').innerHTML = tc.length ? tc.map((r, i) => `<li class="${i === 0 ? 'top' : ''}"><span class="pos-n">${i + 1}.</span><span class="nm">${esc(shortName(r.name))}<small>${int(r.count)} ${r.count === 1 ? 'compra' : 'compras'} · ROAS ${r.spend ? f2.format(r.revenue / r.spend) + '×' : '—'}</small></span><span class="val">${brl(r.revenue)}</span><span class="track"><span style="width:${(r.revenue / maxT) * 100}%"></span></span></li>`).join('')
      : `<li class="empty">${emptyMsg('painel')}</li>`;

    // funil
    const top = funnel[0].value || 1;
    $('#funnel').innerHTML = funnel.map((st, i) => {
      const r = i > 0 && funnel[i - 1].value ? st.value / funnel[i - 1].value : null;
      const passa = r != null && r > 1
        ? `${DASH} ${info('Há mais compras do que na etapa anterior: parte das compras chega ao Meta pela API de Conversões da Greenn, sem passar pelo pixel do checkout.')}`
        : `${pct(r)} seguem para a próxima etapa`;
      return (i > 0 ? `<li><span class="f-rate">${passa}</span></li>` : '') +
        `<li class="${st.key === 'purchase' ? 'buy' : ''}"><span class="f-label">${st.label}</span><span class="f-val">${int(st.value)}</span><div class="f-bar"><span style="width:${Math.max(0.6, (st.value / top) * 100)}%"></span></div></li>`;
    }).join('') + `<li class="funnel-sum">Conversão do clique à compra: <b>${funnel[0].value ? pct(funnel[3].value / funnel[0].value, 2) : DASH}</b></li>`;

    // faturamento por produto
    const rank = prods.filter((x) => x.revenue > 0).slice().sort((a, b) => b.revenue - a.revenue);
    const maxR = rank.length ? rank[0].revenue : 1;
    $('#rank').innerHTML = rank.length ? rank.slice(0, 6).map((r, i) => `<li class="${i === 0 ? 'top' : ''}"><span class="pos-n">${i + 1}.</span><span class="nm">${esc(r.name)}<small>${int(r.count)} ${r.count === 1 ? 'compra' : 'compras'}</small></span><span class="val">${brl(r.revenue)}</span><span class="track"><span style="width:${(r.revenue / maxR) * 100}%"></span></span></li>`).join('') : '<li class="empty">Nenhuma compra atribuída no período.</li>';
    const rt = rank.reduce((t, r) => ({ c: t.c + r.count, v: t.v + r.revenue }), { c: 0, v: 0 });
    $('#rankTotal').innerHTML = `<span>Total atribuído · ${int(rt.c)} compras</span><b>${brl(rt.v)}</b>`;
  }

  /* ================= CAMPANHAS ================= */
  const camp = { level: 'campaign', sort: 'spend', dir: -1, q: '', rows: [] };
  const money = (v) => (v == null || isNaN(v) ? DASH : f2.format(v));
  const campCols = [
    { k: 'name', label: 'Nome', l: true, sticky: true },
    { k: 'budget', label: 'Orçamento/dia', fmt: money },
    { k: 'spend', label: 'Gasto', fmt: money },
    { k: 'purchases', label: 'Compras', fmt: int },
    { k: 'revenue', label: 'Faturamento', fmt: money },
    { k: 'profit', label: 'Lucro', fmt: (v) => `<span class="${v < 0 ? 'neg' : v > 0 ? 'pos' : ''}">${money(v)}</span>` },
    { k: 'roas', label: 'ROAS', fmt: mult },
    { k: 'cpa', label: 'CPA', fmt: money },
    { k: 'ctr', label: 'CTR', fmt: (v) => (v == null ? DASH : f2.format(v) + '%') },
    { k: 'cpc', label: 'CPC', fmt: money },
    { k: 'cpm', label: 'CPM', fmt: money },
  ];
  async function renderCampanhas() {
    const f = filters();
    camp.rows = await api.getCampaignTable(camp.level, f);
    const all = camp.level === 'campaign' ? camp.rows : await api.getCampaignTable('campaign', f);
    const loss = all.filter((r) => r.profit < 0 && r.spend > 0).sort((a, b) => a.profit - b.profit);
    const w = periodWords(f);
    renderSetup('#setupCampanhas');
    $('#campFinding').innerHTML = !all.some((r) => r.spend > 0) ? `Nenhuma campanha com gasto ${w.now}.` : loss.length
      ? `<b>${loss.length} de ${all.filter((r) => r.spend > 0).length}</b> com prejuízo ${w.now} · pior: ${esc(shortName(loss[0].name))} (${brl(loss[0].profit)})`
      : `Todas as campanhas com gasto deram lucro ${w.now}.`;
    drawCampTable();
  }
  function drawCampTable() {
    const q = normal(camp.q.trim());
    let rows = camp.rows.filter((r) => !q || normal([r.name, r.parentName, r.campaignName, r.product].join(' ')).includes(q));
    rows = rows.slice().sort((a, b) => {
      const x = a[camp.sort], y = b[camp.sort];
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'string' ? x.localeCompare(y, 'pt-BR') : x - y) * camp.dir;
    });
    const sum = (k) => rows.reduce((t, r) => t + (r[k] || 0), 0);
    const tot = { spend: sum('spend'), purchases: sum('purchases'), revenue: sum('revenue'), profit: sum('profit'), impressions: sum('impressions'), clicks: sum('clicks') };
    // orçamento/dia: só o que está ativo de fato gasta
    const budget = camp.level === 'ad' ? null : rows.reduce((t, r) => t + (r.status === 'ativa' ? r.budget || 0 : 0), 0);
    const lvlName = { campaign: ['campanha', 'campanhas'], adset: ['conjunto', 'conjuntos'], ad: ['anúncio', 'anúncios'] }[camp.level];
    $('#campMeta').innerHTML = `<b>${rows.length}</b> ${rows.length === 1 ? lvlName[0] : lvlName[1]} · gasto ${brl(tot.spend)}`;
    const head = `<thead><tr>${campCols.map((c) => {
      const sorted = camp.sort === c.k;
      return `<th class="${c.l ? 'l' : ''} ${c.sticky ? 'sticky' : ''}" ${sorted ? `aria-sort="${camp.dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${c.k}">${c.label}${sorted ? `<svg class="arr" viewBox="0 0 12 12" style="transform:${camp.dir > 0 ? 'rotate(180deg)' : 'none'}"><use href="#i-sort"/></svg>` : ''}</button></th>`;
    }).join('')}</tr></thead>`;
    const body = rows.length ? rows.map((r) => `<tr class="${r.spend > 0 ? (r.profit < 0 ? 'profit-neg' : 'profit-pos') : ''}">${campCols.map((c) => {
      if (c.k === 'name') return `<td class="l sticky name"><span title="${esc(r.name)}">${esc(r.name)}</span><small><b class="st ${esc(r.status)}">${esc(statusLabel[r.status] || r.status)}</b> · ${esc(r.product)}${r.parentName ? ' · ' + esc(r.parentName) : ''}</small></td>`;
      return `<td class="num">${c.fmt(r[c.k])}</td>`;
    }).join('')}</tr>`).join('') : (camp.q.trim() ? `<tr><td colspan="${campCols.length}" class="l empty">Nada encontrado para “${esc(camp.q)}”.</td></tr>`
      : `<tr><td colspan="${campCols.length}" class="l empty">${emptyMsg('campanhas')}</td></tr>`);
    const foot = rows.length ? `<tfoot><tr><td class="l sticky">Total</td><td class="num">${budget == null ? DASH : money(budget)}</td><td class="num">${money(tot.spend)}</td><td class="num">${int(tot.purchases)}</td><td class="num">${money(tot.revenue)}</td><td class="num"><span class="${tot.profit < 0 ? 'neg' : 'pos'}">${money(tot.profit)}</span></td><td class="num">${mult(tot.spend ? tot.revenue / tot.spend : null)}</td><td class="num">${money(tot.purchases ? tot.spend / tot.purchases : null)}</td><td class="num">${tot.impressions ? f2.format((tot.clicks / tot.impressions) * 100) + '%' : DASH}</td><td class="num">${money(tot.clicks ? tot.spend / tot.clicks : null)}</td><td class="num">${money(tot.impressions ? (tot.spend / tot.impressions) * 1000 : null)}</td></tr></tfoot>` : '';
    $('#campTable').innerHTML = head + `<tbody>${body}</tbody>` + foot;
  }

  /* ================= PRIMEIROS PASSOS (estados vazios) ================= */
  let setup = null;
  function emptyMsg() {
    const st = setup || {};
    if (st.notRegistered && st.notRegistered.length === st.accounts) return 'As contas deste projeto ainda não foram cadastradas no banco do painel.';
    if (st.inactiveAll) return 'A conta de anúncio deste projeto está desligada até o token do Meta ter acesso a ela.';
    if (!st.metaSynced) return 'Aguardando a primeira sincronização com o Meta Ads.';
    return 'Nenhuma campanha com dados no período.';
  }
  function renderSetup(sel) {
    const el = $(sel); if (!el) return;
    const st = setup;
    if (!st) { el.hidden = true; return; }
    const items = [];
    if (st.inactive && st.inactive.length) items.push({ t: `Conta desligada: ${esc(st.inactive.join(', '))}`, d: 'Ela volta a sincronizar quando o token do Meta tiver acesso a ela (por exemplo, compartilhando a conta com o Business Manager da Dra. Rosana Vecchi).' });
    if (!st.metaSynced && !(st.inactive && st.inactive.length === st.accounts)) items.push({ t: 'Aguardando o Meta Ads', d: 'As contas estão cadastradas, mas ainda não houve sincronização. Ela roda sozinha a cada 20 minutos depois que o token do Meta for configurado.' });
    (st.accountErrors || []).slice(0, 2).forEach((x) => items.push({ t: `O Meta recusou a conta ${esc(x.name)}`, d: esc(String(x.error).slice(0, 180)) }));
    el.hidden = !items.length;
    el.innerHTML = items.map((x, i) => `<div class="setup-item"><span class="setup-n">${i + 1}</span><div class="setup-txt"><b>${x.t}</b><p>${x.d}</p></div></div>`).join('');
  }

  /* ================= PROJETO (seletor no topo do menu) ================= */
  async function buildProjectPicker() {
    const list = await api.getProjects();
    const cur = api.getProject();
    $$('.js-project').forEach((sel) => {
      sel.innerHTML = list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('') + '<option value="all">Todos os projetos</option>';
      sel.value = cur === null ? 'all' : String(cur);
      sel.onchange = () => changeProject(sel.value);
    });
  }
  async function changeProject(v) {
    api.setProject(v);
    $$('.js-project').forEach((s) => (s.value = v));
    state.productId = 'all'; state.accountId = 'all'; saveState();
    await rebuildFilters(); await showSync(); refreshView();
    toast(api.getProjectName());
  }

  /* ================= CONFIGURAÇÕES (leitura: js/projetos.js) ================= */
  async function renderConfig() {
    const list = await api.getSettings();
    const quando = (d) => { if (!d) return 'ainda não sincronizada'; const t = new Date(d); return `sincronizada em ${dm(iso(t))} às ${hm(t)}`; };
    $('#settingsForm').innerHTML = list.map((pr) => `
      <div class="set-row"><div><h2>${esc(pr.name)}</h2><p class="desc">Imposto sobre o faturamento: <b>${f2.format(pr.taxPct || 0)}%</b>. Custos e regras ficam no arquivo de configuração do painel.</p></div>
        <div class="panel">
          <h3 class="cfg-h">Contas de anúncio</h3>
          ${pr.accounts.map((a) => `<div class="cfg-acc"><b>${esc(a.name)}</b><span>${esc(a.id)} · ${!a.registered ? 'não cadastrada no banco' : !a.active ? (a.note ? `desligada: ${a.note}` : 'desligada (não sincroniza)') : esc(quando(a.lastSync))}</span><span>${esc(a.rule)}</span>${a.error && a.active ? `<span class="cfg-err">Erro do Meta: ${esc(String(a.error).slice(0, 160))}</span>` : ''}</div>`).join('')}
          <h3 class="cfg-h">Produtos e custo por compra</h3>
          <table class="cost-table"><thead><tr><th>Produto</th><th>Custo por compra</th></tr></thead><tbody>
            ${pr.products.map((p) => `<tr><td>${esc(p.name)}</td><td class="price">${brl(p.cost)}</td></tr>`).join('')}
          </tbody></table>
        </div></div>`).join('') +
      `<div class="set-row"><div><h2>Como mudar</h2></div><div class="panel"><p class="desc" style="margin:0">Contas, produtos, regras por nome de campanha, custo e imposto ficam em <b>js/projetos.js</b>. Peça ao desenvolvedor para ajustar e publicar de novo.</p></div></div>`;
    const form = $('#settingsForm'); form.oninput = form.onchange = null; form.onsubmit = (e) => e.preventDefault();
  }

  /* ================= rotas ================= */
  const routes = { painel: renderPainel, campanhas: renderCampanhas, configuracoes: renderConfig };
  const titles = { painel: 'Visão geral', campanhas: 'Campanhas', configuracoes: 'Configurações' };
  let current = null;
  function route() {
    const r = (location.hash.replace('#/', '') || 'painel');
    current = routes[r] ? r : 'painel';
    $$('.view').forEach((v) => {
      v.hidden = v.dataset.view !== current;
      // um único h1 no documento: o título da tela ativa
      const t = v.querySelector('.summary-head h1, .summary-head h2'), want = v.hidden ? 'H2' : 'H1';
      if (t && t.tagName !== want) { const n = document.createElement(want); n.textContent = t.textContent; t.replaceWith(n); }
    });
    $$('[data-route]').forEach((a) => (a.dataset.route === current ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    document.title = 'Vecchi · ' + titles[current];
    const host = $(`.view[data-view="${current}"] .js-filters`);
    if (host) host.append(filterEl, rangeEl);
    window.scrollTo(0, 0);
    refreshView();
  }
  async function refreshView() {
    const main = $(`.view[data-view="${current}"]`);
    main.setAttribute('aria-busy', 'true');
    try { setup = await api.getSetup(); } catch (e) { setup = null; }
    const velho = main.querySelector('.load-err'); if (velho) velho.remove();
    try { await routes[current](); } catch (e) {
      console.error(e);
      // aviso fixo com "Tentar de novo"; o resumo não fica em "Carregando…"
      const av = document.createElement('div');
      av.className = 'load-err'; av.setAttribute('role', 'alert');
      av.innerHTML = '<div><b>Não foi possível carregar os dados.</b><p>Confira a internet e tente de novo.</p></div><button type="button" class="btn">Tentar de novo</button>';
      av.querySelector('button').addEventListener('click', refreshView);
      main.prepend(av);
      $$('.summary-head .sub', main).forEach((s) => { if (/Carregando/.test(s.textContent)) s.textContent = 'Dados indisponíveis no momento.'; });
    }
    main.removeAttribute('aria-busy');
  }

  /* ================= eventos ================= */
  $$('.js-refresh').forEach((b) => b.addEventListener('click', doSync));
  $$('.js-logout').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); api.logout(); }));
  $('#mRefresh').addEventListener('click', doSync);
  $$('.js-theme').forEach((b) => b.addEventListener('click', () => { applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); if (current === 'painel') renderPainel(); }));
  $$('.tabs [data-level]').forEach((t) => t.addEventListener('click', () => {
    camp.level = t.dataset.level;
    $$('.tabs [data-level]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
    renderCampanhas();
  }));
  $('#campTable').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]'); if (!b) return;
    const k = b.dataset.sort;
    if (camp.sort === k) camp.dir *= -1; else { camp.sort = k; camp.dir = k === 'name' ? 1 : -1; }
    drawCampTable();
  });
  let qT;
  $('#campSearch').addEventListener('input', (e) => { camp.q = e.target.value; clearTimeout(qT); qT = setTimeout(drawCampTable, 120); });
  window.addEventListener('hashchange', route);
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (current === 'painel') renderPainel(); }, 250); });

  /* ================= início ================= */
  (async function init() {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    bindTips();
    const u = await api.getUser();
    $('#userName').textContent = u.name; $('#avatar').textContent = u.name[0]; $('#userRow').title = u.email;
    await buildProjectPicker();
    await buildFilters();
    await showSync();
    route();
  })();
})();
