// Apresentação da casa em PDF: o robô manda sozinho a quem está pedindo informações, uma vez por casa.
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { carregarFuncao, pedido, lerJson, comCron, definirEnv } from '../helpers/funcao.js';
import { novoBanco, banco } from '../helpers/fake-supabase.js';
import { simular, limparRede, chamadasPara } from '../helpers/rede.js';
import { relogio } from '../helpers/ambiente.js';

const ENV = { WA_CANAL: 'meta', WA_AGRUPAR_S: '0', WA_VERIFY_TOKEN: 'v', WA_APP_SECRET: 's', WA_TOKEN: 't', WA_PHONE_ID: '99', ANTHROPIC_API_KEY: 'sk-teste' };
const WA = '5584900000001', QUOTE = 'https://projeto.supabase.co/functions/v1/airbnb-quote', GRAPH = /graph\.facebook\.com\/v[\d.]+\/99\/messages/;
const NOMES = { QS39: 'Casa Frida', QS40: 'Casa Azul', QS50: 'Casa Terracota' };
const PDFS = Object.fromEntries(Object.entries(NOMES).map(([id, n]) => [id, { link: `https://x.co/${id}.pdf`, arquivo: `${n} - Apresentação.pdf` }]));
const IA = (x = {}) => ({ assunto: 'duvida', casa: 'QS40', checkin: null, checkout: null, noites: null, hospedes: null, pets: null, datas_exatas: true, mes: null, perguntas: [], resumo: 'x', resposta: 'Tem piscina privativa sim!', pergunta_claudio: null, ...x });
const PRECO = (x = {}) => IA({ assunto: 'disponibilidade_preco', resposta: null, checkin: '2026-11-17', checkout: '2026-11-20', hospedes: 4, ...x });
const ia = x => { globalThis.__anthropic = { chamadas: [], responder: () => x }; };
const montar = ({ pdfs = PDFS, bookings = [], max = 9, status = {} } = {}) => {
  novoBanco(comCron({
    properties: Object.entries(NOMES).map(([id, nome]) => ({ id, nome })), bookings,
    wa_settings: [{ id: 1, bot_ativo: true, horas_silencio: 12, max_respostas_dia: max }],
    app_config: [{ key: 'wa_base', value: JSON.stringify({ geral: { checkin: '14h', sinal_pct: '100' }, casas: { QS40: { comodidades: 'Piscina privativa' } } }) }, ...(pdfs ? [{ key: 'apresentacoes', value: JSON.stringify(pdfs) }] : [])],
  }));
  simular(QUOTE, req => {
    const p = JSON.parse(req.corpo);
    return { ...p, noites: 3, mensagem: 'Olá! Valores', casas: Object.keys(NOMES).filter(id => !p.casas || p.casas.includes(id)).map(id => ({ id, nome: NOMES[id], status: status[id] || 'livre', total: 3000, diaria: 1000 })) };
  });
};
let min = 0;
const diz = async (texto = 'tem piscina?', nome = 'Ana Lima') => { relogio.definir(new Date(Date.parse('2026-10-19T15:00:00Z') + ++min * 6e4).toISOString()); return (await lerJson(await fn(pedido('/wa-webhook', { corpo: { teste: { wa_id: WA, nome, texto } }, auth: 'cron' })))).corpo; };
const docs = () => banco().t('wa_messages').filter(m => m.tipo === 'document').map(m => m.texto.match(/Apresentação da (Casa \S+):/)[1]);
let fn, seq = 0;
before(async () => { fn = await carregarFuncao('wa-webhook', ENV); });
beforeEach(() => { relogio.definir('2026-10-19T15:00:00Z'); limparRede(); for (const [k, v] of Object.entries(ENV)) definirEnv(k, v); });

describe('quando manda', () => {
  test('dúvida sobre uma casa: responde e manda a apresentação dela, uma vez só', async () => {
    montar(); ia(IA());
    const r = await diz(); assert.equal(r.respondeu, true); assert.deepEqual(r.apresentacoes, ['QS40']);
    ia(IA({ resposta: 'Tem churrasqueira também!' })); assert.equal((await diz('e churrasqueira?')).apresentacoes, undefined);
    assert.deepEqual(docs(), ['Casa Azul']);
  });
  test('perguntou de outra casa depois: manda a da outra', async () => {
    montar(); ia(IA()); await diz(); ia(IA({ casa: 'QS50', resposta: 'A Terracota é térrea.' })); await diz('e a terracota?');
    assert.deepEqual(docs(), ['Casa Azul', 'Casa Terracota']);
  });
  test('valores sem casa escolhida: só as que estão livres nas datas', async () => {
    montar({ status: { QS39: 'ocupada' } }); ia(PRECO({ casa: 'qualquer' })); await diz('quanto fica de 17 a 20/11 para 4?');
    assert.deepEqual(docs().sort(), ['Casa Azul', 'Casa Terracota']);
  });
  test('casa pedida ocupada nas datas: não manda a apresentação dela', async () => {
    montar({ status: { QS40: 'ocupada' } }); ia(PRECO()); await diz('azul de 17 a 20/11, 4 pessoas'); assert.deepEqual(docs(), []);
  });
  test('cumprimento, agradecimento ou sem casa definida: não manda', async () => {
    montar();
    for (const x of [IA({ assunto: 'saudacao', resposta: null }), IA({ casa: 'qualquer' }), IA({ assunto: 'agradecimento', resposta: 'Imagina!' }), IA({ assunto: 'outro', resposta: null })]) { ia(x); await diz('oi'); }
    assert.deepEqual(docs(), []);
  });
  test('quem já tem reserva (pelo contato ou nome completo) não recebe; só o primeiro nome igual recebe', async () => {
    const bk = { id: 'b', property_id: 'QS40', status: 'confirmada', checkin: '2026-10-18', checkout: '2026-10-22' };
    montar({ bookings: [{ ...bk, hospede: 'ANA LIMA' }] }); ia(IA()); await diz(); assert.deepEqual(docs(), []);
    montar({ bookings: [{ ...bk, hospede: 'Ana Souza' }] }); ia(IA()); await diz('?', 'Ana'); assert.deepEqual(docs(), ['Casa Azul']);
    montar(); ia(IA({ assunto: 'saudacao', resposta: null })); await diz('oi');
    banco().t('bookings').push({ ...bk, hospede: 'Outro', contato_id: banco().t('wa_contacts')[0].contato_id });
    ia(IA()); await diz(); assert.deepEqual(docs(), []);
  });
  test('sem os links cadastrados (ou casa fora da lista): só a resposta', async () => {
    montar({ pdfs: null }); ia(IA()); assert.equal((await diz()).respondeu, true); assert.deepEqual(docs(), []);
    montar({ pdfs: { QS50: PDFS.QS50 } }); ia(IA()); assert.equal((await diz()).respondeu, true); assert.deepEqual(docs(), []);
  });
});

describe('sem atrapalhar a conversa', () => {
  test('o PDF não gasta o limite diário nem vira a "última fala" do robô', async () => {
    montar({ max: 2 }); ia(IA()); await diz(); ia(IA({ resposta: 'Segunda.' })); assert.equal((await diz('2?')).respondeu, true);
    ia(IA({ resposta: 'Terceira.' })); assert.match((await diz('3?')).motivo, /limite de 2/);
    montar(); ia(IA()); await diz(); await diz('oi?'); assert.match((await diz('tem piscina??')).motivo, /mesma mensagem/);
    assert.ok(!globalThis.__anthropic.chamadas.some(c => JSON.stringify(c).includes('Apresentação da')), 'a IA não vê o PDF como fala');
  });
  const chega = texto => {
    const corpo = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '99' }, contacts: [{ wa_id: WA, profile: { name: 'Ana Lima' } }], messages: [{ id: `in-${++seq}`, from: WA, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: texto } }] } }] }] });
    return fn(pedido('/wa-webhook', { corpo, auth: null, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 's').update(corpo).digest('hex') } }));
  };
  const espera = async () => { for (let i = 0; i < 50; i++) await new Promise(r => setImmediate(r)); };
  test('Meta: texto primeiro, depois o documento por link, com nome e legenda', async () => {
    montar(); ia(IA()); simular(GRAPH, () => ({ messages: [{ id: `out-${++seq}` }] }));
    await chega('tem piscina?'); await espera();
    const env = chamadasPara(GRAPH).map(c => c.json());
    assert.deepEqual(env.map(x => x.type), ['text', 'document']);
    assert.equal(env[1].document.link, PDFS.QS40.link); assert.equal(env[1].document.filename, 'Casa Azul - Apresentação.pdf'); assert.match(env[1].document.caption, /Casa Azul/); assert.equal(env[1].to, WA);
  });
  test('documento recusado: a resposta vale, o motivo fica na mensagem e tenta de novo na próxima', async () => {
    montar(); ia(IA());
    simular(GRAPH, req => JSON.parse(req.corpo).type === 'document' ? new Response(JSON.stringify({ error: { code: 131053, message: 'media' } }), { status: 400 }) : { messages: [{ id: `out-${++seq}` }] });
    await chega('tem piscina?'); await espera();
    const ms = banco().t('wa_messages');
    assert.equal(ms.filter(m => m.autor === 'robo').length, 1); assert.deepEqual(docs(), []);
    assert.equal(ms[0].extracao.robo, 'respondeu'); assert.match(ms[0].extracao.apresentacao, /não saiu/);
  });
});
