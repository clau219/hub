// Contas do agente de ideias, sem IA e sem rede: o que os dados do negócio dizem, em texto curto para o Claude ler.
// Só totais: nenhum nome, telefone, mensagem ou documento de cliente sai daqui.

const DIA = 864e5;
export const somaDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * DIA).toISOString().slice(0, 10);
const noitesEntre = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / DIA);
const dm = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const reais = v => 'R$ ' + Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesAno = ym => `${MESES[+ym.slice(5, 7) - 1]}/${ym.slice(0, 4)}`;
const vale = b => b.status === 'confirmada';
const n = (q, um, varios) => `${q} ${q === 1 ? um : varios}`;

// Noites ocupadas (reserva ou bloqueio) de uma casa
function ocupadas(casa, bookings) {
  const s = new Set();
  for (const b of bookings) {
    if (b.property_id !== casa || (!vale(b) && b.status !== 'bloqueio')) continue;
    for (let d = b.checkin; d < b.checkout; d = somaDias(d, 1)) s.add(d);
  }
  return s;
}

// Janelas livres de 2 ou mais noites entre hoje e `dias` à frente: [[entrada, saída]]
export function janelas(casa, bookings, hoje, dias = 75) {
  const oc = ocupadas(casa, bookings), out = [], fim = somaDias(hoje, dias);
  let ini = null;
  for (let d = hoje; d <= fim; d = somaDias(d, 1)) {
    const livre = d < fim && !oc.has(d);
    if (livre && !ini) ini = d;
    if (!livre && ini) { if (noitesEntre(ini, d) >= 2) out.push([ini, d]); ini = null; }
  }
  return out;
}

export function fatosCasas({ hoje, casas, bookings }) {
  const l = ['OCUPAÇÃO E JANELAS LIVRES (calendário real)'];
  const meses = [...new Set(Array.from({ length: 120 }, (_, i) => somaDias(hoje, i).slice(0, 7)))].slice(0, 4);
  for (const c of casas) {
    const oc = ocupadas(c.id, bookings);
    const ocup = meses.map(m => {
      const dias = Array.from({ length: 31 }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`)
        .filter(d => d >= hoje && somaDias(d, 0) === d);
      const cheias = dias.filter(d => oc.has(d)).length;
      return `${mesAno(m)}: ${cheias} de ${dias.length} noites ocupadas`;
    });
    const js = janelas(c.id, bookings, hoje);
    l.push(`- ${c.nome}: ${ocup.join('; ')}. Janelas livres nos próximos 75 dias: ${js.map(([a, b]) => `${dm(a)} a ${dm(b)} (${noitesEntre(a, b)} noites)`).join(', ') || 'nenhuma'}.`);
  }

  const grupo = (titulo, de, ate) => {
    const sel = bookings.filter(b => vale(b) && b.checkin >= de && b.checkin < ate);
    l.push('', titulo);
    if (!sel.length) return l.push('- nenhuma reserva');
    for (const origem of [...new Set(sel.map(b => b.origem || 'outro'))].sort()) {
      const r = sel.filter(b => (b.origem || 'outro') === origem), comValor = r.filter(b => +b.valor > 0);
      const noites = r.reduce((s, b) => s + noitesEntre(b.checkin, b.checkout), 0);
      const valor = comValor.reduce((s, b) => s + +b.valor, 0), nv = comValor.reduce((s, b) => s + noitesEntre(b.checkin, b.checkout), 0);
      l.push(`- ${origem === 'direto' ? 'reserva direta' : origem}: ${n(r.length, 'reserva', 'reservas')}, ${n(noites, 'noite', 'noites')}, ${reais(valor)}${nv ? `, média de ${reais(valor / nv)} por noite` : ''}`);
    }
  };
  grupo('RESERVAS COM ENTRADA NOS ÚLTIMOS 90 DIAS (por canal)', somaDias(hoje, -90), hoje);
  grupo('RESERVAS JÁ CONFIRMADAS COM ENTRADA NOS PRÓXIMOS 120 DIAS (por canal)', hoje, somaDias(hoje, 120));
  return l.join('\n');
}

// Conversas do WhatsApp das casas nos últimos 30 dias
export function fatosWhatsapp({ agora, mensagens, deals = [], bookings = [] }) {
  const t = agora.getTime(), pessoas = new Set(), cotadas = new Set(), grandes = new Set(), meses = {}, porPessoa = new Map();
  let falhas = 0;
  for (const m of [...mensagens].sort((a, b) => String(a.enviado_em).localeCompare(String(b.enviado_em)))) {
    porPessoa.set(m.wa_id, m);
    if (m.cotacao) cotadas.add(m.wa_id);
    if (m.direcao !== 'in') continue;
    pessoas.add(m.wa_id);
    const x = m.extracao || {};
    if (/^falha ao enviar/.test(x.robo || '')) falhas++;
    if (/^\d{4}-\d{2}/.test(x.checkin || '')) (meses[x.checkin.slice(0, 7)] ||= new Set()).add(m.wa_id);
    if (+x.hospedes > 6) grandes.add(m.wa_id);
  }
  const semResposta = [...porPessoa.values()].filter(m => {
    const h = (t - Date.parse(m.enviado_em)) / 36e5;
    return m.direcao === 'in' && h > 24 && h < 14 * 24 && !['reaction', 'system', 'unsupported', 'revoke'].includes(m.tipo) && m.extracao?.assunto !== 'agradecimento';
  }).length;
  const desde = new Date(t - 30 * DIA).toISOString();
  const novos = l => l.filter(x => String(x.created_at || '') >= desde);
  const l = ['CONVERSAS NO WHATSAPP DAS CASAS (últimos 30 dias)',
    `- ${n(pessoas.size, 'pessoa escreveu', 'pessoas escreveram')}; ${n(cotadas.size, 'recebeu cotação', 'receberam cotação')} do robô`,
    `- pedidos de aluguel abertos no período: ${novos(deals.filter(d => d.negocio === 'aluguel')).length}; reservas diretas criadas no período: ${novos(bookings.filter(b => b.origem === 'direto' && vale(b))).length}`,
    `- ${n(semResposta, 'conversa está', 'conversas estão')} há mais de 24 h (e menos de 14 dias) com a última palavra do cliente, sem resposta`,
    `- respostas do robô que não saíram por falha de envio: ${falhas}`];
  if (grandes.size) l.push(`- grupos com mais de 6 pessoas: ${grandes.size}`);
  const ms = Object.entries(meses).sort();
  if (ms.length) l.push(`- meses pedidos: ${ms.map(([m, s]) => `${mesAno(m)} (${n(s.size, 'pessoa', 'pessoas')})`).join(', ')}`);
  return l.join('\n');
}

// Posts e gasto de IA de uma das agências (arquivos do repositório público dela)
export function fatosInstagram({ agora, historico = [], uso = '' }) {
  const t = agora.getTime();
  const posts = historico.filter(h => h.tipo === 'post' && !h.excluido && t - Date.parse(h.data) < 21 * DIA);
  const ROT = [['reach', 'alcance'], ['views', 'visualizações'], ['curtidas', 'curtidas'], ['comentarios', 'comentários'], ['saved', 'salvos'], ['shares', 'compartilhamentos']];
  const l = ['POSTS DOS ÚLTIMOS 21 DIAS'];
  for (const p of posts) {
    const m = p.metricas || {}, txt = ROT.filter(([k]) => typeof m[k] === 'number').map(([k, r]) => `${r} ${m[k]}`).join(', ');
    l.push(`- ${dm(p.data)} | ${p.formato} | ${p.pilar} | "${String(p.gancho || '').replace(/\*/g, '')}" | ${txt || 'sem métricas'}`);
  }
  if (!posts.length) l.push('- nenhum');
  const custo = (de, ate) => String(uso).split('\n').reduce((s, linha) => {
    try { const x = JSON.parse(linha), d = (t - Date.parse(x.quando)) / DIA; return d >= de && d < ate ? s + (+x.usd || 0) : s; } catch { return s; }
  }, 0);
  const usd = v => v.toFixed(2).replace('.', ',');
  const [a, b] = [custo(0, 7), custo(7, 14)];
  if (a || b) l.push(`Gasto de IA da agência: US$ ${usd(a)} nos últimos 7 dias; US$ ${usd(b)} nos 7 dias anteriores.`);
  return l.join('\n');
}

// Feriados nacionais e datas fortes dos próximos `dias`
export function datas(hoje, dias = 130) {
  const out = [];
  for (const y of [+hoje.slice(0, 4), +hoje.slice(0, 4) + 1]) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, L = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * L) / 451);
    const mes = Math.floor((h + L - 7 * m + 114) / 31), dia = ((h + L - 7 * m + 114) % 31) + 1;
    const pascoa = `${y}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    const maes = Array.from({ length: 7 }, (_, x) => `${y}-05-${String(8 + x).padStart(2, '0')}`).find(x => new Date(x + 'T12:00:00Z').getUTCDay() === 0);
    out.push([`${y}-01-01`, 'Ano-novo'], [somaDias(pascoa, -47), 'Carnaval (terça)'], [somaDias(pascoa, -2), 'Sexta-feira Santa'], [pascoa, 'Páscoa'], [`${y}-04-21`, 'Tiradentes'],
      [`${y}-05-01`, 'Dia do Trabalho'], [maes, 'Dia das Mães'], [somaDias(pascoa, 60), 'Corpus Christi'], [`${y}-06-12`, 'Dia dos Namorados'], [`${y}-06-24`, 'São João'], [`${y}-09-07`, 'Independência'],
      [`${y}-10-12`, 'Nossa Senhora Aparecida'], [`${y}-11-02`, 'Finados'], [`${y}-11-15`, 'Proclamação da República'], [`${y}-11-20`, 'Consciência Negra'], [`${y}-12-25`, 'Natal']);
  }
  const SEM = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  return out.filter(([d]) => d >= hoje && d <= somaDias(hoje, dias)).sort()
    .map(([d, nome]) => `${dm(d)}/${d.slice(0, 4)} (${SEM[new Date(d + 'T12:00:00Z').getUTCDay()]}): ${nome}`).join('\n');
}

// Números que a proposta cita e que não estão em nenhum dado enviado: a tela pede para conferir
export function numerosSemFonte(texto, fontes) {
  const nums = s => (String(s).match(/\d+(?:[.,]\d+)*/g) || []).map(x => x.replace(/[.,]0+$/, '').replace(/[.,]/g, ''));
  const tem = new Set(nums(fontes));
  return [...new Set(nums(texto).filter(x => x.length > 1 && !tem.has(x)))];
}
