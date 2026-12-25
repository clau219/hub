// Tela Ideias: aprovar, guardar, recusar com motivo, desfazer, resultado, selo e aviso no Hoje.
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { hub, $, $$, texto, esperar, ate } from '../helpers/dom.js';
import { abrirHub, trocarDados } from '../helpers/tela.js';
import { banco } from '../helpers/fake-supabase.js';

let V, el;
const i = (id, x = {}) => ({ id, negocio: 'casas', tipo: 'negocio', titulo: 'Ideia ' + id, resumo: 'resumo', motivo: 'motivo', ganho: 'ganho', custo: 0, quem: 'claude', trabalho: 'Nenhum', passos: ['primeiro', 'segundo'], orientacao: null, conferir: [], status: 'nova', task_id: null, usada_em: null, criado_em: '2026-10-19T10:00:00Z', ...x });
const dados = ideias => ({ ideias, app_config: [], tasks: [] });
const abrir = async ideias => {
  await trocarDados(dados(ideias), { supabase: true });
  globalThis.__relogio.avancar(61e3);
  const n = banco().consultas.length;
  location.hash = '#/ideias'; V.render(el);
  await ate(() => banco().consultas.slice(n).some(c => c.tabela === 'ideias'), { msg: 'leitura' });
  await esperar(10);
};
const card = id => $(`[data-id="${id}"]`);
const clicar = async (id, sel) => { card(id).querySelector(sel).click(); await esperar(20); };
const linha = id => banco().t('ideias').find(x => x.id === id);

before(async () => { await abrirHub({ supabase: true, tabelas: dados([]) }); V = await hub('v-ideias.js'); el = $('#view'); });
beforeEach(() => abrir([i('a'), i('p', { tipo: 'post', quem: 'agencia', negocio: 'argila', orientacao: 'Reels do rolo' })]));

describe('Ideias', () => {
  test('menu com selo e cartões com custo, quem faz e trabalho', () => {
    assert.equal($$('a[data-route="ideias"]').length, 2);
    assert.equal(texto('nav.side a[data-route="ideias"] .selo'), '2');
    assert.match(card('a').textContent, /Custo\s*Nada[\s\S]*Quem faz\s*O Claude[\s\S]*Seu trabalho\s*Nenhum/);
  });
  test('aprovar ideia de negócio cria a tarefa com os passos; desfazer apaga', async () => {
    await clicar('a', '[data-aprovar]');
    const [t] = banco().t('tasks');
    assert.equal(t.area, 'alugueis'); assert.match(t.notas, /1\. primeiro\n2\. segundo/);
    assert.deepEqual([linha('a').status, linha('a').task_id], ['aprovada', t.id]);
    await clicar('a', '[data-desfazer]');
    assert.equal(linha('a').status, 'nova'); assert.equal(banco().t('tasks').length, 0);
  });
  test('aprovar post não cria tarefa: vai para a fila da agência', async () => {
    await clicar('p', '[data-aprovar]');
    assert.equal(linha('p').status, 'aprovada'); assert.equal(banco().t('tasks').length, 0);
    assert.match(card('p').textContent, /Na fila da agência/);
    assert.ok(!card('p').querySelector('[data-res]'));
  });
  test('recusar pede o motivo com um toque', async () => {
    await clicar('a', '[data-recusar]');
    assert.equal(linha('a').status, 'nova');
    await clicar('a', '[data-motivo="Gasto que não quero"]');
    assert.deepEqual([linha('a').status, linha('a').motivo_recusa], ['recusada', 'Gasto que não quero']);
  });
  test('guardar sai da lista e do selo', async () => {
    await clicar('a', '[data-guardar]');
    assert.equal(linha('a').status, 'guardada'); assert.equal(texto('nav.side a[data-route="ideias"] .selo'), '1');
  });
  test('já decidida em outro aparelho: não sobrescreve nem cria tarefa', async () => {
    linha('a').status = 'recusada';
    await clicar('a', '[data-aprovar]');
    assert.equal(linha('a').status, 'recusada'); assert.equal(banco().t('tasks').length, 0);
  });
  test('publicado: link e resultado', async () => {
    await abrir([i('p', { tipo: 'post', status: 'aprovada', usada_em: '2026-10-18T21:00:00Z', link: 'https://www.instagram.com/p/x/' })]);
    assert.ok(card('p').querySelector('a[href="https://www.instagram.com/p/x/"]')); assert.ok(!card('p').querySelector('[data-desfazer]'));
    await clicar('p', '[data-res="funcionou"]');
    assert.equal(linha('p').resultado, 'funcionou');
  });
  test('texto da IA é escapado e número sem fonte aparece', async () => {
    await abrir([i('a', { titulo: '<img src=x>', conferir: ['77'] })]);
    assert.ok(!$('#view img')); assert.match(card('a').textContent, /não achei nos seus dados o número 77/);
  });
  test('Hoje mostra o aviso só quando há ideia esperando', async () => {
    const H = await hub('v-hoje.js');
    location.hash = '#/hoje'; H.render(el); await V.selo();
    assert.equal($('#ideiasAviso').hidden, false); assert.match(texto('#ideiasAviso'), /2 ideias esperando/);
  });
});
