// Aluguéis > Contrato: criar o link, conferir o total, enviar e acompanhar até a assinatura.
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { hub, $, $$, texto, textoSep, clicar, preencher, esperar, enviarModal } from '../helpers/dom.js';
import { abrirHub, trocarDados, CASAS } from '../helpers/tela.js';
import { banco } from '../helpers/fake-supabase.js';
import { CONFIG_MODELO, HOSPEDE, contrato } from '../helpers/contrato-modelo.js';

const nb = s => s.replace(/\u00a0/g, ' ');
const BK = [
  { id: 'b1', property_id: 'QS39', origem: 'direto', status: 'confirmada', hospede: 'Bia Lima', contato_id: 'k1', checkin: '2026-12-10', checkout: '2026-12-14', valor: 5350, etapas: { orcamento: '2026-10-10' }, hospedes: [] },
  { id: 'b2', property_id: 'QS40', origem: 'airbnb', status: 'confirmada', hospede: 'Ana', checkin: '2026-11-20', checkout: '2026-11-25', etapas: {} },
  { id: 'b3', property_id: 'QS50', origem: 'outro', status: 'bloqueio', checkin: '2026-11-01', checkout: '2026-11-05' },
];
const dados = (contratos = []) => ({ properties: CASAS, bookings: BK, contacts: [{ id: 'k1', nome: 'Bia Lima', telefone: '(84) 98888-7777' }], app_config: [CONFIG_MODELO], contratos });
let A, V, S;
const campo = n => $(`#modal [name=${n}]`);
before(async () => { ({ S } = await abrirHub({ supabase: true, tabelas: dados() })); A = await hub('v-alugueis.js'); V = await hub('v-contrato.js'); });
beforeEach(async () => { $('#modal').open && $('#modal').close(); await trocarDados(dados(), { supabase: true }); });
const tela = async (contratos = []) => { await trocarDados(dados(contratos), { supabase: true }); A.render($('#view')); await esperar(10); };

describe('criar', () => {
  test('abre com a próxima reserva direta sem contrato; total e caução na hora; oferece fechar pelo valor da reserva', async () => {
    await V.contratoForm();
    assert.deepEqual([campo('bk').value, campo('casa').value, campo('casa').disabled, campo('nome').value, campo('telefone').value, campo('valor').value], ['b1', 'QS39', true, 'Bia Lima', '(84) 98888-7777', '5350']);
    assert.equal($$('#modal [name=hospedes] option').length, 8);
    preencher($('#modal'), { hospedes: '8', pet: '1 cachorro' });
    assert.match(nb(textoSep('#ctConta')), /4 diárias R\$ 5\.350,00 2 pessoas extras R\$ 1\.200,00 Taxa de pet R\$ 150,00 Total do contrato R\$ 6\.700,00 .*R\$ 700,00 A reserva no Hub está com R\$ 5\.350,00/);
    await clicar('#ctFechar');
    assert.equal(campo('valor').value, '4000');
    assert.match(nb(textoSep('#ctConta')), /Total do contrato R\$ 5\.350,00/);
    assert.equal($('#ctFechar'), null);
  });
  test('grava o contrato, marca a etapa, cancela o link anterior e mostra a mensagem com o link', async () => {
    await trocarDados(dados([contrato({ id: 'velho', booking_id: 'b1', token: 'V'.repeat(43) }), contrato({ id: 'outro', booking_id: 'bx', token: 'X'.repeat(43) })]), { supabase: true });
    await V.contratoForm(S.bookings.find(b => b.id === 'b1'));
    preencher($('#modal'), { hospedes: '4' });
    await enviarModal(); await esperar(10);
    const l = banco().t('contratos'), n = l.at(-1);
    assert.match(n.token, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual([n.booking_id, n.casa, n.hospedes, n.valor_diarias, n.pet, n.forma_pagamento, n.total, n.caucao, n.status], ['b1', 'QS39', 4, 5350, null, 'PIX', 5350, 700, 'aguardando']);
    assert.equal(n.expira_em, '2026-10-26T15:00:00.000Z');
    assert.deepEqual(l.map(c => c.status), ['cancelado', 'aguardando', 'aguardando']);
    assert.deepEqual(banco().t('bookings')[0].etapas, { orcamento: '2026-10-10', contrato: '2026-10-19' });
    const link = `https://clau219.github.io/hub/contrato.html#t=${n.token}`;
    assert.equal(texto('#modalTitle'), 'Link do contrato pronto');
    assert.match($('#ctMsg').value, /^Olá, Bia! Segue o contrato da sua estadia na Casa Frida, de 10\/12\/2026 a 14\/12\/2026\./);
    assert.ok($('#ctMsg').value.includes(link) && $('#ctMsg').value.includes('vale até 26/10'));
    assert.ok($('#ctWa').href.startsWith('https://wa.me/5584988887777?text='));
  });
  test('reserva nova: sorteia tokens diferentes, não cria reserva e o link não passa do dia da entrada', async () => {
    for (let i = 0; i < 2; i++) {
      await V.contratoForm(); preencher($('#modal'), { bk: '', casa: 'QS40', checkin: '2026-10-21', checkout: '2026-10-24', hospedes: '2', valor: '1500', nome: '', telefone: '' });
      await enviarModal(); await esperar(10); $('#modal').close();
    }
    const [a, b] = banco().t('contratos');
    assert.notEqual(a.token, b.token);
    assert.deepEqual([a.booking_id, a.nome, a.caucao, a.expira_em], [null, null, 450, '2026-10-22T02:59:59.000Z']);
    assert.equal(banco().t('bookings').length, 3);
  });
  test('datas ocupadas, 1 noite e entrada passada não geram link; bloqueio só avisa', async () => {
    const tentar = async x => { await V.contratoForm(); preencher($('#modal'), { bk: '', hospedes: '2', valor: '900', ...x }); await enviarModal(); return texto('#modalErr'); };
    assert.match(await tentar({ casa: 'QS40', checkin: '2026-11-22', checkout: '2026-11-26' }), /Já existe reserva de Ana/);
    assert.match(await tentar({ casa: 'QS40', checkin: '2026-11-26', checkout: '2026-11-27' }), /mínima é de 2 noites/);
    assert.match(await tentar({ casa: 'QS40', checkin: '2026-10-10', checkout: '2026-10-14' }), /de hoje em diante/);
    assert.equal(banco().t('contratos').length, 0);
    await V.contratoForm(); preencher($('#modal'), { bk: '', casa: 'QS50', checkin: '2026-11-02', checkout: '2026-11-05', valor: '900' });
    assert.match(textoSep('#ctConta'), /bloqueadas no calendário/);
  });
  test('sem o modelo no banco explica em vez de abrir a janela', async () => {
    const m = await import('../../v-contrato.js?semmodelo'); // cópia sem o modelo já lido
    banco().tabelas.app_config = [];
    await m.contratoForm();
    assert.equal($('#modal').open, false); assert.match(texto('#toast'), /modelo do contrato/);
  });
});

describe('acompanhar', () => {
  const ASS = { status: 'assinado', assinado_em: '2026-10-18T15:00:00Z', hospede: { ...HOSPEDE, cpf: '529.982.247-25' } };
  const item = id => $(`[data-ct="${id}"]`);
  test('sem contrato o bloco não aparece; com contratos, mostra a situação de cada um', async () => {
    await tela(); assert.equal($('#ctBloco').hidden, true);
    await tela([contrato(), contrato({ id: 'c2', visto_em: '2026-10-19T10:00:00Z' }), contrato({ id: 'c3', expira_em: '2026-10-18T10:00:00Z' }), contrato({ id: 'c4', ...ASS }), contrato({ id: 'c5', status: 'cancelado' })]);
    assert.deepEqual($$('.ct-lista .ab-st').map(texto), ['Enviado, ainda não abriu', 'Aberto, falta assinar', 'Link vencido', 'Assinado']);
    assert.match(textoSep(item('c4')), /Maria da Silva/);
  });
  test('cancelar e criar reserva pedem segundo clique', async () => {
    await tela([contrato(), contrato({ id: 'c4', casa: 'QS50', ...ASS })]);
    const b = item('c1').querySelector('[data-a=cancelar]');
    await clicar(b); assert.equal(banco().t('contratos')[0].status, 'aguardando');
    await clicar(b, 15); assert.equal(banco().t('contratos')[0].status, 'cancelado'); assert.equal(item('c1'), null);
    const r = item('c4').querySelector('[data-a=reservar]');
    await clicar(r); assert.equal(banco().t('bookings').length, 3);
    await clicar(r, 30);
    const n = banco().t('bookings').at(-1);
    assert.deepEqual([n.property_id, n.origem, n.status, n.hospede, n.valor, n.checkin], ['QS50', 'direto', 'confirmada', 'Maria da Silva', 5350, '2026-12-10']);
    assert.deepEqual(n.etapas, { orcamento: '2026-10-18', contrato: '2026-10-18', assinatura: '2026-10-18' });
    assert.deepEqual(n.hospedes, [{ nome: 'Maria da Silva', doc: 'CPF 529.982.247-25' }]);
    assert.equal(banco().t('contratos')[1].booking_id, n.id);
  });
  test('criar reserva em data já ocupada não duplica', async () => {
    await tela([contrato({ id: 'c4', ...ASS })]); // Frida 10 a 14/12 = b1
    const r = item('c4').querySelector('[data-a=reservar]');
    await clicar(r); await clicar(r, 15);
    assert.equal(banco().t('bookings').length, 3); assert.match(texto('#toast'), /Já existe reserva de Bia Lima/);
  });
  test('renovar dá mais 7 dias ao mesmo link', async () => {
    await tela([contrato({ expira_em: '2026-10-18T10:00:00Z' })]);
    await clicar(item('c1').querySelector('[data-a=renovar]'), 20);
    assert.equal(banco().t('contratos')[0].expira_em, '2026-10-26T15:00:00.000Z');
    assert.equal(texto('#modalTitle'), 'Link do contrato pronto');
  });
  test('a reserva direta tem o botão Contrato; a do Airbnb não', async () => {
    const { bookingForm } = await hub('ui.js');
    bookingForm(S.bookings.find(b => b.id === 'b2')); assert.equal($('#ctBk'), null); $('#modal').close();
    bookingForm(S.bookings.find(b => b.id === 'b1')); await clicar('#ctBk', 20);
    assert.equal(texto('#modalTitle'), 'Contrato'); assert.equal(campo('bk').value, 'b1');
  });
  test('falha ao ler os contratos avisa e não derruba a tela de Aluguéis', async () => {
    banco().falhas.contratos = 'fora'; A.render($('#view')); await esperar(10);
    assert.match(textoSep('#ctBloco'), /Não consegui carregar/); assert.ok($('.gantt'));
  });
});
