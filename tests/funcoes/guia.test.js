// Guia da casa em PDF: link da mensagem de boas-vindas, só para a reserva confirmada e perto da estadia.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { carregarFuncao, pedido } from '../helpers/funcao.js';
import { novoBanco, banco } from '../helpers/fake-supabase.js';
import { relogio } from '../helpers/ambiente.js';

const R = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
let fn;
const abrir = (r = R, metodo = 'GET') => fn(pedido(`/guia${r == null ? '' : `?r=${r}`}`, { metodo, auth: null }));
before(async () => { fn = await carregarFuncao('guia'); });
beforeEach(() => {
  relogio.definir('2026-11-15T15:00:00Z');
  novoBanco({ bookings: [{ id: 'b1', guia: R, property_id: 'QS40', checkin: '2026-11-17', checkout: '2026-11-20', status: 'confirmada', hospede: 'Ana Lima' }] });
  banco().arquivos = ['guias/QS40.pdf'];
});

test('reserva confirmada perto da entrada: leva ao PDF da casa, por link curto e sem cache', async () => {
  const r = await abrir();
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /\/guias\/QS40\.pdf\?token=assinado&s=600$/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});
test('abre de 7 dias antes da entrada até o dia da saída (horário de Pipa)', async () => {
  for (const [quando, status] of [['2026-11-09T15:00:00Z', 403], ['2026-11-10T02:30:00Z', 403], ['2026-11-10T15:00:00Z', 302], ['2026-11-21T02:30:00Z', 302], ['2026-11-21T15:00:00Z', 410]]) {
    relogio.definir(quando);
    assert.equal((await abrir()).status, status, quando);
  }
});
test('antes da hora diz o dia em que abre', async () => {
  relogio.definir('2026-11-01T15:00:00Z');
  assert.match(await (await abrir()).text(), /abre em 10\/11/);
});
test('cancelada, bloqueio, código desconhecido, id da reserva ou sem código: não abre nem revela nada', async () => {
  for (const status of ['cancelada', 'bloqueio']) { banco().t('bookings')[0].status = status; assert.equal((await abrir()).status, 404); }
  banco().t('bookings')[0].status = 'confirmada';
  for (const r of ['1b4e28ba-2fa1-41d2-883f-0016d3cca428', 'b1', '', null, "' or 1=1"]) {
    const x = await abrir(r); assert.equal(x.status, 404); assert.doesNotMatch(await x.text(), /Ana|QS40/);
  }
});
test('arquivo ausente ou banco fora: mensagem amigável, sem detalhe técnico', async () => {
  banco().arquivos = [];
  let r = await abrir(); assert.equal(r.status, 500); assert.doesNotMatch(await r.text(), /Object|not found/);
  banco().falhas.bookings = 'conexão recusada'; r = await abrir();
  assert.equal(r.status, 500); assert.doesNotMatch(await r.text(), /conexão/);
});
test('só GET', async () => { assert.equal((await abrir(R, 'POST')).status, 405); });
