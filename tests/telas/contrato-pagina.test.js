// contrato.html no navegador falso, com a função de verdade respondendo: preencher, ler, assinar, reabrir.
import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { montarDom, hub, $, $$, texto, textoSep, clicar, preencher, esperar } from '../helpers/dom.js';
import { carregarFuncao } from '../helpers/funcao.js';
import { simular, limparRede, chamadas } from '../helpers/rede.js';
import { novoBanco, banco } from '../helpers/fake-supabase.js';
import { CONFIG_MODELO, HOSPEDE, TK, contrato } from '../helpers/contrato-modelo.js';

let P, fn;
const url = /functions\/v1\/contrato$/;
const servir = () => { limparRede(); simular(url, r => fn(new Request(r.url, { method: r.metodo, headers: r.headers, body: r.corpo }))); };
const C = () => banco().t('contratos')[0];
const abrir = async (x = {}) => { novoBanco({ contratos: [contrato(x)], bookings: [], app_config: [CONFIG_MODELO] }); sessionStorage.clear(); servir(); await P.abrir(); };
const enviar = async () => { $('#f').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await esperar(20); };
before(async () => {
  fn = await carregarFuncao('contrato');
  montarDom({ hash: '#t=' + TK, largura: 390 });
  document.body.innerHTML = '<main id="tela"></main>';
  novoBanco({ contratos: [contrato()], app_config: [CONFIG_MODELO] }); servir();
  P = await hub('contrato-pagina.js'); await P.pronto;
});
beforeEach(() => abrir());

describe('página do hóspede', () => {
  test('mostra a reserva, o total e as regras; o token só vai no corpo do pedido', () => {
    const t = textoSep('#tela').replace(/\u00a0/g, ' ');
    assert.match(t, /Sua estadia na Casa Frida/); assert.match(t, /2 pessoas extras R\$ 1\.200,00/); assert.match(t, /Total R\$ 5\.350,00/);
    assert.match(t, /Cancelando até 10 de novembro de 2026, você recebe tudo de volta\. De 11 de novembro de 2026 a 3 de dezembro de 2026, metade/);
    assert.equal(document.documentElement.dataset.casa, 'QS39');
    assert.ok(chamadas.every(c => !c.url.includes(TK)));
  });
  test('campos errados ficam marcados e o que foi digitado continua', async () => {
    preencher($('#f'), { ...HOSPEDE, cpf: '52998224726', telefone: '123' }); await enviar();
    assert.deepEqual($$('[aria-invalid=true]').map(x => x.name), ['cpf', 'telefone']);
    assert.match(texto('#e_cpf'), /não confere/); assert.equal($('[name=nome]').value, 'Maria da Silva'); assert.equal($('[name=cpf]').value, '529.982.247-26');
    assert.equal($('#f [type=submit]').disabled, false);
    preencher($('#f'), { cpf: '52998224725' });
    assert.deepEqual([$$('[aria-invalid=true]').map(x => x.name), texto('#e_cpf')], [['telefone'], '']);
  });
  test('caminho inteiro: preenche, lê, só assina com o aceite, termina com o contrato e apaga o rascunho', async () => {
    preencher($('#f'), HOSPEDE); assert.ok(sessionStorage.length); await enviar();
    assert.equal(texto('h1'), 'Leia e assine'); assert.match(texto('.doc'), /529\.982\.247-25/);
    await clicar('#assinar', 20); assert.match(texto('#geral'), /leu e concorda/); assert.equal(C().status, 'aguardando');
    $('#aceite').checked = true; await clicar('#assinar', 30);
    assert.equal(C().status, 'assinado'); assert.equal(texto('h1'), 'Falta só o pagamento');
    assert.match(texto('.doc-ass'), /LOCATÁRIO: Maria da Silva\. Leu e assinou eletronicamente em 19\/10\/2026 às 12:00:00/);
    assert.ok($('a.btn').href.startsWith('https://wa.me/5584900000000')); assert.equal(sessionStorage.length, 0);
    await P.abrir(); assert.match(texto('h1'), /Seu contrato da Casa Frida/); assert.match(texto('.doc-ass'), /Maria da Silva/); assert.equal($('#f'), null);
  });
  test('voltar para corrigir mantém os dados', async () => {
    preencher($('#f'), HOSPEDE); await enviar(); await clicar('#voltar');
    assert.equal($('[name=endereco]').value, HOSPEDE.endereco); assert.equal($('[name=estado_civil]').value, 'Casado(a)');
  });
  test('estrangeiro: some CPF e RG, aparece passaporte', async () => {
    preencher($('#f'), { ...HOSPEDE, estrangeiro: true, passaporte: 'AAB123456', nacionalidade: 'Argentina', cpf: '' });
    assert.deepEqual([$('[data-br]').hidden, $('[data-ext]').hidden], [true, false]); await enviar();
    assert.match(texto('.doc'), /Passaporte AAB123456/);
  });
  test('valor mudou durante a leitura: mostra o contrato novo e pede nova leitura', async () => {
    preencher($('#f'), HOSPEDE); await enviar(); C().valor_diarias = 5000;
    $('#aceite').checked = true; await clicar('#assinar', 20);
    assert.match(texto('[role=alert]'), /Leia de novo/); assert.equal($('#aceite').checked, false); assert.match(texto('.doc').replace(/\u00a0/g, ' '), /R\$ 6\.350,00/);
  });
  test('link vencido explica; sem internet oferece tentar de novo e volta', async () => {
    await abrir({ status: 'cancelado' }); assert.equal(texto('h1'), 'Link vencido'); assert.equal($('#f'), null);
    novoBanco({ contratos: [contrato()], app_config: [CONFIG_MODELO] }); limparRede(); await P.abrir();
    assert.match(textoSep('#tela'), /Sem conexão/); servir(); await clicar('#denovo', 20); assert.ok($('#f'));
  });
  test('queda de internet ao assinar não perde nada e deixa tentar de novo', async () => {
    preencher($('#f'), HOSPEDE); await enviar(); $('#aceite').checked = true; limparRede();
    await clicar('#assinar', 20); assert.match(texto('#geral'), /Sem conexão/); assert.equal($('#assinar').disabled, false);
    servir(); await clicar('#assinar', 30); assert.equal(C().status, 'assinado');
  });
});
