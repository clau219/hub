// Edge Function ideias: rodada semanal, fila pública da agência e conferência do que saiu.
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { carregarFuncao, pedido, lerJson, comCron } from '../helpers/funcao.js';
import { novoBanco, banco } from '../helpers/fake-supabase.js';
import { limparRede, simular } from '../helpers/rede.js';

let fn;
const ID = n => `00000000-0000-4000-8000-00000000000${n}`;
const dia = n => new Date(Date.parse('2026-10-19T15:00:00Z') + n * 864e5).toISOString();
const post = (n, x = {}) => ({ id: ID(n), negocio: 'casas', tipo: 'post', titulo: 'Mostrar a Frida', motivo: 'SEGREDO: 3 noites vazias', orientacao: 'Reels da Casa Frida', status: 'aprovada', usada_em: null, barrada: null, nao_antes: null, nao_depois: null, decidido_em: dia(-1), criado_em: dia(-3), ...x });
const DADOS = (x = {}) => comCron({
  app_secrets: [{ key: 'cron_token', value: 'cron-teste' }, { key: 'vapid_public', value: 'pub' }, { key: 'vapid_private', value: 'priv' }],
  push_subscriptions: [{ id: 's1', endpoint: 'https://push/1', p256dh: 'p', auth: 'a' }], notifications_log: [], app_config: [], ideias: [],
  properties: [{ id: 'QS39', nome: 'Casa Frida' }], bookings: [{ id: 'b1', property_id: 'QS39', checkin: '2026-10-25', checkout: '2026-10-28', status: 'confirmada', origem: 'direto', valor: 1500, hospede: 'Joana Hóspede', created_at: dia(-5) }],
  deals: [], wa_messages: [{ id: 'm1', wa_id: '5584911112222', direcao: 'in', tipo: 'text', texto: 'mensagem particular', extracao: { resumo: 'particular' }, cotacao: null, enviado_em: dia(-2) }], ...x,
});
const ideia = (x = {}) => ({ negocio: 'casas', tipo: 'negocio', titulo: 'Oferecer as noites vazias', resumo: 'r', motivo: 'Há 1 pessoa e 77 noites', ganho: 'g', custo_reais: 0, custo_detalhe: '', quem: 'claude', trabalho: 'Nenhum', passos: ['a'], orientacao: 'x', nao_antes: '', nao_depois: '', ...x });
const rodar = (acao = 'gerar', auth = 'cron') => fn(pedido('/ideias', { corpo: { acao }, auth })).then(lerJson);
const fila = marca => fn(new Request('https://x/functions/v1/ideias?marca=' + marca)).then(lerJson);
const ia = () => globalThis.__anthropic;
const envios = () => globalThis.__webpush.envios;
let arquivos;

before(async () => { fn = await carregarFuncao('ideias', { ANTHROPIC_API_KEY: 'sk-teste' }); });
beforeEach(() => {
  limparRede(); arquivos = {};
  simular(/raw\.githubusercontent\.com/, u => { const a = Object.keys(arquivos).find(k => String(u.url || u).endsWith(k)); return a ? new Response(arquivos[a]) : new Response('', { status: 404 }); });
  globalThis.__webpush = { envios: [], falhar: null };
  globalThis.__anthropic = { chamadas: [], responder: () => ({ ideias: [ideia(), ideia({ tipo: 'post', titulo: 'Mostrar a varanda', nao_antes: '2026-10-20', nao_depois: 'logo' })] }) };
});

describe('ideias: acesso', () => {
  test('sem cron nem login: 401 e nenhuma chamada paga', async () => {
    novoBanco(DADOS());
    assert.equal((await rodar('gerar', null)).status, 401);
    assert.equal(ia().chamadas.length, 0);
  });
});

describe('ideias: rodada', () => {
  test('grava, avisa e aponta número sem fonte; datas inválidas viram vazio', async () => {
    novoBanco(DADOS());
    const { corpo } = await rodar();
    assert.equal(corpo.novas, 2);
    const [n, p] = banco().t('ideias');
    assert.deepEqual([n.status, n.orientacao, n.conferir], ['nova', null, ['77']]);
    assert.deepEqual([p.quem, p.orientacao, p.nao_antes, p.nao_depois], ['agencia', 'x', '2026-10-20', null]);
    assert.ok(n.criado_em < p.criado_em, 'a ordem de importância fica guardada');
    assert.equal(envios().length, 1);
    assert.equal(JSON.parse(banco().t('app_config')[0].value).ok, true);
  });
  test('a IA recebe totais, nunca nome, telefone ou mensagem', async () => {
    novoBanco(DADOS()); await rodar();
    const t = JSON.stringify(ia().chamadas[0]);
    assert.match(t, /reserva direta: 1 reserva, 3 noites/);
    for (const x of ['Joana', '5584911112222', 'particular']) assert.ok(!t.includes(x), x);
  });
  test('já decididas vão junto, com o motivo da recusa', async () => {
    novoBanco(DADOS({ ideias: [post(1, { status: 'recusada', motivo_recusa: 'Gasto que não quero' })] })); await rodar();
    assert.match(ia().chamadas[0].messages[0].content, /Mostrar a Frida: RECUSADA \(motivo: Gasto que não quero\)/);
  });
  test('5 esperando: só lembra, sem pagar IA; 4 esperando: no máximo 1 nova', async () => {
    novoBanco(DADOS({ ideias: [1, 2, 3, 4, 5].map(n => post(n, { status: 'nova' })) }));
    assert.equal((await rodar()).corpo.motivo, 'esperando');
    assert.equal(ia().chamadas.length, 0); assert.equal(envios().length, 1);
    novoBanco(DADOS({ ideias: [1, 2, 3, 4].map(n => post(n, { status: 'nova' })) }));
    assert.equal((await rodar()).corpo.novas, 1);
  });
  test('segunda tentativa no mesmo dia não paga de novo', async () => {
    novoBanco(DADOS()); await rodar();
    assert.equal((await rodar()).corpo.motivo, 'cedo');
    assert.equal(ia().chamadas.length, 1);
  });
  test('IA falhou: 500, registra e a próxima tentativa roda', async () => {
    novoBanco(DADOS()); ia().responder = () => { throw new Error('fora do ar'); };
    assert.equal((await rodar()).status, 500);
    assert.equal(JSON.parse(banco().t('app_config')[0].value).ok, false);
    ia().responder = () => ({ ideias: [ideia()] });
    assert.equal((await rodar()).corpo.novas, 1);
  });
});

describe('ideias: fila da agência', () => {
  test('só aprovadas, da marca, na data e ainda não usadas; nada interno', async () => {
    novoBanco(DADOS({ ideias: [post(1), post(2, { status: 'nova' }), post(3, { negocio: 'argila' }), post(4, { usada_em: dia(-1) }), post(5, { nao_antes: '2026-11-01' }), post(6, { nao_depois: '2026-10-18' }), post(7, { barrada: 'x' }), post(8, { decidido_em: dia(-60) })] }));
    const { corpo } = await fila('casas');
    assert.deepEqual(corpo, { ideias: [{ id: ID(1), titulo: 'Mostrar a Frida', orientacao: 'Reels da Casa Frida' }] });
    assert.deepEqual((await fila('outra')).corpo, { ideias: [] });
  });
  test('conferir marca o que saiu (com link) e o que a agência barrou', async () => {
    novoBanco(DADOS({ ideias: [post(1), post(2), post(3)] }));
    arquivos = { 'casas-pipa-insta/main/dados/historico.json': JSON.stringify([{ tipo: 'post', ideia: ID(1), data: dia(0), permalink: 'https://www.instagram.com/p/abc/' }]), 'casas-pipa-insta/main/dados/ideias-barradas.json': JSON.stringify({ [ID(2)]: { motivo: 'faltou foto' } }) };
    assert.deepEqual((await rodar('conferir')).corpo, { saiu: 1, barradas: 1 });
    const [a, b, c] = banco().t('ideias');
    assert.deepEqual([a.link, b.barrada, c.usada_em], ['https://www.instagram.com/p/abc/', 'faltou foto', null]);
    assert.equal(ia().chamadas.length, 0);
  });
});
