// Regras e montagem do contrato de temporada. Usado pela função (servidor) e pela tela Aluguéis (prévia do total):
// um arquivo só, para os dois lados darem sempre o mesmo valor.
// O texto do contrato, as casas e os dados do locador NÃO ficam aqui (repositório público): vêm do app_config 'contrato_modelo'.
export const PET = 150, CAUCAO_MAX = 700, CAUCAO_PCT = 0.3, MIN_NOITES = 2, DIAS_LINK = 7;
export const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const MESES = 'janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
const U = 'zero um dois três quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove'.split(' ');
const D = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const C = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

export function extenso(n) {
  if (n < 20) return U[n];
  if (n < 100) return D[Math.floor(n / 10)] + (n % 10 ? ' e ' + U[n % 10] : '');
  if (n === 100) return 'cem';
  if (n < 1000) return C[Math.floor(n / 100)] + (n % 100 ? ' e ' + extenso(n % 100) : '');
  const mil = Math.floor(n / 1000), r = n % 1000;
  return (mil === 1 ? 'mil' : extenso(mil) + ' mil') + (!r ? '' : (r < 100 || r % 100 === 0 ? ' e ' : ' ') + extenso(r));
}
const feminino = n => extenso(n).replace(/(^| )um$/, '$1uma').replace(/(^| )dois$/, '$1duas');
const cent = v => Math.round((+v + Number.EPSILON) * 100);
export function reais(v, porExtenso = true) {
  const t = cent(v), i = Math.floor(t / 100), c = t % 100;
  const s = `R$ ${String(i).replace(/\B(?=(\d{3})+$)/g, '.')},${String(c).padStart(2, '0')}`;
  if (!porExtenso) return s;
  const p = [i ? extenso(i) + (i === 1 ? ' real' : ' reais') : '', c ? extenso(c) + (c === 1 ? ' centavo' : ' centavos') : ''].filter(Boolean);
  return `${s} (${p.join(' e ')})`;
}
export const dataLonga = iso => { const [a, m, d] = iso.split('-').map(Number); return `${d}${d === 1 ? 'º' : ''} de ${MESES[m - 1]} de ${a}`; };
export const somaDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const noitesDe = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);

export function cpfOk(cpf) {
  const n = String(cpf || '').replace(/\D/g, '').split('').map(Number);
  if (n.length !== 11 || new Set(n).size === 1) return false;
  return [9, 10].every(k => (n.slice(0, k).reduce((s, x, i) => s + x * (k + 1 - i), 0) * 10 % 11) % 10 === n[k]);
}

// r: {checkin, checkout, hospedes, valor_diarias, pet}. valor_diarias = total das diárias, sem pessoa extra nem pet.
export function calcular(casa, r) {
  const erros = [];
  const iso = x => /^\d{4}-\d{2}-\d{2}$/.test(x || '');
  const noites = iso(r.checkin) && iso(r.checkout) ? noitesDe(r.checkin, r.checkout) : 0, h = Number(r.hospedes), base = Number(r.valor_diarias);
  if (!iso(r.checkin) || !iso(r.checkout)) erros.push('Preencha a entrada e a saída');
  else if (noites < MIN_NOITES) erros.push(noites < 1 ? 'A saída precisa ser depois da entrada' : `A estadia mínima é de ${MIN_NOITES} noites`);
  if (!Number.isInteger(h) || h < 1 || h > casa.capacidade) erros.push(`A ${casa.CASA} recebe de 1 a ${casa.capacidade} pessoas`);
  if (!(base > 0)) erros.push('Preencha o valor das diárias');
  if (erros.length) return { erros };
  const pessoas = Math.max(0, h - casa.incluidos), extra = pessoas * casa.extra * noites, pet = r.pet ? PET : 0;
  const total = cent(base + extra + pet) / 100;
  return { erros, noites, h, base, pessoas, extra, pet, total, caucao: Math.min(CAUCAO_MAX, cent(total * CAUCAO_PCT) / 100) };
}

// Prazos de cancelamento em datas: até 30 dias antes = 100%; de 29 a 7 dias = 50%; depois disso, nada
export const cancelamento = checkin => ({ integral: somaDias(checkin, -30), meioDe: somaDias(checkin, -29), meioAte: somaDias(checkin, -7), nada: somaDias(checkin, -6) });

const limpar = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const ESTADOS_CIVIS = ['Solteiro(a)', 'Casado(a)', 'União estável', 'Divorciado(a)', 'Viúvo(a)'];
// Confere os dados do hóspede: {erros: {campo: mensagem}, hospede: dados limpos}
export function validarHospede(x, hoje) {
  const h = { estrangeiro: !!x?.estrangeiro }, erros = {};
  for (const [k, max] of [['nome', 120], ['estado_civil', 30], ['nacionalidade', 40], ['cpf', 20], ['passaporte', 30], ['rg', 40], ['nascimento', 10], ['endereco', 200], ['email', 120], ['profissao', 60], ['telefone', 30]]) h[k] = limpar(x?.[k], max);
  if (!/\p{L}{2,}.*\s\p{L}{2,}/u.test(h.nome)) erros.nome = 'Escreva seu nome completo';
  if (!ESTADOS_CIVIS.includes(h.estado_civil)) erros.estado_civil = 'Escolha uma opção';
  if (h.nacionalidade.length < 3) erros.nacionalidade = 'Preencha a nacionalidade';
  if (h.estrangeiro) { h.cpf = ''; h.rg = ''; if (!/^[A-Za-z0-9 .-]{5,}$/.test(h.passaporte)) erros.passaporte = 'Confira o número do passaporte'; }
  else { h.passaporte = ''; if (cpfOk(h.cpf)) h.cpf = h.cpf.replace(/\D/g, '').replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4'); else erros.cpf = 'Esse CPF não confere. Veja se falta algum número'; }
  const real = /^\d{4}-\d{2}-\d{2}$/.test(h.nascimento) && !Number.isNaN(Date.parse(h.nascimento)) && new Date(h.nascimento + 'T12:00:00Z').toISOString().slice(0, 10) === h.nascimento;
  if (!real || h.nascimento < `${+hoje.slice(0, 4) - 110}${hoje.slice(4)}`) erros.nascimento = 'Confira a data de nascimento';
  else if (h.nascimento > `${+hoje.slice(0, 4) - 18}${hoje.slice(4)}`) erros.nascimento = 'Quem assina precisa ter 18 anos ou mais';
  if (h.endereco.length < 10) erros.endereco = 'Escreva rua, número, cidade e estado';
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(h.email)) erros.email = 'Confira o e-mail';
  if (h.profissao.length < 2) erros.profissao = 'Preencha a profissão';
  const tel = h.telefone.replace(/\D/g, '').length;
  if (tel < 10 || tel > 15) erros.telefone = 'Escreva o telefone com DDD';
  return { erros, hospede: h };
}

function campos(casa, r, c, h, hoje) {
  const k = cancelamento(r.checkin), n = c.noites;
  const ordinais = Array.from({ length: casa.capacidade - casa.incluidos }, (_, i) => `a ${casa.incluidos + 1 + i}ª`);
  const partes = [`${reais(c.base)} referentes a ${n} (${feminino(n)}) diárias`];
  if (c.extra) partes.push(`${reais(c.extra)} referentes a ${c.pessoas} (${feminino(c.pessoas)}) ${c.pessoas === 1 ? 'pessoa' : 'pessoas'} além da ${casa.incluidos}ª, por ${n} diárias`);
  if (c.pet) partes.push(`${reais(c.pet)} de taxa de animal de estimação`);
  return {
    ...Object.fromEntries(['CASA', 'NUMERO', 'QUARTOS', 'BANHEIROS', 'CASAL', 'SOLTEIRO', 'SOFAS', 'DEMAIS'].map(x => [x, casa[x]])),
    CAPACIDADE: `${casa.capacidade} (${extenso(casa.capacidade)})`,
    REGRA_EXTRA: casa.extra ? ` O valor da diária contempla até ${casa.incluidos} (${extenso(casa.incluidos)}) pessoas; ${ordinais.join(' e ')} pessoa pagam ${reais(casa.extra)} cada uma, por dia.` : '',
    NOME: h.nome, NOME_MAIUSCULO: h.nome.toUpperCase(), ESTADO_CIVIL: h.estado_civil, NACIONALIDADE: h.nacionalidade,
    CPF: h.estrangeiro ? 'não possui (estrangeiro)' : h.cpf, RG: h.estrangeiro ? `Passaporte ${h.passaporte}` : h.rg || 'mesmo número do CPF',
    NASCIMENTO: h.nascimento.split('-').reverse().join('/'), ENDERECO: h.endereco, EMAIL: h.email, PROFISSAO: h.profissao, TELEFONE: h.telefone,
    ENTRADA: dataLonga(r.checkin), SAIDA: dataLonga(r.checkout), NOITES: `${n} (${feminino(n)})`, HOSPEDES: `${c.h} (${feminino(c.h)})`,
    TOTAL: reais(c.total), COMPOSICAO: partes.join('; '), CAUCAO: reais(c.caucao), FORMA: r.forma_pagamento || 'PIX',
    PETS: r.pet ? `Animais nesta reserva: ${r.pet}.` : 'Nenhum animal foi informado nesta reserva.',
    CANC1: `cancelamento até ${dataLonga(k.integral)}, 30 (trinta) dias antes da entrada`, CANC2: `cancelamento de ${dataLonga(k.meioDe)} a ${dataLonga(k.meioAte)}`,
    CANC3: `cancelamento a partir de ${dataLonga(k.nada)}, ou não comparecimento`, DATA: dataLonga(hoje),
  };
}

// Contrato pronto: lista de blocos {t: 'titulo'|'h'|'p'|'li', r: [[texto, negrito]]}. O bloco 'anexo' do modelo vira a
// lista de móveis da casa. A troca dos campos é feita uma vez só: nada que o hóspede escreva vira campo ou formatação.
export function montarContrato(modelo, casa, r, hospede, hoje) {
  const c = calcular(casa, r);
  if (c.erros.length) throw new Error(c.erros.join('; '));
  const v = campos(casa, r, c, hospede, hoje);
  return modelo.blocos.flatMap(b => {
    if (b.t === 'anexo') return Object.entries(casa.anexo).flatMap(([comodo, itens]) => [{ t: 'h', r: [[comodo, true]] }, ...itens.map((x, i) => ({ t: 'li', r: [[x + (i < itens.length - 1 ? ';' : '.'), false]] }))]);
    return { t: b.t, r: b.r.map(([txt, neg]) => [txt.replace(/\{\{(\w+)\}\}/g, (_, k) => { if (v[k] == null) throw new Error(`campo ${k} sem valor`); return v[k]; }), neg]) };
  });
}
