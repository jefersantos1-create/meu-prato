'use strict';
/* Meu prato · controle de calorias, água e corpo.
   Partes: 1 utilidades · 2 dados · 3 contas de saúde · 4 telas · 5 janelas · 6 ações · 7 entrada */

/* ---------- 1 utilidades ---------- */
const $ = s => document.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const br = (n, d = 0) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const lerNum = v => { const s = String(v ?? '').trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); return s === '' ? null : (isFinite(s) ? Number(s) : NaN); };
const p2 = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const hoje = () => iso(new Date());
const deIso = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d, 12); };
const soma = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); };
const segunda = s => soma(s, -((deIso(s).getDay() + 6) % 7));
const dataBr = (s, o = { day: 'numeric', month: 'long' }) => deIso(s).toLocaleDateString('pt-BR', o);
const difDias = (a, b) => Math.round((deIso(b) - deIso(a)) / 864e5);
const semAcento = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const novoId = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));
const media = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;

const REF = [['cafe', 'Café da manhã', '#F2B33D'], ['almoco', 'Almoço', '#FF7F57'], ['lanche', 'Lanche', '#F49AC1'], ['jantar', 'Jantar', '#7FB8EE'], ['outros', 'Beliscos e bebidas', '#9CCB6B']];
const nomeRef = k => (REF.find(r => r[0] === k) || REF[4])[1];
const DEMO = !!window.DEMO || /[?&]demo\b/.test(location.search);

/* ---------- 2 dados: guarda no aparelho e sincroniza com o banco ---------- */
let sb = null;
const Dados = {
  uid: null, perfil: {}, perfilPend: false, regs: {}, ultimo: null, rodando: null,
  chave() { return 'meuprato:' + this.uid; },
  abrir(uid) {
    this.uid = uid; this.perfil = {}; this.perfilPend = false; this.regs = {}; this.ultimo = null;
    try { const j = JSON.parse(localStorage.getItem(this.chave()) || 'null'); if (j) Object.assign(this, { perfil: j.perfil || {}, perfilPend: !!j.perfilPend, regs: j.regs || {}, ultimo: j.ultimo || null }); } catch (e) { /* começa vazio */ }
  },
  guardar() { if (!this.uid) return; try { localStorage.setItem(this.chave(), JSON.stringify({ perfil: this.perfil, perfilPend: this.perfilPend, regs: this.regs, ultimo: this.ultimo })); } catch (e) { /* sem espaço: segue na memória */ } },
  todos(tipo) { return Object.values(this.regs).filter(r => r.tipo === tipo && !r.apagado); },
  doDia(tipo, dia) { return this.todos(tipo).filter(r => r.dia === dia); },
  serie(tipo) { return this.todos(tipo).sort((a, b) => a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0); },
  gravar(tipo, dia, dados, id) { const r = { id: id || novoId(), tipo, dia, dados, apagado: false, pend: true, v: Date.now() }; this.regs[r.id] = r; this.guardar(); this.agendar(); return r; },
  apagar(id) { const r = this.regs[id]; if (!r) return; this.regs[id] = { ...r, apagado: true, pend: true, v: Date.now() }; this.guardar(); this.agendar(); },
  gravarPerfil(d) { this.perfil = { ...this.perfil, ...d }; this.perfilPend = true; this.guardar(); this.agendar(); },
  pendentes() { return this.perfilPend || Object.values(this.regs).some(r => r.pend); },
  agendar() { clearTimeout(this.t); this.t = setTimeout(() => this.sincronizar(), 600); },
  sincronizar() { if (!sb || !this.uid || DEMO) return Promise.resolve(true); if (this.rodando) return this.rodando.then(() => this.pendentes() ? this.sincronizar() : true); this.rodando = this._sinc().finally(() => { this.rodando = null; }); return this.rodando; },
  async _sinc() {
    const uid = this.uid;
    try {
      if (this.perfilPend) {
        const enviado = JSON.stringify(this.perfil);
        const { error } = await sb.from('perfis').upsert({ user_id: uid, dados: this.perfil }); if (error) throw error;
        if (this.uid !== uid) return false;
        if (JSON.stringify(this.perfil) === enviado) this.perfilPend = false;
      } else {
        const { data, error } = await sb.from('perfis').select('dados').eq('user_id', uid).maybeSingle(); if (error) throw error;
        if (this.uid !== uid) return false;
        if (data && !this.perfilPend) this.perfil = data.dados || {};
      }
      const pend = Object.values(this.regs).filter(r => r.pend);
      for (let i = 0; i < pend.length; i += 200) {
        const lote = pend.slice(i, i + 200);
        const { error } = await sb.from('registros').upsert(lote.map(r => ({ id: r.id, user_id: uid, dia: r.dia, tipo: r.tipo, dados: r.dados, apagado: r.apagado }))); if (error) throw error;
        if (this.uid !== uid) return false;
        lote.forEach(r => { const a = this.regs[r.id]; if (a && a.v === r.v) a.pend = false; });
      }
      for (let pagina = 0; pagina < 60; pagina++) {
        let q = sb.from('registros').select('id,dia,tipo,dados,apagado,atualizado_em').eq('user_id', uid).order('atualizado_em').limit(1000);
        if (this.ultimo) q = q.gt('atualizado_em', this.ultimo);
        const { data, error } = await q; if (error) throw error;
        if (this.uid !== uid) return false;
        for (const r of data) { if (!this.regs[r.id]?.pend) this.regs[r.id] = { id: r.id, dia: r.dia, tipo: r.tipo, dados: r.dados, apagado: r.apagado, pend: false }; this.ultimo = r.atualizado_em; }
        if (data.length < 1000) break;
      }
      this.guardar(); return true;
    } catch (e) { this.guardar(); return false; }
  }
};

/* ---------- 3 contas de saúde ---------- */
const porItem = (it, k) => (Number(it[k]) || 0) * (Number(it.g) || 0) / 100;
const totItens = its => (its || []).reduce((s, i) => ({ k: s.k + porItem(i, 'k'), p: s.p + porItem(i, 'p'), c: s.c + porItem(i, 'c'), l: s.l + porItem(i, 'l'), f: s.f + porItem(i, 'f') }), { k: 0, p: 0, c: 0, l: 0, f: 0 });
const refDoDia = (dia, k) => Dados.doDia('refeicao', dia).filter(r => r.dados.ref === k);
function totDia(dia) {
  const por = {}; const t = { k: 0, p: 0, c: 0, l: 0, f: 0 };
  Dados.doDia('refeicao', dia).forEach(r => { const x = totItens(r.dados.itens); por[r.dados.ref] = (por[r.dados.ref] || 0) + x.k; for (const n in t) t[n] += x[n]; });
  return { ...t, por, n: Object.keys(por).length };
}
const aguaDia = dia => Dados.doDia('agua', dia).reduce((s, r) => s + (Number(r.dados.ml) || 0), 0);
const doDiaUm = (tipo, dia) => Dados.doDia(tipo, dia).at(-1);
const ultimo = tipo => Dados.serie(tipo).at(-1);
const pesoAtual = () => Number(ultimo('peso')?.dados.kg) || null;
function mediaPeso(ate) { const de = soma(ate, -6); return media(Dados.todos('peso').filter(r => r.dia >= de && r.dia <= ate).map(r => Number(r.dados.kg))); }
function idade(n) { if (!n) return null; const a = deIso(n), h = new Date(); let i = h.getFullYear() - a.getFullYear(); if (h.getMonth() < a.getMonth() || (h.getMonth() === a.getMonth() && h.getDate() < a.getDate())) i--; return i; }
const SAUDE = [['gravida', 'Grávida'], ['amamentando', 'Amamentando'], ['insulina', 'Diabetes com insulina'], ['renal', 'Doença renal'], ['transtorno', 'Já tive transtorno alimentar']];
const imcDe = (kg, cm) => kg / (cm / 100) ** 2;

function calculo() {
  const p = Dados.perfil, kg = mediaPeso(ultimo('peso')?.dia || hoje()), i = idade(p.nascimento);
  if (!kg || !p.altura || !i) return null;
  const homem = p.sexo === 'homem', ex = ultimo('exame');
  const usaExame = !!(ex && difDias(ex.dia, hoje()) <= 180);
  const repouso = usaExame ? 370 + 21.6 * kg * (1 - ex.dados.gordura / 100) : 10 * kg + 6.25 * p.altura - 5 * i + (homem ? 5 : -161);
  const gasto = repouso * (Number(p.rotina) || 1.2), imc = imcDe(kg, p.altura), piso = homem ? 1500 : 1200;
  let motivo = '';
  if ((p.saude || []).length) motivo = 'saude'; else if (i < 18) motivo = 'idade'; else if (imc < 18.5) motivo = 'peso';
  const corte = p.objetivo === 'manter' ? 0 : Number(p.corte) || 300;
  return { kg, repouso, gasto, imc, usaExame, motivo, piso, kcal: motivo ? null : Math.max(piso, Math.round((gasto - corte) / 5) * 5) };
}
function metas() {
  const p = Dados.perfil, pr = p.prof || {}, c = calculo(), renal = (p.saude || []).includes('renal');
  const refKg = c ? Math.min(c.kg, 25 * (p.altura / 100) ** 2) : null;
  return {
    kcal: pr.kcal || c?.kcal || null, origem: pr.kcal ? 'prof' : c?.kcal ? 'calc' : '', motivo: pr.kcal ? '' : c?.motivo || '',
    prot: pr.prot || (refKg && !renal ? Math.round(refKg * 1.2) : null), protProf: !!pr.prot,
    fibra: 25, agua: pr.agua || (p.saude || []).includes('renal') && !pr.agua ? pr.agua || null : 1600
  };
}
function resumoSemana(ini) {
  const dias = Array.from({ length: 7 }, (_, i) => soma(ini, i)), h = hoje(), m = metas();
  const d = dias.map(x => ({ dia: x, ...totDia(x), agua: aguaDia(x), futuro: x > h }));
  const ok = d.filter(x => x.n >= 2 && x.dia < h);
  const fim = dias[6] < h ? dias[6] : h, a = mediaPeso(fim), b = mediaPeso(soma(ini, -1));
  const dd = dias.map(x => doDiaUm('dia', x)?.dados || {});
  const porRef = REF.map(r => [r[0], media(ok.filter(x => x.por[r[0]]).map(x => x.por[r[0]])) || 0]);
  return { d, ok, fim, media: media(ok.map(x => x.k)), prot: media(ok.map(x => x.p)), fibra: media(ok.map(x => x.f)), agua: m.agua ? d.filter(x => x.agua >= m.agua).length : null, passados: d.filter(x => !x.futuro).length, peso: a && b ? a - b : null, pesoAtual: a, forca: dd.filter(x => x.forca > 0).length, treinos: dd.filter(x => x.forca > 0 || x.cardio > 0).length, sono: media(dd.filter(x => x.sono > 0).map(x => x.sono)), ciclo: dd.some(x => x.ciclo), porRef };
}
function dicaSemana(s) {
  const m = metas(), piso = Dados.perfil.sexo === 'homem' ? 1500 : 1200;
  if (s.ok.length < 3) return 'Ainda há poucos dias anotados para tirar uma conclusão. Duas refeições por dia já bastam para começar.';
  if (s.media < piso) return `A média anotada ficou em ${br(s.media)} kcal. Confira se faltou anotar bebida, óleo ou belisco. Se é isso mesmo que você está comendo, converse com a nutricionista: é pouco.`;
  if (s.peso && s.pesoAtual && s.peso < -0.01 * s.pesoAtual) return 'O peso caiu rápido nesta semana. Vale contar à nutricionista: um ritmo mais lento protege os músculos.';
  if (m.prot && s.prot < m.prot * .75) return `A proteína ficou em ${br(s.prot)} g por dia. Ovo, iogurte, frango ou feijão em cada refeição ajudam a manter os músculos.`;
  if (m.agua && s.agua < 3) return 'A água foi o ponto fraco. Tente um copo ao acordar e um antes de cada refeição.';
  const sup = s.porRef.filter(x => x[0] === 'lanche' || x[0] === 'outros').sort((a, b) => b[1] - a[1])[0];
  if (m.kcal && s.media > m.kcal * 1.08 && sup[1] > 350) return `${nomeRef(sup[0])} somou cerca de ${br(sup[1])} kcal nos dias anotados. Que tal deixar fruta e iogurte à mão?`;
  if (s.forca < 2) return 'Se tiver liberação para exercício, dois treinos de força por semana ajudam a perder gordura e não músculo.';
  if (s.fibra < 18) return 'A fibra ficou baixa. Feijão, verduras e fruta com casca dão mais saciedade.';
  if (s.ciclo) return 'Na menstruação o corpo costuma reter líquido. Olhe a tendência do mês, não o número de um dia.';
  return 'Boa semana. Mantenha o que funcionou e repita as refeições de que gostou.';
}

/* quantidades prontas para o que a foto mede mal: [texto, gramas] (valores aproximados) */
const OPCOES = {}, opc = (ids, l) => ids.forEach(i => { OPCOES[i] = l; });
opc([261, 262, 263, 264, 265, 266], [['Camada fina no pão', 5], ['Pão bem amanteigado', 10]]);
opc([1006], [['Camada fina', 10], ['Camada grossa', 25]]);
opc([1019], [['Camada fina', 10], ['Camada grossa', 20]]);
opc([260], [['Um fio', 4], ['1 colher de sopa', 8], ['Bem regado', 15]]);
opc([268, 269, 270, 272], [['Grelhado, pouco', 3], ['Refogado', 8], ['Fritura', 15]]);
opc([492, 493, 494], [['1 colher de chá', 5], ['2 colheres de chá', 10], ['1 colher de sopa', 15]]);
opc([507], [['1 colher de chá', 7], ['1 colher de sopa', 15]]);
opc([501, 453], [['1 colher de chá', 8], ['1 colher de sopa', 20]]);
opc([524, 1020], [['1 colher de chá', 5], ['1 colher de sopa', 15], ['2 colheres de sopa', 30]]);
opc([447], [['1 colher de sopa', 15], ['3 colheres de sopa', 45]]);
opc([159], [['Pouco', 40], ['1 concha', 80]]);
opc([131, 122], [['1 colher de sopa', 15], ['3 colheres de sopa', 45]]);
opc([464], [['Polvilhado', 5], ['Bastante', 15]]);
opc([463, 467], [['1 fatia', 20], ['2 fatias', 40]]);
opc([1002, 1003, 1004], [['Pingado', 50], ['Meio copo', 100], ['1 copo', 200]]);
opc([471], [['Xícara pequena', 50], ['Xícara grande', 150]]);
opc([480, 481, 482, 483, 215, 1015], [['1 copo', 200], ['1 lata', 350]]);
opc([474], [['1 copo', 300], ['1 lata', 350], ['1 garrafa', 600]]);
opc([1013], [['1 taça', 150], ['2 taças', 300]]);
opc([1014], [['1 dose', 50], ['2 doses', 100]]);
const FALTOU = { cafe: [261, 1006, 494, 1002], almoco: [260, 272, 131, 480], lanche: [261, 494, 215, 1006], jantar: [260, 272, 524, 480], outros: [480, 474, 494, 524] };
const LIQUIDO = new Set([1002, 1003, 1004, 471, 480, 481, 482, 483, 215, 1015, 474, 1013, 1014]);
const CURTO = { 261: 'Manteiga', 1006: 'Requeijão', 494: 'Açúcar', 1002: 'Leite', 260: 'Azeite', 272: 'Óleo do preparo', 131: 'Farofa', 480: 'Refrigerante', 215: 'Suco de laranja', 474: 'Cerveja', 524: 'Maionese', 471: 'Café', 159: 'Molho de tomate', 464: 'Queijo ralado', 447: 'Creme de leite', 1020: 'Ketchup' };
const mesmoTipo = (a, b) => a === b || (OPCOES[a] && OPCOES[a] === OPCOES[b] && ![480, 481, 482, 483, 215, 1015, 524, 1020, 501, 453].includes(a));
function sugestoes(d) { return [...new Set([...(d.sugestoes || []), ...FALTOU[d.ref]])].filter(i => ALIMENTOS.some(a => a[0] === i) && !d.itens.some(x => x.g > 0 && mesmoTipo(x.id, i))).slice(0, 5); }

/* ---------- 4 telas ---------- */
const S = { descricao: '', refazer: false, foto: '', tela: 'abrindo', dia: hoje(), semana: segunda(hoje()), folha: null, draft: null, msg: '' };
const IC = {
  cam: '<svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 8.5h4l1.6-2.5h6.8L17 8.5h4V19H3z"/><circle cx="12" cy="13.3" r="3.4"/></svg>',
  esq: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  dir: '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  prato: '<svg aria-hidden="true" width="96" height="96" viewBox="0 0 96 96"><circle cx="48" cy="48" r="46" fill="#5B2A6E"/><circle cx="48" cy="48" r="34" fill="#fff"/><path d="M48 48V22A26 26 0 0 0 23 53z" fill="#F2B33D"/><path d="M48 48L23 53a26 26 0 0 0 25 21z" fill="#7A3E22"/><path d="M48 48v26a26 26 0 0 0 0-52z" fill="#5E9A4B"/></svg>'
};
const topoDatas = (rot, aAnt, aProx, fim, nomes) => `<section class="caixa entre topo"><button data-a="${aAnt}" aria-label="${nomes[0]}">${IC.esq}</button><strong>${esc(rot)}</strong><button data-a="${aProx}" aria-label="${nomes[1]}" ${fim ? 'disabled' : ''}>${IC.dir}</button></section>`;
const LETRAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const fina = (v, m, c) => `<div class="fina"><i style="width:${m ? Math.min(100, v / m * 100) : 0}%${c ? `;background:${c}` : ''}"></i></div>`;

function telaHoje() {
  const t = totDia(S.dia), m = metas(), ag = aguaDia(S.dia), resta = m.kcal ? Math.round(m.kcal - t.k) : null, ehHoje = S.dia === hoje();
  const rot = (ehHoje ? 'Hoje, ' : '') + dataBr(S.dia, ehHoje ? { day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'long' });
  const segs = REF.filter(r => t.por[r[0]]).map(r => `<i style="flex:${t.por[r[0]]} 1 0;background:${r[2]}"></i>`).join('');
  let cab;
  if (m.kcal) cab = `<div style="font-size:17px;font-weight:500">${resta >= 0 ? (ehHoje ? 'Ainda cabem hoje' : 'Sobraram') : 'Acima da meta'}</div><h1 class="num g72">${br(Math.abs(resta))} <small>kcal</small></h1>
    <div class="barra" aria-hidden="true">${segs}${resta > 0 ? `<i style="flex:${resta} 1 0;background:var(--trilho)"></i>` : ''}</div>
    <p class="suave">${br(t.k)} de ${br(m.kcal)} kcal${m.origem === 'prof' ? ', meta da nutricionista' : ''}${resta < 0 ? '. O que conta é a média da semana.' : ''}</p>`;
  else cab = `<div style="font-size:17px;font-weight:500">Consumido</div><h1 class="num g72">${br(t.k)} <small>kcal</small></h1><div class="barra" aria-hidden="true">${segs || '<i style="flex:1;background:var(--trilho)"></i>'}</div>
    <p class="suave">${m.motivo ? 'Sem meta automática no seu caso. Digite a meta da nutricionista em Corpo.' : 'Complete seus dados em Corpo para ver a meta.'}</p>`;
  const linhas = REF.map(r => {
    const rs = refDoDia(S.dia, r[0]);
    if (rs.length) return `<button class="linha" data-a="abrirRef" data-v="${r[0]}"><span class="ponto" style="background:${r[2]}"></span><span class="cresce">${r[1]}</span><b>${br(t.por[r[0]])}</b></button>`;
    const ontem = refDoDia(soma(S.dia, -1), r[0]).length;
    return `<div class="linha"><span class="ponto" style="background:var(--vazio)"></span><span class="cresce">${r[1]}</span>${ontem ? `<button class="acao" data-a="repetir" data-v="${r[0]}">Repetir ontem</button>` : ''}<button class="acao" data-a="registrar" data-v="${r[0]}" aria-label="Registrar ${r[1]}">Registrar</button></div>`;
  }).join('');
  const d = doDiaUm('dia', S.dia)?.dados || {};
  const partes = [d.forca && `força ${br(d.forca)} min`, d.cardio && `cardio ${br(d.cardio)} min`, d.passos && `${br(d.passos)} passos`, d.sono && `sono ${br(d.sono, d.sono % 1 ? 1 : 0)} h`, d.ciclo && 'menstruação', d.fome && `fome ${['', 'baixa', 'normal', 'alta'][d.fome]}`].filter(Boolean);
  return `${topoDatas(rot, 'diaAnt', 'diaProx', ehHoje, ['Dia anterior', 'Dia seguinte'])}
  <section class="heroi">${cab}</section>
  <div class="lista">${linhas}</div>
  <section class="cartao"><div class="tres" style="gap:14px">${[['Proteína', t.p, m.prot, '#FF7F57'], ['Fibra', t.f, m.fibra, '#6FA83A'], ['Gordura', t.l, null]].map(x => `<div><div class="suave">${x[0]}</div><div style="font-weight:600;margin:2px 0 8px">${br(x[1])}${x[2] ? ` de ${br(x[2])}` : ''} g</div>${x[2] ? fina(x[1], x[2], x[3]) : ''}</div>`).join('')}</div></section>
  <section class="agua"><div class="entre"><h2>Água</h2><span style="font-size:15px;font-weight:500">${br(ag / 1000, 1)}${m.agua ? ` de ${br(m.agua / 1000, 1)}` : ''} L</span></div>${fina(ag, m.agua || 0)}
    <div class="tres">${[200, 300, 500].map(n => `<button data-a="agua" data-v="${n}">+${n} ml</button>`).join('')}</div>${ag ? '<button class="acao" data-a="aguaMenos">Desfazer último copo</button>' : ''}</section>
  <button class="cartao lilas entre" data-a="folha" data-v="dia" style="text-align:left"><span><h2>Como foi o dia</h2><span class="suave">${partes.length ? esc(partes.join(' · ')) : 'Treino, passos, sono e fome'}</span></span><span class="acao" style="display:grid;align-items:center">${partes.length ? 'Editar' : 'Anotar'}</span></button>`;
}

function telaSemana() {
  const s = resumoSemana(S.semana), m = metas(), max = Math.max(m.kcal || 0, ...s.d.map(x => x.k), 1200) * 1.08, H = 128, y = v => 24 + H - v / max * H;
  const barras = s.d.map((x, i) => { const cx = 4 + i * 46; return (x.k ? `<rect x="${cx}" y="${y(x.k).toFixed(1)}" width="34" height="${(x.k / max * H).toFixed(1)}" rx="8" fill="${x.dia === hoje() || x.n < 2 ? '#B79CC4' : '#5B2A6E'}"/>` : x.futuro ? '' : `<rect x="${cx + 1}" y="${24 + H - 40}" width="32" height="39" rx="8" fill="none" stroke="#A795B0" stroke-dasharray="4 4"/>`) + `<text x="${cx + 17}" y="172" fill="#64556B">${LETRAS[i]}</text>`; }).join('');
  const rot = `${dataBr(S.semana, { day: 'numeric', month: 'short' })} a ${dataBr(soma(S.semana, 6), { day: 'numeric', month: 'short' })}`;
  const dif = m.kcal && s.media ? Math.round(s.media - m.kcal) : null;
  const mar = (v, t, c) => `<div class="marco" style="border-color:${c}"><div class="num g26">${v}</div><div class="suave">${t}</div></div>`;
  return `${topoDatas(rot, 'semAnt', 'semProx', S.semana >= segunda(hoje()), ['Semana anterior', 'Semana seguinte'])}
  <section class="heroi"><div style="font-size:17px;font-weight:500">Média por dia</div><h1 class="num g56" style="margin:6px 0 8px">${s.media ? br(s.media) : '–'} <small>kcal</small></h1>
  <p class="suave">${s.media == null ? 'Aparece quando houver um dia completo, com duas refeições ou mais.' : dif == null ? `${s.ok.length} dias completos` : Math.abs(dif) <= 60 ? `Bem perto da meta de ${br(m.kcal)}` : `${br(Math.abs(dif))} kcal ${dif > 0 ? 'acima' : 'abaixo'} da meta de ${br(m.kcal)}`}</p></section>
  <div class="cartao"><svg role="img" aria-label="Calorias por dia: ${s.d.map(x => dataBr(x.dia, { weekday: 'long' }) + ' ' + (x.k ? br(x.k) : 'sem registro')).join(', ')}" width="100%" viewBox="0 0 318 178" font-size="13" text-anchor="middle">${barras}${m.kcal ? `<line x1="0" x2="318" y1="${y(m.kcal).toFixed(1)}" y2="${y(m.kcal).toFixed(1)}" stroke="#F2B33D" stroke-width="3"/><text x="0" y="12" text-anchor="start" fill="#24122B">Meta ${br(m.kcal)}</text>` : ''}</svg><p class="suave" style="margin-top:6px">Barra clara: hoje ou dia incompleto, fora da média.</p></div>
  <div class="cartao tres" style="gap:12px;row-gap:18px">${mar(`${s.ok.length} de ${s.passados}`, 'dias completos', '#5B2A6E')}${mar(s.agua == null ? '–' : `${s.agua} de ${s.passados}`, 'água na meta', '#1F6FA8')}${mar(s.peso == null ? '–' : (s.peso >= .05 ? '+' : s.peso <= -.05 ? '−' : '') + br(Math.abs(s.peso), 1) + ' kg', 'peso médio', '#F2B33D')}${mar(s.prot ? br(s.prot) + ' g' : '–', 'proteína por dia', '#FF7F57')}${mar(s.treinos, s.treinos === 1 ? 'dia com treino' : 'dias com treino', '#6FA83A')}${mar(s.sono ? br(s.sono, 1) + ' h' : '–', 'sono médio', '#8E6BB0')}</div>
  <section class="dica"><h2>Para a próxima semana</h2><p>${esc(dicaSemana(s))}</p></section>`;
}

function graficoPeso() {
  const pts = Dados.serie('peso').filter(r => r.dia >= soma(hoje(), -89)); if (pts.length < 2) return '<p class="suave" style="margin-top:8px">O gráfico aparece a partir de dois registros.</p>';
  const a = pts[0].dia, n = Math.max(1, difDias(a, pts.at(-1).dia)), med = pts.map(r => ({ x: difDias(a, r.dia), v: mediaPeso(r.dia) })), vs = pts.map(r => +r.dados.kg).concat(med.map(x => x.v));
  let lo = Math.min(...vs), hi = Math.max(...vs); if (hi - lo < 2) { const c = (hi + lo) / 2; lo = c - 1; hi = c + 1; }
  const X = d => 8 + d / n * 302, Y = v => 22 + (hi - v) / (hi - lo) * 72;
  return `<svg role="img" aria-label="Tendência do peso de ${br(med[0].v, 1)} para ${br(med.at(-1).v, 1)} quilos" width="100%" viewBox="0 0 318 124" font-size="13" style="margin-top:8px"><g fill="#CDBAD6">${pts.map(r => `<circle cx="${X(difDias(a, r.dia)).toFixed(1)}" cy="${Y(+r.dados.kg).toFixed(1)}" r="3.5"/>`).join('')}</g><path d="M${med.map(p => X(p.x).toFixed(1) + ' ' + Y(p.v).toFixed(1)).join('L')}" fill="none" stroke="#5B2A6E" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><g fill="#24122B"><text x="4" y="${(Y(med[0].v) - 9).toFixed(1)}">${br(med[0].v, 1)}</text><text x="314" y="${(Y(med.at(-1).v) - 9).toFixed(1)}" text-anchor="end">${br(med.at(-1).v, 1)}</text></g><g fill="#64556B"><text x="4" y="119">${dataBr(a, { day: '2-digit', month: '2-digit' })}</text><text x="314" y="119" text-anchor="end">${dataBr(pts.at(-1).dia, { day: '2-digit', month: '2-digit' })}</text></g></svg>`;
}

function telaCorpo() {
  const p = Dados.perfil, ex = Dados.serie('exame'), e = ex.at(-1), ant = ex.at(-2), m = metas(), kg = mediaPeso(ultimo('peso')?.dia || hoje()), md = Dados.serie('medidas'), ci = md.filter(x => x.dados.cintura).at(-1), qu = md.filter(x => x.dados.quadril).at(-1), c1 = md.find(x => x.dados.cintura);
  let corpo;
  if (e) {
    const gk = e.dados.massaGorda, mk = e.dados.massaMagra, d = ant ? e.dados.gordura - ant.dados.gordura : null;
    corpo = `<section class="heroi"><p class="suave" style="font-size:15px">Exame de ${dataBr(e.dia)}</p><div style="font-size:17px;font-weight:500;margin-top:12px">Gordura corporal</div><h1 class="num g56" style="margin-top:6px">${br(e.dados.gordura, 1)}%</h1>
    ${gk && mk ? `<div class="barra" aria-hidden="true"><i style="flex:${mk};background:#fff"></i><i style="flex:${gk};background:var(--amarelo)"></i></div><div class="entre" style="font-size:14px"><span>Massa magra ${br(mk, 1)} kg</span><span>Gordura ${br(gk, 1)} kg</span></div>` : ''}
    ${d != null ? `<p class="suave" style="margin-top:8px">${d === 0 ? 'Igual ao' : `${br(Math.abs(d), 1)} ${Math.abs(d) < 2 ? 'ponto' : 'pontos'} ${d < 0 ? 'a menos' : 'a mais'} que no`} exame de ${dataBr(ant.dia)}${ant.dados.massaMagra && mk ? `; massa magra ${mk >= ant.dados.massaMagra ? '+' : '−'}${br(Math.abs(mk - ant.dados.massaMagra), 1)} kg` : ''}. Compare exames do mesmo tipo.</p>` : ''}
    <div class="dois" style="margin-top:14px"><button class="contorno" data-a="folha" data-v="exame">Novo exame</button><button class="contorno" data-a="folha" data-v="historico">Histórico</button></div></section>`;
  } else corpo = `<section class="heroi"><div style="font-size:17px;font-weight:500">Gordura corporal</div><p style="margin:6px 0 14px">Anote o resultado do exame para separar gordura de músculo e comparar com o próximo.</p><button class="contorno" data-a="folha" data-v="exame">Adicionar exame</button></section>`;
  const rel = ci && p.altura ? ci.dados.cintura / p.altura : null;
  const c = calculo();
  return `${corpo}
  <section class="cartao"><div class="entre"><div><h2>Peso ${kg ? br(kg, 1) + ' kg' : ''}</h2><p class="suave">Média de 7 dias${p.pesoAlvo ? `; objetivo ${br(p.pesoAlvo, 1)} kg` : ''}</p></div><button class="acao" data-a="folha" data-v="peso">Registrar</button></div>${graficoPeso()}</section>
  <section class="cartao"><div class="entre"><h2>Medidas</h2><button class="acao" data-a="folha" data-v="medidas">Registrar</button></div><div class="tres" style="gap:12px"><div><div class="num g26">${ci ? br(ci.dados.cintura, ci.dados.cintura % 1 ? 1 : 0) : '–'}</div><div class="suave">cintura, cm</div></div><div><div class="num g26">${qu ? br(qu.dados.quadril, qu.dados.quadril % 1 ? 1 : 0) : '–'}</div><div class="suave">quadril, cm</div></div><div><div class="num g26">${rel ? br(rel, 2) : '–'}</div><div class="suave">cintura ÷ altura</div></div></div>
  ${rel ? `<p class="suave" style="margin-top:10px">${rel < .5 ? 'Abaixo de 0,50: faixa sem aumento de risco pela gordura na barriga.' : `A referência é ficar abaixo de 0,50 (cintura menor que ${br(p.altura / 2)} cm).`}${ci !== c1 ? ` Desde o início: ${ci.dados.cintura - c1.dados.cintura > 0 ? '+' : '−'}${br(Math.abs(ci.dados.cintura - c1.dados.cintura), 1)} cm.` : ''}</p>` : ''}</section>
  <section class="cartao"><div class="entre"><h2>${m.origem === 'prof' ? 'Metas da nutricionista' : 'Metas do dia'}</h2><button class="acao" data-a="folha" data-v="metas">Alterar</button></div><div class="tres" style="gap:12px"><div><div class="num g26">${m.kcal ? br(m.kcal) : '–'}</div><div class="suave">kcal</div></div><div><div class="num g26">${m.prot ? br(m.prot) + ' g' : '–'}</div><div class="suave">proteína</div></div><div><div class="num g26">${m.agua ? br(m.agua / 1000, 1) + ' L' : '–'}</div><div class="suave">água</div></div></div>
  <p class="suave" style="margin-top:10px">${m.origem === 'calc' ? `Calculada ${c.usaExame ? 'com o exame de gordura' : 'com peso, altura e idade'}: gasto estimado de ${br(c.gasto)} kcal por dia. A meta da nutricionista, se houver, vale no lugar desta.` : m.origem === 'prof' ? 'Definidas por quem acompanha você.' : m.motivo ? 'No seu caso, a meta de calorias precisa vir do médico ou da nutricionista.' : 'Registre o peso para calcular.'}</p></section>
  <div class="lista"><button class="linha" data-a="folha" data-v="perfil"><span class="cresce">Meus dados e objetivo</span>${IC.dir}</button><button class="linha" data-a="folha" data-v="conta"><span class="cresce">Privacidade, cópia dos dados e conta</span>${IC.dir}</button></div>
  <p class="suave">O app dá estimativas para acompanhar hábitos. Não substitui consulta. Alimentos: tabela TACO, NEPA/UNICAMP, 4ª edição, e valores médios.</p>`;
}

function telaConferir() {
  const d = S.draft, t = totItens(d.itens), temEst = d.itens.some(i => i.est);
  return `${d.foto ? `<img class="foto" src="${d.foto}" alt="Foto do prato">` : ''}
  <div class="entre topo"><button data-a="sairDraft" aria-label="Voltar sem salvar">${IC.esq}</button><h1 style="font-size:17px;font-weight:600">${esc(nomeRef(d.ref))}${d.dia !== hoje() ? `, ${dataBr(d.dia, { day: 'numeric', month: 'short' })}` : ''}</h1><span style="width:44px"></span></div>
  <div class="entre heroi" style="align-items:flex-end"><p class="suave" id="faixa">${faixa(t.k, d)}</p><div class="num g44"><span id="total">${br(t.k)}</span> <small>kcal</small></div></div>
  <div class="lista" style="padding-right:8px">${d.itens.length ? d.itens.map((i, n) => `<div class="item"><div class="n">${esc(i.nome)}<span id="k${n}">${linhaItem(i)}</span></div><button data-a="menos" data-v="${n}" aria-label="Diminuir ${esc(i.nome)}">−</button><input id="g${n}" data-g="${n}" inputmode="decimal" value="${br(i.g)}" aria-label="Gramas de ${esc(i.nome)}"><button data-a="mais" data-v="${n}" aria-label="Aumentar ${esc(i.nome)}">+</button>${OPCOES[i.id] ? `<div class="opcoes" role="group" aria-label="Quantidade de ${esc(i.nome)}">${OPCOES[i.id].map(o => `<button data-a="opcao" data-v="${n}:${o[1]}" aria-pressed="${i.g === o[1]}">${o[0]}<span>${o[1]} ${LIQUIDO.has(i.id) ? 'ml' : 'g'}</span></button>`).join('')}</div>` : ''}</div>`).join('') : '<p class="suave" style="padding:18px 0">Nenhum alimento ainda.</p>'}</div>
  <section class="dica"><h2>${esc(d.pergunta || 'Faltou algo?')}</h2><p>Toque para acrescentar e depois escolha a quantidade.</p><div class="chips">${sugestoes(d).map(i => `<button data-a="faltou" data-v="${i}">+ ${esc(CURTO[i] || ALIMENTOS.find(a => a[0] === i)[1])}</button>`).join('')}</div></section>
  ${d.foto ? '<button class="contorno" data-a="explicar">Explicar melhor a foto e recalcular</button>' : ''}
  <div><h2 style="margin-bottom:8px">Acrescentar outro alimento</h2><div class="tres"><button class="contorno" data-a="folha" data-v="buscar">Buscar</button><button class="contorno" data-a="maisTexto">Escrever</button><button class="contorno" data-a="foto">Foto</button></div></div>
  <p class="suave">Quantidade em gramas. Zere para tirar um alimento.${temEst ? ' Os marcados com “estimado” não estão na tabela.' : ''}</p>
  <button class="cheio" data-a="salvarRef">Salvar ${esc(nomeRef(d.ref).toLowerCase())}</button>
  ${d.itens.length ? '<button class="acao" data-a="folha" data-v="favorito">Guardar como prato habitual</button>' : ''}${d.id ? '<button class="acao" data-a="apagarRef" style="color:#8A1F2B">Apagar esta refeição</button>' : ''}`;
}
const linhaItem = i => `${br(porItem(i, 'k'))} kcal${i.est ? ', estimado' : ''}`;
const faixa = (k, d) => d.itens.some(i => i.ia) ? `Entre ${br(Math.round(k * .08) * 10)} e ${br(Math.round(k * .12) * 10)} kcal` : `Proteína ${br(totItens(d.itens).p)} g`;

function telaEntrar() {
  const nova = S.modo === 'nova';
  return `<div style="padding-top:6vh">${IC.prato}</div><div><h1 class="num g44">Meu prato</h1><p class="suave" style="margin-top:8px;font-size:16px">Calorias pela foto, água e evolução do corpo.</p></div>
  <form data-f="${nova ? 'nova' : 'entrar'}"><h2>${nova ? 'Nova senha' : 'Entrar'}</h2>${nova ? '' : '<label>E-mail<input name="email" type="email" autocomplete="username" autocapitalize="none" required></label>'}<label>Senha<input name="senha" type="password" ${nova ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'} required></label><p class="erro" role="alert">${esc(S.msg)}</p><button class="cheio">${nova ? 'Salvar senha' : 'Entrar'}</button></form>
  ${nova ? '' : '<p class="suave">Ainda não tem conta ou esqueceu a senha? Peça a quem administra o app.</p>'}`;
}
const telaBloqueada = () => `<div style="padding-top:8vh">${IC.prato}</div><h1 style="font-size:26px;line-height:1.2">Sua conta ainda não foi liberada</h1><p>Peça para quem administra o app incluir o seu e-mail na lista. Depois toque em tentar de novo.</p><button class="cheio" data-a="tentar">Tentar de novo</button><button class="acao" data-a="sair">Sair</button>`;

function camposPerfil(p) {
  const op = (l, v) => l.map(o => `<option value="${o[0]}" ${String(v) === String(o[0]) ? 'selected' : ''}>${o[1]}</option>`).join('');
  return `<label>Nome ou apelido<input name="nome" maxlength="40" value="${esc(p.nome)}"></label>
  <div class="dois"><label>Nascimento<input name="nascimento" type="date" max="${hoje()}" value="${esc(p.nascimento)}" required></label><label>Altura, cm<input name="altura" inputmode="decimal" value="${esc(p.altura ? br(p.altura) : '')}" required></label></div>
  <label>Sexo biológico, para a fórmula<select name="sexo">${op([['mulher', 'Mulher'], ['homem', 'Homem']], p.sexo || 'mulher')}</select></label>
  <label>Rotina<select name="rotina">${op([['1.2', 'Passo quase o dia todo sem me movimentar'], ['1.375', 'Leve: ando ou treino 1 a 3 vezes por semana'], ['1.55', 'Ativa: treino 3 a 5 vezes por semana'], ['1.725', 'Muito ativa: treino pesado quase todo dia']], p.rotina || '1.2')}</select></label>
  <label>Objetivo<select name="objetivo">${op([['300', 'Perder gordura aos poucos'], ['400', 'Perder gordura em ritmo médio'], ['500', 'Perder gordura no ritmo máximo do app'], ['manter', 'Manter o peso']], p.objetivo === 'manter' ? 'manter' : p.corte || 300)}</select></label>
  <label>Peso que quer alcançar, kg (opcional)<input name="pesoAlvo" inputmode="decimal" value="${p.pesoAlvo ? br(p.pesoAlvo, 1) : ''}"></label>
  <fieldset><legend>Marque se for o seu caso</legend>${SAUDE.map(s => `<label class="marca"><input type="checkbox" name="saude" value="${s[0]}" ${(p.saude || []).includes(s[0]) ? 'checked' : ''}>${s[1]}</label>`).join('')}</fieldset>
  <p class="suave">Nesses casos o app não calcula meta para emagrecer. Ela precisa vir do médico ou da nutricionista.</p>`;
}
const camposMetas = p => `<p class="suave">Preencha só o que a nutricionista definiu. O que ficar em branco é calculado pelo app.</p><div class="tres"><label>Calorias<input name="kcal" inputmode="numeric" value="${p.prof?.kcal || ''}" placeholder="kcal"></label><label>Proteína<input name="prot" inputmode="numeric" value="${p.prof?.prot || ''}" placeholder="g"></label><label>Água<input name="agua" inputmode="numeric" value="${p.prof?.agua || ''}" placeholder="ml"></label></div>`;
const telaInicio = () => `<div><h1 class="num g44">Vamos começar</h1><p style="margin-top:8px">Esses dados servem para calcular suas metas. Você pode mudar tudo depois.</p></div><form data-f="inicio">${camposPerfil(Dados.perfil)}<label>Peso hoje, kg<input name="peso" inputmode="decimal" value="${pesoAtual() ? br(pesoAtual(), 1) : ''}" required></label><h2>Metas da nutricionista</h2>${camposMetas(Dados.perfil)}<p class="erro" role="alert"></p><button class="cheio">Começar</button></form>`;

/* ---------- 5 janelas que sobem ---------- */
const dataCampo = v => `<label>Data<input name="dia" type="date" max="${hoje()}" value="${v || S.dia}" required></label>`;
const FOLHAS = {
  registrar: () => { const fav = Dados.todos('favorito'); return `<h2>Registrar</h2><label>Refeição<select id="qualRef">${REF.map(r => `<option value="${r[0]}" ${S.ref === r[0] ? 'selected' : ''}>${r[1]}</option>`).join('')}</select></label><button class="cheio" data-a="foto">${IC.cam}Fotografar prato</button><div class="tres"><button class="contorno" data-a="galeria">Galeria</button><button class="contorno" data-a="irTexto">Escrever</button><button class="contorno" data-a="irBuscar">Buscar</button></div><p class="suave">Dica: deixe o garfo ao lado do prato e fotografe de cima. A foto é lida e descartada.</p>${fav.length ? `<h2>Pratos habituais</h2><div class="lista">${fav.map(f => `<div class="linha"><button class="cresce" data-a="usarFav" data-v="${f.id}" style="text-align:left;min-height:52px">${esc(f.dados.nome)} <span class="suave">${br(totItens(f.dados.itens).k)} kcal</span></button><button class="acao" data-a="apagarFav" data-v="${f.id}" aria-label="Tirar ${esc(f.dados.nome)}">Tirar</button></div>`).join('')}</div>` : ''}`; },
  detalhe: () => `<form data-f="detalhe"><h2>${S.refazer ? 'Explicar melhor a foto' : 'Quer contar algo que a foto não mostra?'}</h2><img class="previa" src="${S.foto}" alt="Foto escolhida"><label>Opcional: escreva ou fale pelo microfone do teclado<textarea name="texto" maxlength="600" placeholder="Panqueca com 2 colheres de aveia, 1 ovo e tomate. Comi metade.">${esc(S.descricao)}</textarea></label>${S.refazer ? '<p class="suave">Os alimentos lidos desta foto serão trocados. Os que você acrescentou continuam.</p>' : ''}<p class="erro" role="alert"></p><button class="cheio">Calcular</button>${S.refazer ? '' : '<button type="button" class="acao" data-a="galeria">Trocar a foto</button>'}</form>`,
  texto: () => `<form data-f="texto"><h2>O que você comeu?</h2><label>Escreva ou use o microfone do teclado<textarea name="texto" maxlength="600" required placeholder="2 colheres de arroz, 1 concha de feijão, um bife e salada com azeite">${esc(S.descricao)}</textarea></label><p class="erro" role="alert"></p><button class="cheio">Calcular</button></form>`,
  buscar: () => `<h2>Buscar alimento</h2><input class="busca" id="busca" type="search" placeholder="Ex.: feijão, ovo, banana" aria-label="Buscar alimento" autocomplete="off"><div id="achados"><p class="suave">Digite ao menos 2 letras.</p></div><button class="acao" data-a="folha" data-v="manual">Não achei: digitar pelo rótulo</button>`,
  porcao: () => { const a = S.alim; return `<form data-f="porcao"><h2>${esc(a[1])}</h2><p class="suave">${br(a[2])} kcal em 100 g${a[0] > 1000 ? ', valor médio' : ''}</p>${OPCOES[a[0]] ? `<div class="opcoes">${OPCOES[a[0]].map(o => `<button type="button" data-a="medida" data-v="${o[1]}">${o[0]}<span>${o[1]} ${LIQUIDO.has(a[0]) ? 'ml' : 'g'}</span></button>`).join('')}</div>` : a[7] ? `<div class="tres">${[1, 2, 3].map(n => `<button type="button" class="contorno" data-a="medida" data-v="${n * a[8]}">${n} × ${esc(a[7])}</button>`).join('')}</div>` : ''}<label>Quantidade em gramas<input name="g" inputmode="decimal" value="${a[8] ? br(a[8], a[8] % 1 ? 1 : 0) : 100}" required></label><p class="erro" role="alert"></p><button class="cheio">Acrescentar</button></form>`; },
  manual: () => `<form data-f="manual"><h2>Pelo rótulo</h2><p class="suave">Copie a coluna de 100 g (ou 100 ml) da tabela nutricional.</p><label>Nome<input name="nome" maxlength="60" required></label><div class="dois"><label>Calorias<input name="k" inputmode="decimal" required></label><label>Proteína, g<input name="p" inputmode="decimal"></label><label>Carboidrato, g<input name="c" inputmode="decimal"></label><label>Gordura, g<input name="l" inputmode="decimal"></label><label>Fibra, g<input name="f" inputmode="decimal"></label><label>Quanto comeu, g<input name="g" inputmode="decimal" required></label></div><p class="erro" role="alert"></p><button class="cheio">Acrescentar</button></form>`,
  favorito: () => `<form data-f="favorito"><h2>Guardar prato habitual</h2><label>Nome<input name="nome" maxlength="40" required placeholder="Café de todo dia"></label><button class="cheio">Guardar</button></form>`,
  peso: () => `<form data-f="peso"><h2>Registrar peso</h2><p class="suave">De preferência ao acordar, sempre na mesma balança. O app mostra a média de 7 dias.</p><div class="dois">${dataCampo(hoje())}<label>Peso, kg<input name="kg" inputmode="decimal" required></label></div><p class="erro" role="alert"></p><button class="cheio">Salvar</button></form>`,
  medidas: () => `<form data-f="medidas"><h2>Registrar medidas</h2><p class="suave">Cintura: no meio entre a última costela e o osso do quadril, ao soltar o ar. Uma vez por mês basta.</p>${dataCampo(hoje())}<div class="dois"><label>Cintura, cm<input name="cintura" inputmode="decimal"></label><label>Quadril, cm<input name="quadril" inputmode="decimal"></label></div><p class="erro" role="alert"></p><button class="cheio">Salvar</button></form>`,
  exame: () => `<form data-f="exame"><h2>Exame de gordura corporal</h2>${dataCampo(hoje())}<label>Tipo<select name="tipo"><option>Bioimpedância</option><option>DEXA</option><option>Dobras cutâneas</option><option>Outro</option></select></label><div class="dois"><label>Gordura, %<input name="gordura" inputmode="decimal" required></label><label>Peso no exame, kg<input name="peso" inputmode="decimal" value="${pesoAtual() ? br(pesoAtual(), 1) : ''}"></label><label>Massa magra, kg<input name="massaMagra" inputmode="decimal" placeholder="opcional"></label><label>Gordura visceral<input name="visceral" inputmode="decimal" placeholder="opcional"></label></div><p class="erro" role="alert"></p><button class="cheio">Salvar exame</button></form>`,
  dia: () => { const d = doDiaUm('dia', S.dia)?.dados || {}; return `<form data-f="dia"><h2>Como foi o dia</h2><div class="dois"><label>Treino de força, min<input name="forca" inputmode="numeric" value="${d.forca || ''}"></label><label>Cardio, min<input name="cardio" inputmode="numeric" value="${d.cardio || ''}"></label><label>Passos<input name="passos" inputmode="numeric" value="${d.passos || ''}"></label><label>Sono, horas<input name="sono" inputmode="decimal" value="${d.sono ? br(d.sono, d.sono % 1 ? 1 : 0) : ''}"></label></div><label>Fome durante o dia<select name="fome"><option value="">Não anotar</option>${['Baixa', 'Normal', 'Alta'].map((x, i) => `<option value="${i + 1}" ${d.fome === i + 1 ? 'selected' : ''}>${x}</option>`).join('')}</select></label>${Dados.perfil.sexo === 'homem' ? '' : `<label class="marca"><input type="checkbox" name="ciclo" ${d.ciclo ? 'checked' : ''}>Menstruada hoje (o peso pode subir por retenção)</label>`}<p class="suave">O exercício não aumenta a meta do dia: a rotina já entra na conta.</p><p class="erro" role="alert"></p><button class="cheio">Salvar</button></form>`; },
  metas: () => `<form data-f="metas"><h2>Metas da nutricionista</h2>${camposMetas(Dados.perfil)}<p class="erro" role="alert"></p><button class="cheio">Salvar metas</button></form>`,
  perfil: () => `<form data-f="perfil"><h2>Meus dados e objetivo</h2>${camposPerfil(Dados.perfil)}<p class="erro" role="alert"></p><button class="cheio">Salvar</button></form>`,
  historico: () => { const l = (t, tit, f) => { const s = Dados.serie(t).reverse().slice(0, 60); return s.length ? `<h2>${tit}</h2><div class="lista">${s.map(r => `<div class="linha"><span class="cresce">${dataBr(r.dia, { day: '2-digit', month: '2-digit', year: '2-digit' })} <span class="suave">${esc(f(r.dados))}</span></span><button class="acao" data-a="apagarReg" data-v="${r.id}" aria-label="Apagar registro de ${dataBr(r.dia)}">Apagar</button></div>`).join('')}</div>` : ''; }; return `<h1 style="font-size:20px">Histórico</h1>${l('exame', 'Exames', d => `${br(d.gordura, 1)}% · ${d.tipo || ''}${d.visceral ? ` · visceral ${br(d.visceral)}` : ''}`)}${l('medidas', 'Medidas', d => [d.cintura && `cintura ${br(d.cintura, 1)}`, d.quadril && `quadril ${br(d.quadril, 1)}`].filter(Boolean).join(' · '))}${l('peso', 'Peso', d => `${br(d.kg, 1)} kg`)}`; },
  conta: () => `<h2>Privacidade e conta</h2><p>Seus registros ficam na sua conta e não aparecem para outras usuárias. Quem administra o banco tem acesso técnico a eles.</p><p>A foto do prato é enviada para a IA da Anthropic estimar os alimentos. O app não guarda a foto.</p><button class="contorno" data-a="folha" data-v="historico">Ver e apagar registros do corpo</button><button class="contorno" data-a="exportar">Baixar cópia dos meus dados</button>${DEMO ? '' : '<button class="contorno" data-a="folha" data-v="senha">Trocar senha</button><button class="contorno" data-a="sair">Sair da conta</button>'}<button class="acao" data-a="folha" data-v="apagarTudo" style="color:#8A1F2B">Apagar todos os meus dados</button><p class="suave">Versão ${CONFIG.versao}</p>`,
  senha: () => `<form data-f="senha"><h2>Trocar senha</h2><label>Nova senha, 8 caracteres ou mais<input name="senha" type="password" minlength="8" autocomplete="new-password" required></label><label>Repita a senha<input name="de_novo" type="password" minlength="8" autocomplete="new-password" required></label><p class="erro" role="alert"></p><button class="cheio">Salvar senha</button></form>`,
  apagarTudo: () => `<h2>Apagar todos os seus dados?</h2><p>Refeições, peso, medidas, exames e metas serão apagados do banco e deste aparelho. Não dá para desfazer.</p><button class="cheio" data-a="apagarTudo" style="background:#8A1F2B">Apagar tudo</button><button class="contorno" data-a="fechar">Cancelar</button>`,
  sairPend: () => `<h2>Há registros ainda não enviados</h2><p>Sem internet, eles existem só neste aparelho. Se sair agora, serão perdidos.</p><button class="cheio" data-a="fechar">Continuar no app</button><button class="acao" data-a="sairJa" style="color:#8A1F2B">Sair e perder</button>`,
  descartar: () => `<h2>Sair sem salvar?</h2><p>As mudanças desta refeição serão perdidas.</p><button class="cheio" data-a="fechar">Continuar editando</button><button class="acao" data-a="descartar" style="color:#8A1F2B">Sair sem salvar</button>`,
  lendo: () => `<div class="lendo"><div class="gira" style="border-style:solid"></div><h2>Lendo a refeição…</h2><p class="suave">Costuma levar alguns segundos.</p></div>`
};

function pintar() {
  const nav = ['hoje', 'semana', 'corpo'].includes(S.tela);
  const f = { hoje: telaHoje, semana: telaSemana, corpo: telaCorpo, conferir: telaConferir, entrar: telaEntrar, bloqueada: telaBloqueada, inicio: telaInicio }[S.tela];
  $('#app').innerHTML = f() + (nav ? `<nav aria-label="Principal"><div><button data-a="ir" data-v="hoje" ${S.tela === 'hoje' ? 'aria-current="page"' : ''}>Hoje</button><button class="cam" data-a="registrar" aria-label="Registrar refeição">${IC.cam}</button><button data-a="ir" data-v="semana" ${S.tela === 'semana' ? 'aria-current="page"' : ''}>Semana</button><button data-a="ir" data-v="corpo" ${S.tela === 'corpo' ? 'aria-current="page"' : ''}>Corpo</button></div></nav>` : '');
}
let voltaFoco = null;
function folha(n) {
  if (n && !S.folha) voltaFoco = document.activeElement;
  if (n) $('#aviso').innerHTML = '';
  S.folha = n; $('#folha').innerHTML = n ? `<div class="veu" data-veu><div class="folha" role="dialog" aria-modal="true" tabindex="-1">${FOLHAS[n]()}</div></div>` : '';
  $('#app').inert = !!n; document.body.style.overflow = n ? 'hidden' : '';
  if (n) (n === 'buscar' ? $('#busca') : $('.folha')).focus({ preventScroll: true }); else if (voltaFoco?.isConnected) voltaFoco.focus({ preventScroll: true });
}
let tAviso;
function aviso(t, acao, fn) { const a = $('#aviso'); a.innerHTML = `<span>${esc(t)}</span>${acao ? `<button>${esc(acao)}</button>` : ''}`; if (acao) a.querySelector('button').onclick = () => { a.innerHTML = ''; fn(); }; clearTimeout(tAviso); tAviso = setTimeout(() => { a.innerHTML = ''; }, 5000); }
const ir = t => { S.tela = t; pintar(); scrollTo(0, 0); };

/* ---------- 6 ações ---------- */
const refPelaHora = () => { const h = new Date().getHours(); return h < 10 ? 'cafe' : h < 15 ? 'almoco' : h < 18 ? 'lanche' : h < 22 ? 'jantar' : 'outros'; };
function abrirDraft(ref, itens = [], extra = {}) {
  const at = refDoDia(S.dia, ref);
  S.draft = { ref, dia: S.dia, id: at[0]?.id || null, juntar: at.slice(1).map(r => r.id), itens: [...at.flatMap(r => structuredClone(r.dados.itens)), ...itens], mudou: itens.length > 0, ...extra };
}
const refEscolhida = () => $('#qualRef')?.value || S.ref || refPelaHora();
const itemDe = (a, g, ia) => ({ id: a[0], nome: a[1], g, k: a[2], p: a[3], c: a[4], l: a[5], f: a[6], ...(ia ? { ia: 1 } : {}) });
function acrescentar(itens, extra = {}) { if (S.tela === 'conferir' && S.draft) { S.draft.itens.push(...itens); S.draft.mudou = true; Object.assign(S.draft, extra); } else abrirDraft(S.ref || refPelaHora(), itens, extra); folha(null); ir('conferir'); }
function mudaG(n, g, input) { const i = S.draft.itens[n]; i.g = Math.max(0, Math.min(5000, g)); S.draft.mudou = true; if (!input) $('#g' + n).value = br(i.g); $('#k' + n).textContent = linhaItem(i); $('#g' + n).closest('.item').querySelectorAll('.opcoes button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v.split(':')[1] === i.g)); const t = totItens(S.draft.itens); $('#total').textContent = br(t.k); $('#faixa').textContent = faixa(t.k, S.draft); }

async function reduzir(arq) {
  const url = URL.createObjectURL(arq);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const f = Math.min(1, 1092 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', .82);
  } finally { URL.revokeObjectURL(url); }
}
const ERROS = { sem_chave: 'A leitura por IA ainda não foi ligada. Use a busca de alimentos.', limite: 'O limite de leituras de hoje acabou. Use a busca de alimentos.', nao_liberada: 'Sua conta ainda não foi liberada.', login: 'Entre de novo na sua conta.' };
let leitura = 0;
async function lerIA(corpo, foto) {
  const n = ++leitura; folha('lendo');
  let r, erro;
  try {
    if (DEMO) { await new Promise(z => setTimeout(z, 900)); r = window.DEMO_IA ? window.DEMO_IA(corpo) : { itens: [{ id: 3, nome: 'Arroz branco', gramas: 120 }, { id: 561, nome: 'Feijão', gramas: 100 }, { id: 410, nome: 'Frango grelhado', gramas: 110 }, { id: 260, nome: 'Azeite', gramas: 8 }], pergunta: 'Teve suco ou refrigerante?', sugestoes: [480, 215] }; }
    else {
      const { data: { session } } = await sb.auth.getSession(); if (!session) throw { erro: 'login' };
      const x = await fetch(CONFIG.url + '/functions/v1/ler-prato', { method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token, apikey: CONFIG.chave, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout?.(75000) });
      r = await x.json().catch(() => ({})); if (!x.ok) throw r;
    }
  } catch (e) { erro = ERROS[e?.erro] || (navigator.onLine === false ? 'Sem internet. Use a busca de alimentos, que funciona sem rede.' : 'Não consegui ler agora. Tente de novo ou use a busca.'); }
  if (n !== leitura || S.folha !== 'lendo') return;
  if (!erro && !r.itens?.length) erro = 'Não encontrei comida. Tente outra foto ou escreva o que comeu.';
  if (erro) { folha(foto ? 'detalhe' : 'texto'); $('.folha .erro').textContent = erro; return; }
  const lote = Date.now();
  if (foto && S.refazer && S.draft) S.draft.itens = S.draft.itens.filter(i => i.ia !== S.draft.lote);
  S.refazer = false;
  const lim = (v, m) => Math.max(0, Math.min(m, Number(v) || 0));
  acrescentar(r.itens.slice(0, 25).map(i => { const a = ALIMENTOS.find(z => z[0] === i.id), g = Math.round(lim(i.gramas, 3000)); return a ? { ...itemDe(a, g), ia: lote } : { id: 0, nome: String(i.nome || 'Alimento').slice(0, 60), g, k: lim(i.kcal, 900), p: lim(i.proteina, 100), c: lim(i.carboidrato, 100), l: lim(i.gordura, 100), f: lim(i.fibra, 100), ia: lote, est: 1 }; }), { ...(foto ? { foto, descricao: S.descricao, lote } : {}), pergunta: String(r.pergunta || '').slice(0, 90), sugestoes: (r.sugestoes || []).map(Number) });
}

const A = {
  ir: v => { if (v === 'hoje') S.dia = hoje(); ir(v); }, folha: v => folha(v), fechar: () => folha(null),
  diaAnt() { S.dia = soma(S.dia, -1); pintar(); }, diaProx() { if (S.dia < hoje()) S.dia = soma(S.dia, 1); pintar(); },
  semAnt() { S.semana = soma(S.semana, -7); pintar(); }, semProx() { S.semana = soma(S.semana, 7); pintar(); },
  agua(v) { Dados.gravar('agua', S.dia, { ml: +v, h: Date.now() }); pintar(); },
  aguaMenos() { const u = Dados.doDia('agua', S.dia).sort((a, b) => (a.dados.h || 0) - (b.dados.h || 0)).at(-1); if (u) Dados.apagar(u.id); pintar(); },
  registrar(v) { S.ref = v || refPelaHora(); if (S.tela !== 'hoje') S.dia = hoje(); folha('registrar'); },
  abrirRef(v) { S.ref = v; abrirDraft(v); ir('conferir'); },
  repetir(v) { S.ref = v; abrirDraft(v, refDoDia(soma(S.dia, -1), v).flatMap(r => structuredClone(r.dados.itens))); ir('conferir'); },
  foto() { S.ref = S.tela === 'conferir' ? S.draft.ref : refEscolhida(); $('#camera').click(); }, galeria() { if (S.folha !== 'detalhe') S.ref = S.tela === 'conferir' ? S.draft.ref : refEscolhida(); $('#galeria').click(); },
  irTexto() { S.ref = refEscolhida(); S.descricao = ''; folha('texto'); }, maisTexto() { S.descricao = ''; folha('texto'); },
  explicar() { S.ref = S.draft.ref; S.foto = S.draft.foto; S.descricao = S.draft.descricao || ''; S.refazer = true; folha('detalhe'); }, irBuscar() { S.ref = refEscolhida(); folha('buscar'); },
  alimento(v) { S.alim = ALIMENTOS.find(a => a[0] === +v); folha('porcao'); },
  medida(v) { document.querySelector('.folha [name=g]').value = br(+v, +v % 1 ? 1 : 0); },
  menos(v) { const i = S.draft.itens[+v]; mudaG(+v, i.g - (i.g <= 20 ? 1 : 10)); }, mais(v) { const i = S.draft.itens[+v]; mudaG(+v, i.g + (i.g < 20 ? 1 : 10)); },
  opcao(v) { const [n, g] = v.split(':').map(Number); mudaG(n, g); },
  faltou(v) { const a = ALIMENTOS.find(x => x[0] === +v), o = OPCOES[a[0]]; S.draft.itens.push(itemDe(a, o ? o[0][1] : a[8] || 50)); S.draft.mudou = true; const y = scrollY; pintar(); scrollTo(0, y); $('#g' + (S.draft.itens.length - 1))?.closest('.item').scrollIntoView({ block: 'center' }); },
  salvarRef() {
    const d = S.draft, its = d.itens.filter(i => i.g > 0); if (!its.length && !d.id) return aviso('Acrescente um alimento antes de salvar.');
    if (its.length) Dados.gravar('refeicao', d.dia, { ref: d.ref, itens: its }, d.id); else Dados.apagar(d.id);
    d.juntar.forEach(id => Dados.apagar(id)); S.draft = null; S.dia = d.dia; ir('hoje'); aviso(its.length ? `${nomeRef(d.ref)}: salvo` : 'Refeição apagada');
  },
  sairDraft() { if (S.draft?.mudou) folha('descartar'); else { S.draft = null; ir('hoje'); } }, descartar() { S.draft = null; folha(null); ir('hoje'); },
  apagarRef() { const d = S.draft, ids = [d.id, ...d.juntar]; ids.forEach(i => Dados.apagar(i)); S.draft = null; ir('hoje'); aviso('Refeição apagada', 'Desfazer', () => { ids.forEach(i => { const r = Dados.regs[i]; Dados.gravar(r.tipo, r.dia, r.dados, r.id); }); pintar(); }); },
  usarFav(v) { S.ref = refEscolhida(); acrescentar(structuredClone(Dados.regs[v].dados.itens)); }, apagarFav(v) { Dados.apagar(v); folha('registrar'); },
  apagarReg(v) { const r = Dados.regs[v]; Dados.apagar(v); folha('historico'); pintar(); aviso('Registro apagado', 'Desfazer', () => { Dados.gravar(r.tipo, r.dia, r.dados, r.id); if (S.folha) folha(S.folha); pintar(); }); },
  async exportar() {
    const t = JSON.stringify({ gerado: new Date().toISOString(), perfil: Dados.perfil, registros: Object.values(Dados.regs).filter(r => !r.apagado).map(({ id, dia, tipo, dados }) => ({ id, dia, tipo, dados })) }, null, 1);
    const f = new File([t], `meu-prato-${hoje()}.json`, { type: 'application/json' });
    try { if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f] }); return; } } catch (e) { if (e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  async apagarTudo(v, b) {
    b.disabled = true; clearTimeout(Dados.t);
    if (!DEMO) { if (Dados.rodando) await Dados.rodando; const a = await sb.from('registros').delete().eq('user_id', Dados.uid), c = await sb.from('perfis').delete().eq('user_id', Dados.uid); if (a.error || c.error) { b.disabled = false; return aviso('Não consegui apagar agora. Verifique a internet e tente de novo.'); } }
    try { localStorage.removeItem(Dados.chave()); } catch (e) { /* nada guardado */ }
    Dados.abrir(Dados.uid); folha(null); ir('inicio'); aviso('Dados apagados');
  },
  tentar: () => entrarNoApp(),
  async sair() { if (sb && Dados.uid && Dados.pendentes() && S.tela !== 'bloqueada') { const ok = await Dados.sincronizar(); if (!ok || Dados.pendentes()) return folha('sairPend'); } A.sairJa(); },
  async sairJa() { clearTimeout(Dados.t); const k = Dados.chave(); await sb.auth.signOut({ scope: 'local' }); try { localStorage.removeItem(k); localStorage.removeItem('meuprato-uid'); } catch (e) { /* nada guardado */ } Dados.uid = null; folha(null); S.modo = 'entrar'; S.msg = ''; ir('entrar'); }
};

const faixaOk = (v, a, b) => v != null && !isNaN(v) && v >= a && v <= b;
function lerPerfil(fd) {
  const alt = lerNum(fd.get('altura')), altura = alt && alt < 3 ? alt * 100 : alt, nasc = fd.get('nascimento'), alvo = lerNum(fd.get('pesoAlvo')), ob = fd.get('objetivo');
  if (!nasc || idade(nasc) < 12 || idade(nasc) > 110) return 'Confira a data de nascimento.';
  if (!faixaOk(altura, 120, 220)) return 'Confira a altura em centímetros, como 165.';
  if (alvo != null && !faixaOk(alvo, 30, 300)) return 'Confira o peso que quer alcançar.';
  if (alvo != null && imcDe(alvo, altura) < 18.5) return `Esse peso ficaria abaixo do saudável para sua altura. O mínimo é ${br(Math.ceil(18.5 * (altura / 100) ** 2 * 10) / 10, 1)} kg.`;
  return { nome: fd.get('nome').trim(), nascimento: nasc, altura: Math.round(altura), sexo: fd.get('sexo'), rotina: fd.get('rotina'), objetivo: ob === 'manter' ? 'manter' : 'perder', corte: ob === 'manter' ? 0 : +ob, pesoAlvo: alvo, saude: fd.getAll('saude') };
}
function lerMetas(fd) {
  const k = lerNum(fd.get('kcal')), p = lerNum(fd.get('prot')); let a = lerNum(fd.get('agua')); if (a && a < 10) a *= 1000;
  if (k != null && !faixaOk(k, 800, 5000)) return 'Confira as calorias. Abaixo de 800 por dia só com controle médico, fora do app.';
  if (p != null && !faixaOk(p, 20, 300)) return 'Confira a proteína, em gramas por dia.';
  if (a != null && !faixaOk(a, 300, 6000)) return 'Confira a água, em ml por dia.';
  return { prof: { kcal: k ? Math.round(k) : null, prot: p ? Math.round(p) : null, agua: a ? Math.round(a) : null } };
}
const diaOk = d => /^\d{4}-\d\d-\d\d$/.test(d || '') && d <= hoje();
const F = {
  async entrar(fd) { const { error } = await sb.auth.signInWithPassword({ email: fd.get('email').trim(), password: fd.get('senha') }); if (error) return /confirm/i.test(error.message) ? 'Confirme seu e-mail pelo link que enviamos.' : /fetch|network/i.test(error.message) ? 'Sem internet agora.' : 'E-mail ou senha não conferem.'; S.msg = ''; await entrarNoApp(); },
  async nova(fd) { const { error } = await sb.auth.updateUser({ password: fd.get('senha') }); if (error) return 'Não consegui salvar. Escolha outra senha ou peça um novo link.'; S.novaSenha = false; aviso('Senha salva'); entrarNoApp(); },
  async senha(fd) { if (fd.get('senha') !== fd.get('de_novo')) return 'As duas senhas não são iguais.'; const { error } = await sb.auth.updateUser({ password: fd.get('senha') }); if (error) return 'Não consegui trocar agora. Saia, entre de novo e repita.'; folha(null); aviso('Senha trocada'); },
  inicio(fd) { const p = lerPerfil(fd); if (typeof p === 'string') return p; const kg = lerNum(fd.get('peso')); if (!faixaOk(kg, 30, 300)) return 'Confira o peso.'; const m = lerMetas(fd); if (typeof m === 'string') return m; Dados.gravarPerfil({ ...p, ...m }); const at = doDiaUm('peso', hoje()); Dados.gravar('peso', hoje(), { kg }, at?.id); ir('hoje'); if (!matchMedia('(display-mode: standalone)').matches && !DEMO) aviso(/iphone|ipad/i.test(navigator.userAgent) ? 'Para instalar: Compartilhar, depois Adicionar à Tela de Início.' : 'Para instalar: menu do navegador, depois Adicionar à tela inicial.'); },
  perfil(fd) { const p = lerPerfil(fd); if (typeof p === 'string') return p; Dados.gravarPerfil(p); folha(null); pintar(); },
  metas(fd) { const m = lerMetas(fd); if (typeof m === 'string') return m; Dados.gravarPerfil(m); folha(null); pintar(); if (m.prof.kcal && m.prof.kcal < 1200) aviso('Meta abaixo de 1.200 kcal: confirme o número com a nutricionista.'); },
  peso(fd) { const kg = lerNum(fd.get('kg')), dia = fd.get('dia'); if (!diaOk(dia)) return 'Confira a data.'; if (!faixaOk(kg, 30, 300)) return 'Confira o peso.'; Dados.gravar('peso', dia, { kg }, doDiaUm('peso', dia)?.id); folha(null); pintar(); },
  medidas(fd) { const dia = fd.get('dia'), c = lerNum(fd.get('cintura')), q = lerNum(fd.get('quadril')); if (!diaOk(dia)) return 'Confira a data.'; if (c == null && q == null) return 'Preencha cintura ou quadril.'; if ((c != null && !faixaOk(c, 40, 200)) || (q != null && !faixaOk(q, 50, 220))) return 'Confira as medidas em centímetros.'; const at = doDiaUm('medidas', dia); Dados.gravar('medidas', dia, { ...at?.dados, ...(c != null ? { cintura: c } : {}), ...(q != null ? { quadril: q } : {}) }, at?.id); folha(null); pintar(); },
  exame(fd) { const dia = fd.get('dia'), g = lerNum(fd.get('gordura')), kg = lerNum(fd.get('peso')), v = lerNum(fd.get('visceral')); let mm = lerNum(fd.get('massaMagra')); if (!diaOk(dia)) return 'Confira a data.'; if (!faixaOk(g, 3, 70)) return 'Confira o percentual de gordura.'; if (kg != null && !faixaOk(kg, 30, 300)) return 'Confira o peso.'; if (mm != null && !faixaOk(mm, 15, 150)) return 'Confira a massa magra.'; if (v != null && !faixaOk(v, 0, 300)) return 'Confira a gordura visceral.'; if (mm == null && kg) mm = kg * (1 - g / 100); const r1 = x => Math.round(x * 10) / 10; Dados.gravar('exame', dia, { gordura: g, tipo: fd.get('tipo'), peso: kg, massaMagra: mm ? r1(mm) : null, massaGorda: kg ? r1(kg * g / 100) : null, visceral: v }, doDiaUm('exame', dia)?.id); folha(null); pintar(); },
  dia(fd) { const n = k => lerNum(fd.get(k)), d = { forca: n('forca'), cardio: n('cardio'), passos: n('passos'), sono: n('sono'), fome: +fd.get('fome') || null, ciclo: fd.has('ciclo') }; if ([['forca', 600], ['cardio', 900], ['passos', 100000], ['sono', 24]].some(([k, m]) => d[k] != null && !faixaOk(d[k], 0, m))) return 'Confira os números.'; Dados.gravar('dia', S.dia, d, doDiaUm('dia', S.dia)?.id); folha(null); pintar(); },
  porcao(fd) { const g = lerNum(fd.get('g')); if (!faixaOk(g, .5, 5000)) return 'Confira a quantidade.'; acrescentar([itemDe(S.alim, g)]); },
  manual(fd) { const v = {}; for (const k of 'kpclfg') v[k] = lerNum(fd.get(k)) ?? 0; if (!fd.get('nome').trim() || !faixaOk(v.k, 0, 900) || !faixaOk(v.g, .5, 5000) || 'pclf'.split('').some(k => !faixaOk(v[k], 0, 100))) return 'Confira os números: eles devem ser por 100 g.'; acrescentar([{ id: 0, nome: fd.get('nome').trim(), ...v }]); },
  texto(fd) { S.descricao = fd.get('texto').trim(); lerIA({ texto: S.descricao }); },
  detalhe(fd) { S.descricao = fd.get('texto').trim(); lerIA({ imagem: S.foto.split(',')[1], texto: S.descricao }, S.foto); },
  favorito(fd) { Dados.gravar('favorito', hoje(), { nome: fd.get('nome').trim(), itens: S.draft.itens.filter(i => i.g > 0) }); folha(null); aviso('Guardado em pratos habituais'); }
};

function buscar(t) {
  const ps = semAcento(t).split(/\s+/).filter(Boolean); if (ps.join('').length < 2) return '<p class="suave">Digite ao menos 2 letras.</p>';
  const l = ALIMENTOS.map(a => { const n = semAcento(a[1]); return ps.every(p => n.includes(p)) ? [a, (n.startsWith(ps[0]) ? 0 : 2) + (a[7] ? 0 : 1) + n.length / 200] : null; }).filter(Boolean).sort((a, b) => a[1] - b[1]).slice(0, 30);
  return l.length ? `<div class="lista">${l.map(([a]) => `<button class="linha" data-a="alimento" data-v="${a[0]}"><span class="cresce">${esc(a[1])}</span><span class="suave">${br(a[2])}/100 g</span></button>`).join('')}</div>` : '<p class="suave">Nada encontrado. Tente outra palavra ou digite pelo rótulo.</p>';
}

/* ---------- 7 entrada ---------- */
document.addEventListener('click', e => {
  if (e.target.matches?.('[data-veu]') && S.folha !== 'lendo') return folha(null);
  const b = e.target.closest?.('[data-a]'); if (b && !b.disabled) A[b.dataset.a]?.(b.dataset.v, b);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.folha) { leitura++; folha(null); } });
document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-f]'); if (!f) return; e.preventDefault();
  const b = f.querySelector('.cheio'), er = f.querySelector('.erro'), rot = b.innerHTML; b.disabled = true; if (f.dataset.f === 'entrar') b.innerHTML = '<span class="gira"></span>Entrando…'; if (er) er.textContent = '';
  let m; try { m = await F[f.dataset.f](new FormData(f)); } catch (x) { m = 'Algo deu errado. Tente de novo.'; }
  if (f.isConnected) { b.disabled = false; b.innerHTML = rot; if (typeof m === 'string' && er) { er.textContent = m; er.scrollIntoView({ block: 'nearest' }); } }
});
document.addEventListener('input', e => {
  if (e.target.id === 'busca') $('#achados').innerHTML = buscar(e.target.value);
  else if (e.target.dataset.g != null) { const g = lerNum(e.target.value); if (g != null && !isNaN(g)) mudaG(+e.target.dataset.g, g, true); }
});
for (const id of ['camera', 'galeria']) $('#' + id).addEventListener('change', async e => {
  const arq = e.target.files[0]; e.target.value = ''; if (!arq) return;
  try { const mesma = S.folha === 'detalhe', escrito = mesma ? $('.folha textarea').value : ''; S.foto = await reduzir(arq); S.descricao = escrito; S.refazer = false; folha('detalhe'); } catch (x) { folha(null); aviso('Não consegui abrir essa foto. Tente outra.'); }
});
const editando = () => S.folha || ['conferir', 'inicio', 'entrar'].includes(S.tela);
async function atualizar() { if (!Dados.uid || DEMO) return; const h = hoje(); if (S.visto && S.visto !== h && S.dia === S.visto) { S.dia = h; S.semana = segunda(h); } S.visto = h; await Dados.sincronizar(); if (!editando()) pintar(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) atualizar(); });
addEventListener('online', () => sb ? entrarNoApp() : 0);

let entrando = 0;
async function entrarNoApp() {
  const n = ++entrando, { data: { session } } = await sb.auth.getSession(); if (n !== entrando) return;
  if (!session) {
    let u = null; try { u = localStorage.getItem('meuprato-uid'); } catch (e) { /* sem acesso */ }
    if (u && navigator.onLine === false) { Dados.abrir(u); if (Dados.perfil.altura) return ir('hoje'); }
    Dados.uid = null; return ir('entrar');
  }
  try { localStorage.setItem('meuprato-uid', session.user.id); } catch (e) { /* sem acesso */ }
  if (S.novaSenha) { S.modo = 'nova'; return ir('entrar'); }
  if (Dados.uid !== session.user.id) { Dados.abrir(session.user.id); if (Dados.perfil.altura) ir('hoje'); }
  // libera e busca os dados ao mesmo tempo, para abrir mais rápido
  const [{ data: ok, error }, sinc] = await Promise.all([sb.rpc('conta_liberada'), Dados.sincronizar()]); if (n !== entrando) return;
  if (error) { if (!Dados.perfil.altura) { S.msg = 'Sem conexão com o servidor. Tente de novo.'; ir('entrar'); } return; }
  if (!ok) return ir('bloqueada');
  if (!Dados.perfil.altura) { if (!sinc) { S.msg = 'Não consegui buscar seus dados. Tente de novo.'; return ir('entrar'); } return ir('inicio'); }
  if (['entrar', 'bloqueada', 'abrindo'].includes(S.tela)) ir('hoje'); else if (!editando()) pintar();
}
function iniciar() {
  S.visto = hoje();
  if (DEMO) { Dados.uid = 'demo'; window.DEMO_DADOS?.(Dados); return ir(Dados.perfil.altura ? 'hoje' : 'inicio'); }
  sb = supabase.createClient(CONFIG.url, CONFIG.chave);
  sb.auth.onAuthStateChange((ev, s) => {
    if (ev === 'PASSWORD_RECOVERY') { S.novaSenha = true; S.modo = 'nova'; setTimeout(() => ir('entrar'), 0); }
    else if (ev === 'SIGNED_OUT' && Dados.uid) { Dados.uid = null; setTimeout(() => ir('entrar'), 0); }
  });
  entrarNoApp();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
iniciar();
