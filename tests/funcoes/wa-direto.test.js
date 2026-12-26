// Reserva direta: preço da tabela (app_config 'precos_diretos'), dias livres do Hub e respostas em texto fixo do robô.
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { carregarFuncao, pedido, lerJson, comCron, definirEnv } from '../helpers/funcao.js';
import { novoBanco, banco } from '../helpers/fake-supabase.js';
import { simular, limparRede, chamadasPara } from '../helpers/rede.js';
import { relogio } from '../helpers/ambiente.js';

const ENV = { WA_AGRUPAR_S: '0', WA_VERIFY_TOKEN: 'v', WA_APP_SECRET: 's', WA_TOKEN: 't', ANTHROPIC_API_KEY: 'sk-teste' };
const WA = '5584991118864', QUOTE = 'https://projeto.supabase.co/functions/v1/airbnb-quote';
const add = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
const diarias = v => Object.fromEntries(Array.from({ length: 120 }, (_, i) => [add('2026-10-19', i), v]));
const TABELA = { pet: 150, casas: { QS39: { max: 8, inclui: 6, extra: 150, diarias: diarias(1000) }, QS40: { max: 6, diarias: diarias(700) }, QS50: { max: 7, diarias: diarias(900) } } };
const BASE = { geral: { checkin: '14h', pets: 'Aceitamos, taxa única de R$ 150 por estadia', sinal_pct: '100', pix_chave: 'pix@x.com', pix_nome: 'Claudio Braga' } };
const NOMES = { QS39: 'Casa Frida', QS40: 'Casa Azul', QS50: 'Casa Terracota' };
const IA = (x = {}) => ({ assunto: 'disponibilidade_preco', casa: 'qualquer', checkin: null, checkout: null, noites: null, hospedes: null, pets: null, datas_exatas: true, mes: null, perguntas: [], resumo: 'x', resposta: null, pergunta_claudio: null, ...x });
let fn;
const ia = x => { globalThis.__anthropic = { chamadas: [], responder: () => x }; };
// status por casa do que o Airbnb diz; o preço dele (5000) nunca pode aparecer na resposta
const airbnb = (st = {}) => simular(QUOTE, req => {
  const p = JSON.parse(req.corpo);
  return { ...p, noites: Math.round((Date.parse(p.checkout) - Date.parse(p.checkin)) / 864e5), mensagem: 'Olá! Airbnb R$ 5.000',
    casas: Object.keys(NOMES).filter(id => !p.casas || p.casas.includes(id)).map(id => ({ id, nome: NOMES[id], status: 'livre', total: 5000, diaria: 1666, ...st[id] })) };
});
const montar = ({ tabela = TABELA, bookings = [], sync = '2026-10-19T14:50:00Z', dono } = {}) => novoBanco(comCron({
  properties: Object.entries(NOMES).map(([id, nome]) => ({ id, nome })),
  wa_settings: [{ id: 1, bot_ativo: true, horas_silencio: 12, max_respostas_dia: 9, dono_wa: dono }],
  calendar_sources: [{ id: 1, property_id: 'QS40', url: 'https://cbraga.stays.net/apartment/CO01J/ical', ultimo_sync: sync }],
  bookings: bookings.map((b, i) => ({ id: 'b' + i, status: 'confirmada', ...b })),
  app_config: [{ key: 'wa_base', value: JSON.stringify(BASE) }, ...(tabela ? [{ key: 'precos_diretos', value: typeof tabela === 'string' ? tabela : JSON.stringify(tabela) }] : [])],
}));
const diz = async (texto = 'oi', wa_id = WA) => (await lerJson(await fn(pedido('/wa-webhook', { corpo: { teste: { wa_id, nome: 'Ana Lima', texto } }, auth: 'cron' })))).corpo;

before(async () => { fn = await carregarFuncao('wa-webhook', ENV); });
beforeEach(() => { relogio.definir('2026-10-19T15:00:00Z'); limparRede(); for (const [k, v] of Object.entries(ENV)) definirEnv(k, v); });

describe('reserva direta: preço da tabela', () => {
  test('Frida para 8 com pet: diárias + 2 pessoas a mais por noite + pet uma vez; nunca o preço do Airbnb', async () => {
    montar(); airbnb();
    ia(IA({ casa: 'QS39', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 8, pets: 1 }));
    const r = await diz();
    assert.match(r.texto, /Casa Frida está livre de 17\/11 a 20\/11 \(3 noites\)\. Fica R\$ 4\.050 no total para 8 pessoas e 1 pet, já com R\$ 900 das 2 pessoas a mais e R\$ 150 da taxa de pet/);
    assert.doesNotMatch(r.texto, /5\.000|Airbnb/);
    assert.equal(chamadasPara(QUOTE)[0].json().pets, undefined, 'consulta sem pet: as três aceitam na direta');
    assert.equal(globalThis.__anthropic.chamadas.length, 1, 'a IA só entende o pedido; não escreve preço');
  });
  test('até 6 pessoas na Frida não paga a mais', async () => {
    montar(); airbnb(); ia(IA({ casa: 'QS39', checkin: '2026-11-17', checkout: '2026-11-19', hospedes: 6 }));
    assert.match((await diz()).texto, /R\$ 2\.000 no total para 6 pessoas\./);
  });
  for (const [nome, op] of [['noite sem diária', { tabela: { casas: { ...TABELA.casas, QS40: { max: 6, diarias: { '2026-11-17': 700 } } } } }], ['tabela ilegível', { tabela: '{quebrada' }], ['calendário parado', { sync: '2026-10-19T02:00:00Z' }]])
    test(`${nome}: não informa valor, diz que vai confirmar e destaca no card`, async () => {
      montar(op); airbnb(); ia(IA({ casa: 'QS40', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 4 }));
      const r = await diz();
      assert.match(r.texto, /Vou confirmar isso/); assert.doesNotMatch(r.texto, /R\$|ocupada/);
      assert.match(banco().t('deals')[0].proxima_acao, /^❓ Cliente pergunta: Quer valores de 17\/11 a 20\/11/);
    });
  test('limitar_ao_airbnb: a direta não passa do anúncio (só quando ligado)', async () => {
    for (const [limitar_ao_airbnb, total] of [[true, '2.500'], [false, '2.700']]) {
      montar({ tabela: { ...TABELA, limitar_ao_airbnb } }); limparRede(); airbnb({ QS50: { total: 2500 } });
      ia(IA({ casa: 'QS50', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 5 }));
      assert.ok((await diz()).texto.includes(`R$ ${total} no total`));
    }
  });
  test('limitar_ao_airbnb vale também para a data sugerida', async () => {
    montar({ tabela: { ...TABELA, limitar_ao_airbnb: true }, bookings: [{ property_id: 'QS50', checkin: '2026-11-16', checkout: '2026-11-21' }] });
    simular(QUOTE, req => {
      const p = JSON.parse(req.corpo), so = p.casas?.length === 1;
      return { ...p, noites: 3, mensagem: 'x', casas: [{ id: 'QS50', nome: 'Casa Terracota', ...(so ? { status: 'livre', total: 2400 } : { status: 'ocupada' }) }] };
    });
    ia(IA({ casa: 'QS50', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 5 }));
    assert.match((await diz()).texto, /Ela fica livre de .* por R\$ 2\.400 no total/);
  });
  test('quer reservar: o Pix sai com o total da tabela', async () => {
    montar(); airbnb(); ia(IA({ assunto: 'reservar', casa: 'QS40', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 4 }));
    const r = await diz();
    assert.match(r.texto, /o total é R\$ 2\.100/); assert.match(r.texto, /pix@x\.com/);
  });
});

describe('reserva direta: nunca termina em "não"', () => {
  test('ocupada: oferece a mesma duração na data livre mais próxima, com valor', async () => {
    montar({ bookings: [{ property_id: 'QS39', checkin: '2026-11-16', checkout: '2026-11-21' }] }); airbnb({ QS39: { status: 'ocupada' }, QS40: { status: 'ocupada' }, QS50: { status: 'ocupada' } });
    ia(IA({ casa: 'QS39', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 4 }));
    assert.match((await diz()).texto, /está ocupada de 17\/11 a 20\/11\.\nEla fica livre de (21\/11 a 24\/11|13\/11 a 16\/11) \(3 noites\), por R\$ 3\.000 no total/);
  });
  test('reserva só no Hub vale como ocupada, mesmo com o Airbnb livre; outra casa livre aparece', async () => {
    montar({ bookings: [{ property_id: 'QS40', checkin: '2026-11-18', checkout: '2026-11-19' }] }); airbnb();
    ia(IA({ casa: 'QS40', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 4 }));
    const r = await diz();
    assert.match(r.texto, /Casa Azul está ocupada/); assert.match(r.texto, /Casa Terracota: R\$ 2\.700 no total/);
  });
  test('mínimo de noites: já oferece o período maior com valor', async () => {
    montar(); airbnb({ QS40: { status: 'min_noites', min_noites: 3 }, QS39: { status: 'ocupada' }, QS50: { status: 'ocupada' } });
    ia(IA({ casa: 'QS40', checkin: '2026-11-17', checkout: '2026-11-19', hospedes: 4 }));
    assert.match((await diz()).texto, /mínimo de 3 noites nessa data\. De 17\/11 a 20\/11 \(3 noites\), fica R\$ 2\.100 no total/);
  });
});

describe('reserva direta: casa e mês sem datas, perguntas juntas', () => {
  test('"Casa Azul em novembro": períodos livres do mês e diária; os dias ditos depois já valem com o mês', async () => {
    montar({ bookings: [{ property_id: 'QS40', checkin: '2026-11-05', checkout: '2026-11-20' }] }); airbnb();
    ia(IA({ casa: 'QS40', mes: '2026-11', datas_exatas: false }));
    const r = await diz('quero a azul em novembro');
    assert.match(r.texto, /A Casa Azul está livre em novembro de 01\/11 a 05\/11 e de 20\/11 a 01\/12, com diária de R\$ 700\.\nQuais dias vocês preferem\? E quantas pessoas vão\?/);
    ia(IA({ casa: 'QS40', checkin: '2026-11-21', checkout: '2026-11-24', hospedes: 4, datas_exatas: false }));
    assert.match((await diz('de 21 a 24, somos 4')).texto, /está livre de 21\/11 a 24\/11/);
  });
  test('pet + preço: responde às duas; valor que não está na ficha não sai', async () => {
    for (const [resposta, sai] of [['Aceitamos sim, com taxa única de R$ 150.', true], ['Aceitamos, por R$ 90.', false]]) {
      montar(); limparRede(); airbnb();
      ia(IA({ casa: 'QS40', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 4, pets: 1, perguntas: ['aceita cachorro?'], resposta }));
      const r = await diz();
      assert.equal(r.texto.includes(resposta), sai); assert.match(r.texto, /R\$ 2\.250 no total/);
    }
  });
  test('a IA listou a dúvida e esqueceu de responder: pergunta de novo só sobre ela', async () => {
    montar(); airbnb();
    const x = IA({ casa: 'QS40', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 4, perguntas: ['aceita cachorro?'] });
    globalThis.__anthropic = { chamadas: [], responder: p => (/ignore-a/.test(p.system) ? { resposta: 'Aceitamos pets, sim.' } : x) };
    assert.match((await diz()).texto, /Aceitamos pets, sim\.\n\nA Casa Azul está livre/);
  });
  test('desconto com datas completas na 1ª mensagem: passa o valor mesmo classificado como negociação', async () => {
    montar(); airbnb(); ia(IA({ assunto: 'confirmar_reserva', casa: 'QS40', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 4, pergunta_claudio: 'Pede desconto' }));
    assert.match((await diz()).texto, /R\$ 2\.100[\s\S]*Sobre o desconto, vou confirmar/);
  });
  test('desconto: passa o valor, diz que confirma o desconto e não pressiona para reservar', async () => {
    montar(); airbnb(); ia(IA({ casa: 'QS40', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 4, pergunta_claudio: 'Pede desconto' }));
    const r = await diz();
    assert.match(r.texto, /R\$ 2\.100[\s\S]*Sobre o desconto, vou confirmar/); assert.doesNotMatch(r.texto, /Quer reservar/);
  });
  test('duas dúvidas, uma só para o Claudio: responde a que sabe', async () => {
    montar(); ia(IA({ assunto: 'outro', perguntas: ['check-in?'], resposta: 'O check-in é às 14h.', pergunta_claudio: 'Distância da praia' }));
    assert.match((await diz()).texto, /O check-in é às 14h\.\n\nSobre a sua outra pergunta, vou confirmar/);
  });
});

describe('número do dono', () => {
  const DONO = '5584900001234';
  test('a IA dele recebe a ficha das casas, sem o Pix', async () => {
    montar({ dono: DONO }); let sys;
    globalThis.__anthropic = { chamadas: [], responder: p => { sys = p.system; return { acao: 'conversa', ajuda: 'nenhum', resposta: 'Check-in às 14h.' }; } };
    assert.equal((await diz('qual o horário de check-in', DONO)).texto, 'Check-in às 14h.');
    assert.match(sys, /<informacoes_das_casas>[\s\S]*14h/); assert.ok(!sys.includes('pix@x.com'));
  });
});
