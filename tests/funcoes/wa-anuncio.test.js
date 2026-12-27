// Quem chega pelo anúncio: a frase pronta cita só a casa anunciada; o robô apresenta as três, com as datas livres.
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { carregarFuncao, pedido, lerJson, comCron, definirEnv } from '../helpers/funcao.js';
import { novoBanco, banco } from '../helpers/fake-supabase.js';
import { simular, limparRede, chamadasPara } from '../helpers/rede.js';
import { relogio } from '../helpers/ambiente.js';

const ENV = { WA_AGRUPAR_S: '0', WA_VERIFY_TOKEN: 'v', WA_APP_SECRET: 's', WA_TOKEN: 't', ANTHROPIC_API_KEY: 'sk-teste', WA_CANAL: 'meta', WA_PHONE_ID: '99' };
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

const ANTIGA = 'Olá! Quero a Casa Azul em janeiro. Datas: ___ Somos ___ pessoas.', NOVA = 'Olá! Vi o anúncio e quero conhecer as casas de vocês em Pipa.';
const OCUPADAS = [
  { property_id: 'QS40', checkin: '2026-10-19', checkout: '2026-10-25' }, { property_id: 'QS40', checkin: '2026-10-30', checkout: '2027-03-01' },
  { property_id: 'QS50', checkin: '2026-10-19', checkout: '2026-10-28' },
  { property_id: 'QS39', checkin: '2026-10-19', checkout: '2026-12-10' }, { property_id: 'QS39', checkin: '2026-12-15', checkout: '2027-03-01' },
];
const visto = () => JSON.stringify(globalThis.__anthropic.chamadas.at(-1).messages ?? globalThis.__anthropic.chamadas.at(-1));

describe('primeiro contato pelo anúncio', () => {
  test('frase nova, sem mês: as três casas, próximas datas livres, diárias, site e a pergunta; sem PDF', async () => {
    montar({ bookings: OCUPADAS }); ia(IA({ assunto: 'saudacao' }));
    const r = await diz(NOVA);
    assert.equal(r.texto, ['Boa tarde, Ana! Que bom ter você aqui 🌴', 'Temos 3 casas no Condomínio Pipa Natureza, em Pipa, todas com 3 suítes e piscina. Estas são as próximas datas livres:', '',
      '*Casa Azul* (até 6 pessoas)', 'Churrasqueira e varanda ao lado da piscina', 'Livre: 25 a 30/10', 'Diária de R$ 700', '',
      '*Casa Terracota* (até 7 pessoas)', 'Varanda gourmet e deck de madeira', 'Livre: a partir de 28/10', 'Diária de R$ 900', '',
      '*Casa Frida* (até 8 pessoas)', 'Duas piscinas e suíte com cama king', 'Livre: 10 a 15/12', 'Diária de R$ 1.000 (até 6 pessoas)', '',
      'Fotos das casas: https://clau219.github.io/casas-pipa/', '', 'Para quando vocês querem e quantas pessoas vão? Já te digo o valor total.'].join('\n'));
    assert.equal(r.apresentacoes, undefined);
    assert.match(banco().t('deals')[0].proxima_acao, /apresentou as 3 casas/);
  });
  test('qualquer classificação da IA serve para a frase pronta', async () => {
    for (const assunto of ['saudacao', 'duvida', 'outro', 'disponibilidade_preco']) {
      montar({ bookings: OCUPADAS }); ia(IA({ assunto, resposta: 'Texto solto' }));
      const r = await diz(NOVA); assert.match(r.texto, /Temos 3 casas/, assunto); assert.doesNotMatch(r.texto, /Texto solto/);
    }
  });
  test('frase antiga: a IA não vê "Casa Azul", o mês vale e a mensagem original fica guardada', async () => {
    montar({ bookings: OCUPADAS }); ia(IA({ mes: '2026-12' }));
    const r = await diz(ANTIGA.replace('janeiro', 'dezembro'));
    assert.match(r.texto, /Em dezembro:/); assert.match(r.texto, /\*Casa Azul\*.*\n.*\nJá ocupada em dezembro/); assert.match(r.texto, /\*Casa Frida\*[^*]*Livre: 10 a 15\/12/); assert.match(r.texto, /Quais dias vocês querem/);
    assert.doesNotMatch(visto(), /Quero a Casa Azul/); assert.match(visto(), /quero conhecer as casas de vocês em dezembro/);
    assert.match(banco().t('wa_messages')[0].texto, /Quero a Casa Azul em dezembro/);
    assert.equal(banco().t('wa_contacts')[0].pedido.casa, 'qualquer');
  });
  test('datas e pessoas preenchidas: valores de todas as casas livres, não só da anunciada', async () => {
    montar({ bookings: OCUPADAS }); airbnb(); ia(IA({ checkin: '2026-10-26', checkout: '2026-10-29', hospedes: 5 }));
    const r = await diz('Olá! Quero a Casa Azul em outubro. Datas: 26 a 29/10 Somos 5 pessoas.');
    assert.match(r.texto, /Casa Azul está livre|Casa Azul livre|Casa Azul: R\$ 2\.100/); assert.doesNotMatch(r.texto, /Temos 3 casas/);
  });
  test('pergunta junto: responde antes; pergunta para o Claudio: apresenta e avisa que vai confirmar', async () => {
    montar({ bookings: OCUPADAS }); ia(IA({ perguntas: ['aceita pet?'], resposta: 'Aceitamos pets sim, taxa única de R$ 150 por estadia!' }));
    const r = await diz(NOVA + ' Aceita pet?'); assert.match(r.texto, /Aceitamos pets sim[\s\S]*Temos 3 casas/);
    montar({ bookings: OCUPADAS }); ia(IA({ pergunta_claudio: 'Pede desconto' }));
    const c = await diz(NOVA + ' Tem desconto?'); assert.match(c.texto, /Temos 3 casas[\s\S]*Sobre o desconto/);
  });
  test('grupo que não cabe em uma casa, e grupo que só cabe em algumas', async () => {
    montar({ bookings: OCUPADAS }); ia(IA({ hospedes: 8 })); const r = await diz(NOVA);
    assert.match(r.texto, /\*Casa Azul\* \(até 6 pessoas\)\n.*\nNão comporta 8 pessoas/); assert.match(r.texto, /Para quando vocês querem\? Já te digo/);
    montar({ bookings: OCUPADAS }); ia(IA({ hospedes: 25 })); assert.match((await diz(NOVA)).texto, /Para 25 pessoas, dá para dividir o grupo/);
  });
  test('calendário parado ou sem tabela: apresenta as casas sem datas nem preço', async () => {
    for (const op of [{ sync: '2026-10-19T02:00:00Z' }, { tabela: null }]) {
      montar({ ...op, bookings: OCUPADAS }); ia(IA({ assunto: 'saudacao' })); const r = await diz(NOVA);
      assert.match(r.texto, /Temos 3 casas[\s\S]*Casa Frida/); assert.doesNotMatch(r.texto, /Livre|R\$|próximas datas/);
    }
  });
});

describe('quando não apresenta', () => {
  test('uma vez só: a conversa segue normal depois', async () => {
    montar({ bookings: OCUPADAS }); ia(IA({ assunto: 'saudacao' })); await diz(NOVA); relogio.definir('2026-10-19T15:02:00Z');
    ia(IA({ casa: 'QS50', hospedes: 4 })); const r = await diz('gostei da terracota, somos 4'); assert.doesNotMatch(r.texto, /Temos 3 casas/); assert.match(r.texto, /entrada/);
  });
  test('cliente que escreveu a casa por conta própria, ou veio do site, continua com ela', async () => {
    montar({ bookings: OCUPADAS }); ia(IA({ casa: 'QS50', mes: '2026-11' })); const r = await diz('Oi, quero a Casa Terracota em novembro');
    assert.doesNotMatch(r.texto, /Temos 3 casas/); assert.match(r.texto, /A Casa Terracota está livre em novembro/); assert.match(visto(), /Casa Terracota em novembro/);
    montar({ bookings: OCUPADAS }); ia(IA({ assunto: 'saudacao' })); assert.doesNotMatch((await diz('oi')).texto, /Temos 3 casas/);
  });
  test('pedido antigo não contamina quem volta pelo anúncio; com pagamento pendente, não reapresenta', async () => {
    const volta = async extra => {
      montar({ bookings: OCUPADAS }); ia(IA({ assunto: 'agradecimento', resposta: 'Imagina!' })); await diz('obrigado');
      Object.assign(banco().t('wa_contacts')[0], { pedido: { casa: 'QS40', checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 4, datas_exatas: true, em: '2026-10-19T15:00:00Z', ...extra } });
      relogio.definir('2026-10-21T15:00:00Z'); banco().t('calendar_sources')[0].ultimo_sync = '2026-10-21T14:50:00Z';
      ia(IA({ assunto: 'saudacao' })); return (await diz(NOVA)).texto || '';
    };
    assert.match(await volta({}), /Temos 3 casas/); relogio.definir('2026-10-19T15:00:00Z');
    assert.doesNotMatch(await volta({ sinal: { casa: 'QS40', valor: 1 } }), /Temos 3 casas/);
  });
});

test('Meta: "oi" que veio do anúncio (referral) recebe as três casas; "oi" sem anúncio, não', async () => {
  const GRAPH = /graph\.facebook\.com\/v[\d.]+\/99\/messages/; let n = 0;
  const chega = async referral => {
    montar({ bookings: OCUPADAS }); ia(IA({ assunto: 'saudacao' })); limparRede(); simular(GRAPH, () => ({ messages: [{ id: `out-${++n}` }] }));
    const corpo = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '99' }, contacts: [{ wa_id: '5584900000009', profile: { name: 'Ana Lima' } }], messages: [{ id: `in-${++n}`, from: '5584900000009', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'oi' }, ...(referral ? { referral } : {}) }] } }] }] });
    await fn(pedido('/wa-webhook', { corpo, auth: null, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 's').update(corpo).digest('hex') } }));
    for (let i = 0; i < 50; i++) await new Promise(r => setImmediate(r));
    return chamadasPara(GRAPH)[0].json().text.body;
  };
  assert.match(await chega({ source_type: 'ad', source_id: '1', ctwa_clid: 'x' }), /Temos 3 casas/);
  assert.doesNotMatch(await chega(null), /Temos 3 casas/);
});
