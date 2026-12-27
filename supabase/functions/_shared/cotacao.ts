// Preço da reserva direta e dias livres das casas, para o robô do WhatsApp e o assistente do dono.
// O Airbnb (airbnb-quote) diz o que está livre e o mínimo de noites; o valor sai da tabela direta (app_config
// 'precos_diretos', as diárias do Stays), nunca do Airbnb, que cobra 15% a mais e a limpeza.
//   { "atualizado_em": "2026-12-25", "pet": 150, "limitar_ao_airbnb": false,
//     "casas": { "QS39": { "max": 8, "inclui": 6, "extra": 150, "diarias": { "2027-01-20": 1000 } } } }
// Data sem diária na tabela, tabela ilegível ou calendário parado: não informa valor (preco_falha), fica para o Claudio.
// Sem a chave 'precos_diretos' (tabela nunca cadastrada) vale o preço do Airbnb, como antes.
const SB_URL = () => Deno.env.get('SUPABASE_URL')!;
const SB_KEY = () => Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const DIA = 864e5;
export const somaDias = (iso: string, n: number) => new Date(Date.parse(iso) + n * DIA).toISOString().slice(0, 10);
const difDias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DIA);
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const reais = (v: number) => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
const hojePipa = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const SYNC_MAX_H = 6; // calendário do Stays sem atualizar há mais que isso: não afirma o que está livre

export type CasaPreco = { max?: number; inclui?: number; extra?: number; diarias: Record<string, number> };
export type Tabela = { atualizado_em?: string; pet?: number; limitar_ao_airbnb?: boolean; casas: Record<string, CasaPreco> };
type Reserva = { property_id: string; checkin: string; checkout: string };
export type Periodo = { de: string; ate: string; noites: number };

// null = nunca cadastrada; 'falha' = existe, mas não deu para ler
export async function lerTabela(sb: any): Promise<Tabela | null | 'falha'> {
  const { data, error } = await sb.from('app_config').select('value').eq('key', 'precos_diretos').maybeSingle();
  if (error) return 'falha';
  if (!data) return null;
  try { const t = JSON.parse(data.value); return t?.casas && typeof t.casas === 'object' ? t : 'falha'; } catch { return 'falha'; }
}

// Diárias + pessoa extra por noite + pet por estadia. null se faltar a diária de alguma noite
export function precoDireto(t: Tabela, casa: string, ci: string, co: string, hospedes: number, pets = 0) {
  const c = t.casas[casa], n = difDias(ci, co);
  if (!c?.diarias || n < 1) return null;
  let diarias = 0;
  for (let i = 0; i < n; i++) { const v = +c.diarias[somaDias(ci, i)]; if (!(v > 0)) return null; diarias += v; }
  const extras = Math.max(0, hospedes - (c.inclui || 99));
  const extra = extras * (c.extra || 0) * n, pet = pets > 0 ? t.pet || 0 : 0;
  return { total: Math.round((diarias + extra + pet) * 100) / 100, diarias, extras, extra, extra_dia: c.extra || 0, pet };
}

// Trechos sem reserva dentro de [de, ate), a partir de amanhã, com pelo menos `min` noites
export function periodosLivres(reservas: Reserva[], casa: string, de: string, ate: string, min = 2): Periodo[] {
  const ini = [de, somaDias(hojePipa(), 1)].sort().at(-1)!;
  const out: Periodo[] = [];
  let livre = ini;
  const fecha = (fim: string) => { const n = difDias(livre, fim); if (n >= min) out.push({ de: livre, ate: fim, noites: n }); };
  for (const r of reservas.filter(r => r.property_id === casa && r.checkout > ini && r.checkin < ate).sort((a, b) => a.checkin.localeCompare(b.checkin))) {
    if (r.checkin > livre) fecha(r.checkin);
    if (r.checkout > livre) livre = r.checkout;
  }
  if (livre < ate) fecha(ate);
  return out;
}

export async function lerReservas(sb: any): Promise<{ reservas: Reserva[]; ok: boolean }> {
  const [b, f] = await Promise.all([
    sb.from('bookings').select('property_id,checkin,checkout,status').neq('status', 'cancelada').gte('checkout', hojePipa()),
    sb.from('calendar_sources').select('url,ultimo_sync'),
  ]);
  // Só confia se os calendários do Stays foram lidos há pouco (ical-sync, a cada 15 min)
  const stays = (f.data || []).filter((x: any) => /stays\.net/.test(x.url || ''));
  const ok = !b.error && !f.error && stays.length > 0 && stays.every((x: any) => Date.now() - Date.parse(x.ultimo_sync || '') < SYNC_MAX_H * 3600e3);
  return { reservas: (b.data || []) as Reserva[], ok };
}

async function consultarAirbnb(checkin: string, checkout: string, adultos: number, pets?: number | null, casas?: string[]) {
  try {
    const r = await fetch(`${SB_URL()}/functions/v1/airbnb-quote`, {
      method: 'POST', headers: { Authorization: `Bearer ${SB_KEY()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ checkin, checkout, adultos, ...(pets ? { pets } : {}), ...(casas ? { casas } : {}) }), signal: AbortSignal.timeout(40000),
    });
    return await r.json();
  } catch (e) { console.error('airbnb-quote', e); return null; }
}

export async function cotar(sb: any, checkin: string, checkout: string, adultos: number, pets?: number | null, casas?: string[]) {
  const tabela = await lerTabela(sb);
  if (!tabela) return consultarAirbnb(checkin, checkout, adultos, pets, casas);
  // As três casas aceitam pet na reserva direta: o Airbnb é consultado sem pet, e a taxa vem da tabela
  const [cot, agenda] = await Promise.all([consultarAirbnb(checkin, checkout, adultos, null, casas), lerReservas(sb)]);
  if (!cot?.casas?.length) return cot;
  if (tabela === 'falha' || !agenda.ok) return { ...cot, preco_falha: tabela === 'falha' ? 'tabela de preços ilegível' : 'calendário do Stays sem atualizar', casas: [], mensagem: null };
  const noites = difDias(checkin, checkout);
  const valor = (casa: string, ci: string, co: string, airbnb?: number | null) => {
    const p = precoDireto(tabela, casa, ci, co, adultos, pets || 0);
    if (!p) return null;
    // Opcional (decisão do Claudio): a direta nunca sai mais cara que o anúncio do Airbnb
    const teto = tabela.limitar_ao_airbnb && airbnb != null && airbnb + p.pet < p.total;
    return { ...p, total: teto ? airbnb! + p.pet : p.total, ...(teto ? { limitado_ao_airbnb: true } : {}) };
  };
  const ocupada = (casa: string, ci: string, co: string) => agenda.reservas.some(r => r.property_id === casa && r.checkin < co && r.checkout > ci);
  const casasR = await Promise.all(cot.casas.map(async (c: any) => {
    const base: any = { id: c.id, nome: c.nome, status: c.status, min_noites: c.min_noites ?? null };
    const max = tabela.casas[c.id]?.max;
    if (max && adultos > max) return { ...base, status: 'capacidade', max };
    if (c.status === 'erro') return base;
    if (c.status === 'livre' && ocupada(c.id, checkin, checkout)) base.status = 'ocupada';
    if (base.status === 'livre') {
      const v = valor(c.id, checkin, checkout, c.total);
      return v ? { ...base, ...v, airbnb: c.total } : { ...base, status: 'sem_preco' };
    }
    if (base.status === 'capacidade') return base;
    // O Airbnb fecha datas muito à frente: sem reserva nossa e sem diária na tabela, não é "ocupada", é sem preço
    if (base.status === 'ocupada' && !ocupada(c.id, checkin, checkout) && !valor(c.id, checkin, checkout)) return { ...base, status: 'sem_preco' };
    // Mínimo de noites: a mesma entrada com o mínimo. Ocupada: mesma duração, na data livre mais próxima (30 dias)
    let alt: { checkin: string; checkout: string } | null = null;
    if (base.status === 'min_noites') {
      const fim = somaDias(checkin, c.min_noites || noites + 1);
      if (!ocupada(c.id, checkin, fim)) alt = { checkin, checkout: fim };
    } else {
      const n = Math.max(noites, c.min_noites || 1);
      for (let k = 1; k <= 30 && !alt; k++) for (const d of [k, -k]) {
        const ci = somaDias(checkin, d), co = somaDias(ci, n);
        if (ci > hojePipa() && !ocupada(c.id, ci, co)) { alt = { checkin: ci, checkout: co }; break; }
      }
    }
    const livres = periodosLivres(agenda.reservas, c.id, somaDias(checkin, -10), somaDias(checkin, 75), c.min_noites || 2)
      .filter(l => l.ate <= checkin || l.de >= checkout || base.status === 'min_noites').slice(0, 3);
    // Sem a mesma duração por perto: o período livre mais próximo, com as noites que couberem
    if (!alt && base.status === 'ocupada' && livres.length) {
      const dist = (l: Periodo) => Math.min(Math.abs(difDias(l.de, checkin)), Math.abs(difDias(l.ate, checkin)));
      const l = [...livres].sort((a, b) => dist(a) - dist(b))[0];
      alt = { checkin: l.de, checkout: somaDias(l.de, Math.min(noites, l.noites)) };
    }
    const mesma = alt && c.alternativa && alt.checkin === c.alternativa.checkin && alt.checkout === c.alternativa.checkout;
    // A data sugerida também respeita o preço do anúncio: se o Airbnb não a cotou, pergunta
    let noAirbnb = mesma ? c.alternativa.total : null;
    if (alt && !mesma && tabela.limitar_ao_airbnb) {
      const q = (await consultarAirbnb(alt.checkin, alt.checkout, adultos, null, [c.id]))?.casas?.[0];
      if (q?.status === 'livre') noAirbnb = q.total;
    }
    const v = alt && valor(c.id, alt.checkin, alt.checkout, noAirbnb);
    return { ...base, alternativa: v ? { ...alt, ...v } : null, livres };
  }));
  const r = { ...cot, pets: pets || 0, direto: true, casas: casasR };
  return { ...r, mensagem: textoCotacao(r, casas?.length === 1 ? casas[0] : 'qualquer', null) };
}

// ---------- a resposta com valores: texto fixo, números calculados ----------
// A IA não escreve preço nem data: só entende o pedido e responde dúvidas. Assim a resposta sai sempre certa e igual.
const nDe = (n: number, s: string, pl = s + 's') => `${n} ${n === 1 ? s : pl}`;
const lista = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l.at(-1)}` : l[0] || '');
const pessoasPets = (r: any) => `${nDe(r.adultos, 'pessoa')}${r.pets ? ` e ${nDe(r.pets, 'pet')}` : ''}`;
const incluso = (v: any) => {
  const l = [v.extra ? `${reais(v.extra)} ${v.extras === 1 ? 'da pessoa' : `das ${v.extras} pessoas`} a mais` : '', v.pet ? `${reais(v.pet)} da taxa de pet` : ''].filter(Boolean);
  return l.length ? `, já com ${lista(l)}` : '';
};
const trecho = (a: string, b: string) => `de ${ddmm(a)} a ${ddmm(b)} (${nDe(difDias(a, b), 'noite')})`;

// fecho: a frase do próximo passo quando a casa está livre (como pagar); null = não perguntar se quer reservar
export function textoCotacao(r: any, casa: string, fecho: string | null): string | null {
  const casas = (r.casas as any[]).filter(c => !['erro', 'sem_preco'].includes(c.status));
  if (!casas.length) return null;
  const livres = casas.filter(c => c.status === 'livre');
  const datas = trecho(r.checkin, r.checkout), quem = pessoasPets(r);
  const total = (v: any) => `${reais(v.total)} no total para ${quem}${incluso(v)}`;
  const passo = (t: string) => (fecho != null ? `\n${t}${fecho ? ' ' + fecho : ''}` : '');
  const pedida = casa !== 'qualquer' ? casas.find(c => c.id === casa) : null;
  if (pedida?.status === 'livre') return `A ${pedida.nome} está livre ${datas}. Fica ${total(pedida)}.${passo('Quer reservar?')}`;
  if (!pedida && livres.length === 1) return `Temos a ${livres[0].nome} livre ${datas}. Fica ${total(livres[0])}.${passo('Quer reservar?')}`;
  if (!pedida && livres.length) return `Temos estas casas livres ${datas}, para ${quem}:\n${livres.map(c => `• ${c.nome}: ${reais(c.total)} no total${incluso(c)}`).join('\n')}${passo('Qual vocês preferem?')}`;
  // A pedida não dá (ou nenhuma está livre): o motivo e a melhor saída
  const a = pedida?.alternativa;
  if (pedida) {
    const nome = `A ${pedida.nome}`;
    const outras = livres.length ? `Nessas mesmas datas, ${livres.length > 1 ? 'estão livres' : 'está livre'}:\n${livres.map(c => `• ${c.nome}: ${reais(c.total)} no total${incluso(c)}`).join('\n')}` : '';
    if (pedida.status === 'min_noites' && a) return `${nome} tem mínimo de ${pedida.min_noites} noites nessa data. ${trecho(a.checkin, a.checkout).replace(/^de/, 'De')}, fica ${total(a)}.${outras ? `\n${outras}` : ''}\nServe para vocês?`;
    const motivo = pedida.status === 'min_noites' ? `${nome} tem mínimo de ${pedida.min_noites} noites nessa data, e não há essas noites livres em seguida.`
      : pedida.status === 'capacidade' ? `${nome} recebe até ${pedida.max || 'menos'} pessoas.` : `${nome} está ocupada de ${ddmm(r.checkin)} a ${ddmm(r.checkout)}.`;
    const perto = a ? `${outras ? `Ou a ${pedida.nome}` : 'Ela'} fica livre ${trecho(a.checkin, a.checkout)}, por ${total(a)}.` : '';
    if (outras || perto) return [motivo, outras, perto, outras && perto ? 'Alguma dessas opções serve para vocês?' : 'Serve para vocês?'].filter(Boolean).join('\n');
    const alts = casas.filter(c => c !== pedida && c.alternativa);
    if (alts.length) return `${motivo} O mais perto que temos livre, para ${quem}:\n${alts.map(linhaAlt).join('\n')}\nAlguma dessas opções serve para vocês?`;
    return `${motivo} Vocês têm outras datas em vista? Eu vejo na hora.`;
  }
  const alts = casas.filter(c => c.alternativa);
  if (alts.length) return `Não temos casa livre ${datas}. O mais perto que temos, para ${quem}:\n${alts.map(linhaAlt).join('\n')}\nAlguma dessas opções serve para vocês?`;
  if (casas.every(c => c.status === 'capacidade')) return `Nossas casas recebem até ${Math.max(...casas.map(c => c.max || 0)) || 8} pessoas cada. Se quiserem dividir o grupo em duas casas, me diga quantas pessoas em cada uma.`;
  return `Não temos casa livre ${datas}. Vocês têm outras datas em vista? Eu vejo na hora.`;
}
const linhaAlt = (c: any) => `• ${c.nome}: ${trecho(c.alternativa.checkin, c.alternativa.checkout)}, ${reais(c.alternativa.total)} no total${incluso(c.alternativa)}`;

// "Quero a Casa Azul em janeiro": períodos livres do mês e a faixa de diárias de cada casa (null se não der para afirmar)
export async function agendaDoMes(sb: any, mes: string, casas: { id: string; nome: string }[], hospedes?: number | null) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return null;
  const tabela = await lerTabela(sb);
  if (!tabela || tabela === 'falha') return null;
  const agenda = await lerReservas(sb);
  if (!agenda.ok) return null;
  const de = `${mes}-01`, ate = somaDias(`${mes}-28`, 4).slice(0, 8) + '01';
  if (ate <= hojePipa()) return null;
  return { mes, casas: casas.map(c => {
    const t = tabela.casas[c.id];
    const cabe = !hospedes || !t?.max || hospedes <= t.max;
    // A saída pode cair no dia 1º do mês seguinte
    const livres = cabe ? periodosLivres(agenda.reservas, c.id, de, ate) : [];
    return { id: c.id, nome: c.nome, cabe, max: t?.max ?? null, inclui: t?.inclui ?? null, livres, ...faixaDiarias(t, livres) };
  }) };
}

const faixaDiarias = (t: CasaPreco | undefined, livres: Periodo[]) => {
  const ds = livres.flatMap(p => Array.from({ length: p.noites }, (_, i) => +(t?.diarias?.[somaDias(p.de, i)] ?? 0)));
  const ok = ds.length > 0 && ds.every(v => v > 0);
  return { min: ok ? Math.min(...ds) : null, maxDiaria: ok ? Math.max(...ds) : null };
};

// Sem mês nem datas: os períodos livres que começam nas próximas 5 semanas (até 3 por casa) ou, se não houver, o primeiro
// em 90 dias. `aberto` = livre até o fim da busca (não dá para dizer quando termina)
export async function proximasLivres(sb: any, casas: { id: string; nome: string }[], hospedes?: number | null) {
  const tabela = await lerTabela(sb);
  if (!tabela || tabela === 'falha') return null;
  const agenda = await lerReservas(sb);
  if (!agenda.ok) return null;
  const de = somaDias(hojePipa(), 1), ate = somaDias(de, 90), perto = somaDias(de, 35);
  return { casas: casas.map(c => {
    const t = tabela.casas[c.id];
    const cabe = !hospedes || !t?.max || hospedes <= t.max;
    const todos = cabe ? periodosLivres(agenda.reservas, c.id, de, ate) : [];
    const cedo = todos.filter(p => p.de <= perto).slice(0, 3);
    const livres = (cedo.length ? cedo : todos.slice(0, 1)).map(p => ({ ...p, aberto: p.ate === ate }));
    return { id: c.id, nome: c.nome, cabe, max: t?.max ?? null, inclui: t?.inclui ?? null, livres, ...faixaDiarias(t, livres) };
  }) };
}
