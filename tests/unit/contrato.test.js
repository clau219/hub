// Regras do contrato online: contas, prazos, validação dos dados do hóspede e montagem do texto.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { hub } from '../helpers/hub.js';
import { MODELO, HOSPEDE, contrato, textoDe } from '../helpers/contrato-modelo.js';
const R = await hub('supabase/functions/contrato/regras.js'), D = await hub('contrato-doc.js');
const { QS39, QS40 } = MODELO.casas, HOJE = '2026-10-19';

describe('contas', () => {
  test('Frida com 8 pessoas e pet: 7ª e 8ª pagam 150 por dia cada; caução no teto', () => {
    const c = R.calcular(QS39, contrato());
    assert.deepEqual([c.noites, c.pessoas, c.extra, c.pet, c.total, c.caucao], [4, 2, 1200, 150, 5350, 700]);
  });
  test('caução é 30% quando fica abaixo de 700; 6 pessoas na Frida não pagam extra', () => {
    const c = R.calcular(QS39, contrato({ hospedes: 6, pet: null, valor_diarias: 1000.5 }));
    assert.deepEqual([c.extra, c.total, c.caucao], [0, 1000.5, 300.15]);
  });
  test('recusa 1 noite, saída antes, gente demais, valor zero e data torta', () => {
    const e = x => R.calcular(QS40, contrato({ hospedes: 2, ...x })).erros.join('|');
    assert.match(e({ checkout: '2026-12-11' }), /mínima é de 2 noites/);
    assert.match(e({ checkout: '2026-12-09' }), /depois da entrada/);
    assert.match(e({ hospedes: 7 }), /recebe de 1 a 6/);
    assert.match(e({ hospedes: 2.5 }), /recebe de 1 a 6/);
    assert.match(e({ valor_diarias: 0 }), /valor das diárias/);
    assert.match(e({ checkin: '' }), /entrada e a saída/);
  });
  test('cancelamento: 30 dias integral, 29 a 7 metade, 6 em diante nada (virando o ano)', () => {
    assert.deepEqual(R.cancelamento('2027-01-10'), { integral: '2026-12-11', meioDe: '2026-12-12', meioAte: '2027-01-03', nada: '2027-01-04' });
  });
  test('valores por extenso', () => {
    assert.equal(R.reais(5350), 'R$ 5.350,00 (cinco mil trezentos e cinquenta reais)');
    assert.equal(R.reais(1000001.01).startsWith('R$ 1.000.001,01'), true);
    assert.equal(R.reais(1.01), 'R$ 1,01 (um real e um centavo)');
  });
});

describe('dados do hóspede', () => {
  const erros = x => Object.keys(R.validarHospede({ ...HOSPEDE, ...x }, HOJE).erros);
  test('completos passam e o CPF sai formatado', () => {
    const r = R.validarHospede(HOSPEDE, HOJE);
    assert.deepEqual(r.erros, {}); assert.equal(r.hospede.cpf, '529.982.247-25');
  });
  test('cada campo errado é apontado', () => {
    assert.deepEqual(Object.keys(R.validarHospede({}, HOJE).erros).sort(), ['cpf', 'email', 'endereco', 'estado_civil', 'nacionalidade', 'nascimento', 'nome', 'profissao', 'telefone']);
    assert.deepEqual(erros({ nome: 'Maria' }), ['nome']);
    assert.deepEqual(erros({ cpf: '111.111.111-11' }), ['cpf']);
    assert.deepEqual(erros({ cpf: '529.982.247-26' }), ['cpf']);
    assert.deepEqual(erros({ nascimento: '1990-02-31' }), ['nascimento']);
    assert.deepEqual(erros({ email: 'maria@' }), ['email']);
    assert.deepEqual(erros({ estado_civil: 'outro qualquer' }), ['estado_civil']);
  });
  test('18 anos: no aniversário pode, na véspera não', () => {
    assert.deepEqual(erros({ nascimento: '2008-10-19' }), []);
    assert.match(R.validarHospede({ ...HOSPEDE, nascimento: '2008-10-20' }, HOJE).erros.nascimento, /18 anos/);
  });
  test('estrangeiro usa passaporte no lugar de CPF e RG', () => {
    assert.deepEqual(erros({ estrangeiro: true, cpf: '', passaporte: '' }), ['passaporte']);
    const h = R.validarHospede({ ...HOSPEDE, estrangeiro: true, passaporte: 'AAB123456' }, HOJE).hospede;
    const t = textoDe(R.montarContrato(MODELO, QS39, contrato(), h, HOJE));
    assert.match(t, /CPF: não possui \(estrangeiro\)\nRG: Passaporte AAB123456/);
  });
});

describe('texto', () => {
  const montar = (h = {}, c = {}) => R.montarContrato(MODELO, QS39, contrato(c), R.validarHospede({ ...HOSPEDE, ...h }, HOJE).hospede, HOJE);
  test('todos os campos preenchidos, regra da 7ª e 8ª pessoa, datas e lista de móveis da casa', () => {
    const t = textoDe(montar());
    assert.doesNotMatch(t, /\{\{|undefined|null|PREENCHER/);
    assert.match(t, /de 10 de dezembro de 2026 a 14 de dezembro de 2026, 4 \(quatro\) diárias, 8 \(oito\) pessoas\. O valor da diária contempla até 6 \(seis\) pessoas; a 7ª e a 8ª pessoa pagam R\$ 150,00/);
    assert.match(t, /Total R\$ 5\.350,00 .*: R\$ 4\.000,00 .*; R\$ 1\.200,00 .* 2 \(duas\) pessoas além da 6ª, por 4 diárias; R\$ 150,00 .* de taxa de animal/);
    assert.match(t, /ANEXO I\nSala\nsofá;\nmesa\.\nCozinha\ncooktop\./);
  });
  test('o que o hóspede escreve não vira campo, HTML nem quebra de linha', () => {
    const doc = montar({ nome: 'Ana {{TOTAL}} <img src=x onerror=1>', endereco: 'Rua A, 1\nLOCADOR: outro, Natal/RN' });
    const t = textoDe(doc);
    assert.match(t, /Nome: Ana \{\{TOTAL\}\} <img/);
    assert.match(t, /Endereço: Rua A, 1 LOCADOR: outro/);
    const html = D.docHtml(doc, { em: '2026-10-19T15:00:00Z', codigo: 'abc' }, 'L', 'Ana <b>');
    assert.doesNotMatch(html, /<img/); assert.match(html, /&lt;img/); assert.match(html, /Ana &lt;b&gt;/);
    assert.match(html, /19\/10\/2026 às 12:00:00 \(horário de Brasília\)/);
  });
  test('campo desconhecido no modelo interrompe em vez de sair em branco', () => {
    assert.throws(() => R.montarContrato({ blocos: [{ t: 'p', r: [['{{NOVO}}', false]] }] }, QS39, contrato(), R.validarHospede(HOSPEDE, HOJE).hospede, HOJE), /NOVO/);
  });
});
