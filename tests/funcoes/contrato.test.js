// Edge Function contrato: página pública do contrato, só com o token do link.
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { carregarFuncao, pedido, lerJson } from '../helpers/funcao.js';
import { novoBanco, banco } from '../helpers/fake-supabase.js';
import { CONFIG_MODELO, HOSPEDE, TK, contrato, textoDe } from '../helpers/contrato-modelo.js';

let fn;
const montar = (c = {}, bookings = []) => novoBanco({ contratos: [contrato(c)], bookings, app_config: [CONFIG_MODELO], app_secrets: [{ key: 'vapid_public', value: 'p' }, { key: 'vapid_private', value: 'k' }], push_subscriptions: [{ id: 's1', endpoint: 'https://push/1', p256dh: 'a', auth: 'b' }] });
const chamar = (corpo, headers = {}) => fn(pedido('/contrato', { corpo: { token: TK, ...corpo }, auth: null, headers })).then(lerJson);
const C = () => banco().t('contratos')[0], avisos = () => globalThis.__webpush.envios;
const assinar = async (h = HOSPEDE) => { const p = await chamar({ acao: 'previa', hospede: h }); return chamar({ acao: 'assinar', hospede: h, codigo: p.corpo.codigo, aceite: true }, { 'x-forwarded-for': '200.1.2.3, 10.0.0.1', 'user-agent': 'Teste' }); };
before(async () => { fn = await carregarFuncao('contrato'); });
beforeEach(() => { montar(); globalThis.__webpush = { envios: [], vapid: null, falhar: null }; });

describe('acesso', () => {
  test('token errado, torto ou ausente: 404 sem tocar no banco quando o formato não bate', async () => {
    for (const token of [undefined, '', 'curto', 'B'.repeat(43), { a: 1 }, ['A'], `${TK}'`]) assert.equal((await chamar({ acao: 'ver', token })).status, 404);
    assert.equal(banco().consultas.filter(q => q.tabela === 'contratos').length, 1);
  });
  test('cancelado, vencido ou com a entrada passada não abre nem assina', async () => {
    for (const [x, s] of [[{ status: 'cancelado' }, 404], [{ expira_em: '2026-10-19T14:59:00Z' }, 410], [{ checkin: '2026-10-18' }, 410]]) {
      montar(x);
      for (const acao of ['ver', 'previa', 'assinar']) { const r = await chamar({ acao, hospede: HOSPEDE }); assert.equal(r.status, s); assert.match(r.corpo.error, /não vale mais/); }
    }
  });
  test('corpo enorme, JSON inválido, GET e ação desconhecida são recusados', async () => {
    assert.equal((await chamar({ acao: 'ver', lixo: 'x'.repeat(11000) })).status, 413);
    assert.equal((await fn(pedido('/contrato', { corpo: '{', auth: null }))).status, 404);
    assert.equal((await fn(pedido('/contrato', { metodo: 'GET', auth: null }))).status, 405);
    assert.equal((await chamar({ acao: 'apagar' })).status, 400);
  });
  test('falha do banco vira mensagem genérica, sem detalhe interno', async () => {
    banco().falhas.contratos = 'senha do banco vazou';
    const r = await chamar({ acao: 'ver' });
    assert.equal(r.status, 500); assert.doesNotMatch(JSON.stringify(r.corpo), /senha/);
  });
});

describe('ver e prévia', () => {
  test('ver devolve só o resumo da reserva e registra a primeira abertura', async () => {
    const { status, corpo } = await chamar({ acao: 'ver' });
    assert.equal(status, 200);
    assert.deepEqual([corpo.casa, corpo.noites, corpo.extra, corpo.taxaPet, corpo.total, corpo.caucao, corpo.nome], ['Casa Frida', 4, 1200, 150, 5350, 700, 'Maria']);
    for (const k of ['token', 'telefone', 'id', 'booking_id', 'expira_em', 'hospede', 'documento']) assert.equal(k in corpo, false, k);
    assert.ok(C().visto_em);
  });
  test('prévia confere os dados, devolve o contrato e não grava nada da pessoa', async () => {
    const r = await chamar({ acao: 'previa', hospede: { ...HOSPEDE, cpf: '123' } });
    assert.equal(r.status, 422); assert.deepEqual(Object.keys(r.corpo.erros), ['cpf']);
    const ok = await chamar({ acao: 'previa', hospede: HOSPEDE });
    assert.match(textoDe(ok.corpo.documento), /Maria da Silva[\s\S]*529\.982\.247-25/);
    assert.match(ok.corpo.codigo, /^[0-9a-f]{64}$/);
    assert.deepEqual([C().status, C().hospede], ['aguardando', null]);
  });
  test('valores mandados pelo navegador são ignorados', async () => {
    const r = await chamar({ acao: 'previa', hospede: { ...HOSPEDE, TOTAL: 'R$ 1' }, valor_diarias: 1, total: 1 });
    assert.match(textoDe(r.corpo.documento), /Total R\$ 5\.350,00/);
  });
});

describe('assinar', () => {
  test('grava o contrato lido, com data, IP e código; avisa o dono sem documento no aviso', async () => {
    const { status, corpo } = await assinar();
    assert.equal(status, 200);
    assert.deepEqual([C().status, C().hospede.cpf, C().assinatura.ip, C().assinatura.navegador, C().assinatura.codigo], ['assinado', '529.982.247-25', '200.1.2.3', 'Teste', corpo.assinatura.codigo]);
    assert.deepEqual(C().documento, corpo.documento);
    assert.deepEqual(Object.keys(corpo.assinatura), ['em', 'codigo']);
    assert.equal(avisos().length, 1);
    assert.equal(avisos()[0].body, 'Maria assinou o contrato da Casa Frida (10/12 a 14/12).');
  });
  test('sem marcar o aceite não assina', async () => {
    const p = await chamar({ acao: 'previa', hospede: HOSPEDE });
    for (const aceite of [undefined, false, 'true']) assert.equal((await chamar({ acao: 'assinar', hospede: HOSPEDE, codigo: p.corpo.codigo, aceite })).status, 400);
    assert.equal(C().status, 'aguardando');
  });
  test('texto diferente do que foi lido: devolve o novo para ler de novo', async () => {
    const p = await chamar({ acao: 'previa', hospede: HOSPEDE });
    C().valor_diarias = 4500;
    const r = await chamar({ acao: 'assinar', hospede: HOSPEDE, codigo: p.corpo.codigo, aceite: true });
    assert.equal(r.status, 409); assert.match(textoDe(r.corpo.documento), /R\$ 5\.850,00/);
    assert.equal(C().status, 'aguardando');
    assert.equal((await chamar({ acao: 'assinar', hospede: HOSPEDE, codigo: r.corpo.codigo, aceite: true })).status, 200);
  });
  test('dois toques no botão: só a primeira assinatura vale', async () => {
    const p = await chamar({ acao: 'previa', hospede: HOSPEDE });
    const ir = () => chamar({ acao: 'assinar', hospede: HOSPEDE, codigo: p.corpo.codigo, aceite: true });
    const rs = await Promise.all([ir(), ir()]);
    assert.deepEqual(rs.map(r => r.status).sort(), [200, 409]); assert.equal(avisos().length, 1);
  });
  test('assinado não muda mais: nova assinatura é recusada e ver mostra o contrato gravado, sem o IP', async () => {
    await assinar();
    const antes = JSON.stringify(C());
    const r = await chamar({ acao: 'assinar', hospede: { ...HOSPEDE, nome: 'Outra Pessoa' }, codigo: 'x', aceite: true });
    assert.deepEqual([r.status, r.corpo.assinado], [409, true]); assert.equal(JSON.stringify(C()), antes);
    const v = await chamar({ acao: 'ver' });
    assert.equal(v.corpo.status, 'assinado'); assert.deepEqual(v.corpo.documento, C().documento); assert.doesNotMatch(JSON.stringify(v.corpo), /200\.1\.2\.3/);
  });
  test('o link do assinado abre até 30 dias depois da saída', async () => {
    for (const [checkout, s] of [['2026-09-19', 200], ['2026-09-18', 410]]) { montar({ status: 'assinado', checkin: '2026-09-10', checkout, documento: [], assinatura: { em: 'x', codigo: 'y' } }); assert.equal((await chamar({ acao: 'ver' })).status, s, checkout); }
  });
  test('outra reserva confirmada nas datas trava e avisa o dono; bloqueio, cancelada, vizinha e a própria não travam', async () => {
    const bk = (id, x) => ({ id, property_id: 'QS39', checkin: '2026-12-12', checkout: '2026-12-20', status: 'confirmada', etapas: {}, hospedes: [], ...x });
    montar({ booking_id: 'b1' }, [bk('b1', {}), bk('b2', { status: 'bloqueio' }), bk('b3', { status: 'cancelada' }), bk('b4', { checkin: '2026-12-14' }), bk('b5', { property_id: 'QS40' })]);
    assert.equal((await assinar()).status, 200);
    montar({ booking_id: 'b1' }, [bk('b1', {}), bk('b9', {})]);
    const r = await assinar();
    assert.equal(r.status, 409); assert.match(r.corpo.error, /indisponíveis/); assert.equal(C().status, 'aguardando'); assert.equal(avisos().at(-1).title, 'Contrato parado: datas ocupadas');
  });
});

describe('reserva ligada ao contrato', () => {
  const R0 = { id: 'b1', property_id: 'QS39', checkin: '2026-12-10', checkout: '2026-12-14', status: 'confirmada', origem: 'direto', valor: 5350, etapas: { orcamento: '2026-10-01', contrato: '2026-10-10' }, hospedes: [] };
  test('marca a etapa da assinatura e põe quem assinou na lista, mantendo o resto', async () => {
    montar({ booking_id: 'b1' }, [{ ...R0, hospede: 'A conferir (Stays)', hospedes: [{ nome: 'João', doc: 'RG 1' }] }]);
    await assinar();
    const b = banco().t('bookings')[0];
    assert.deepEqual(b.etapas, { orcamento: '2026-10-01', contrato: '2026-10-10', assinatura: '2026-10-19' });
    assert.deepEqual(b.hospedes, [{ nome: 'Maria da Silva', doc: 'CPF 529.982.247-25' }, { nome: 'João', doc: 'RG 1' }]);
    assert.deepEqual([b.hospede, b.valor], ['Maria da Silva', 5350]);
  });
  test('já estava na lista sem documento: completa, sem repetir; nome da reserva fica', async () => {
    montar({ booking_id: 'b1' }, [{ ...R0, hospede: 'Família Silva', hospedes: [{ nome: 'maria da silva', doc: '' }] }]);
    await assinar();
    const b = banco().t('bookings')[0];
    assert.deepEqual(b.hospedes, [{ nome: 'maria da silva', doc: 'CPF 529.982.247-25' }]); assert.equal(b.hospede, 'Família Silva');
  });
  test('push com defeito não desfaz a assinatura', async () => {
    banco().falhas.push_subscriptions = 'fora'; banco().falhas.app_secrets = 'fora';
    assert.equal((await assinar()).status, 200); assert.equal(C().status, 'assinado');
  });
});
