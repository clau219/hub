// Contas do agente de ideias (supabase/functions/ideias/fatos.js): o que os dados dizem, sem IA.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { datas, fatosCasas, fatosInstagram, fatosWhatsapp, janelas, numerosSemFonte } from '../../supabase/functions/ideias/fatos.js';

const hoje = '2026-10-19', agora = new Date('2026-10-19T15:00:00Z');
const b = (property_id, checkin, checkout, x = {}) => ({ property_id, checkin, checkout, status: 'confirmada', origem: 'airbnb', valor: 0, created_at: '2026-10-10T00:00:00Z', ...x });

describe('ideias: ocupação', () => {
  const bookings = [b('QS39', '2026-10-20', '2026-10-23', { valor: 1500 }), b('QS39', '2026-10-24', '2026-10-30', { status: 'bloqueio' }), b('QS39', '2026-11-01', '2026-11-05', { status: 'cancelada' }),
    b('QS39', '2026-09-01', '2026-09-03', { origem: 'direto', valor: 1000 })];
  test('janelas livres de 2+ noites; bloqueio ocupa e cancelada não', () => {
    assert.deepEqual(janelas('QS39', bookings, hoje, 20), [['2026-10-30', '2026-11-08']]);
  });
  test('sem reservas: a janela inteira', () => assert.deepEqual(janelas('QS40', [], hoje, 10), [[hoje, '2026-10-29']]));
  test('mês atual conta só de hoje em diante; canais separados, com média por noite', () => {
    const t = fatosCasas({ hoje, casas: [{ id: 'QS39', nome: 'Casa Frida' }], bookings });
    assert.match(t, /outubro\/2026: 9 de 13 noites ocupadas; novembro\/2026: 0 de 30/);
    assert.match(t, /reserva direta: 1 reserva, 2 noites, R\$ 1\.000, média de R\$ 500 por noite/);
    assert.match(t, /airbnb: 1 reserva, 3 noites, R\$ 1\.500/);
  });
});

describe('ideias: WhatsApp', () => {
  const m = (wa_id, h, x = {}) => ({ wa_id, direcao: 'in', tipo: 'text', enviado_em: new Date(agora - h * 36e5).toISOString(), extracao: {}, ...x });
  test('só totais: nenhum telefone nem texto', () => {
    const t = fatosWhatsapp({ agora, mensagens: [m('5584911112222', 50, { extracao: { checkin: '2027-02-05', hospedes: 8, resumo: 'Maria quer a Frida', robo: 'falha ao enviar pelo WhatsApp' } }),
      m('5584933334444', 40), m('5584933334444', 39, { direcao: 'out', cotacao: { noites: 3 } }), m('5584955556666', 3)], deals: [{ negocio: 'aluguel', created_at: '2026-10-15T00:00:00Z' }, { negocio: 'dj', created_at: '2026-10-15T00:00:00Z' }] });
    assert.match(t, /3 pessoas escreveram; 1 recebeu cotação/);
    assert.match(t, /1 conversa está há mais de 24 h/);
    assert.match(t, /pedidos de aluguel abertos no período: 1/);
    assert.match(t, /falha de envio: 1/);
    assert.match(t, /mais de 6 pessoas: 1/);
    assert.match(t, /fevereiro\/2027 \(1 pessoa\)/);
    assert.ok(!/5584|Maria/.test(t));
  });
});

describe('ideias: Instagram, datas e números', () => {
  test('posts recentes com métricas e gasto por semana; linha quebrada não derruba', () => {
    const t = fatosInstagram({ agora, historico: [{ tipo: 'post', data: '2026-10-18T18:00:00-03:00', formato: 'reels', pilar: 'Uso', gancho: 'A *renda*', metricas: { reach: 94, saved: 0 } }, { tipo: 'story', data: '2026-10-18T18:00:00-03:00' },
      { tipo: 'post', data: '2026-08-01T18:00:00-03:00', gancho: 'velho' }], uso: '{"quando":"2026-10-18T10:00:00","usd":1.5}\n{quebrada\n{"quando":"2026-10-08T10:00:00","usd":3}' });
    assert.match(t, /18\/10 \| reels \| Uso \| "A renda" \| alcance 94, salvos 0/);
    assert.ok(!t.includes('velho'));
    assert.match(t, /US\$ 1,50 nos últimos 7 dias; US\$ 3,00/);
  });
  test('Carnaval e Páscoa de 2027 e Dia das Mães', () => {
    const t = datas('2026-12-25', 140);
    for (const x of ['09/02/2027 (terça): Carnaval', '26/03/2027 (sexta): Sexta-feira Santa', '28/03/2027 (domingo): Páscoa', '09/05/2027 (domingo): Dia das Mães']) assert.ok(t.includes(x), x);
  });
  test('número citado que não está nos dados é apontado', () => {
    assert.deepEqual(numerosSemFonte('alcance 94, R$ 1.500 e 37 noites', 'alcance 94 | R$ 1.500'), ['37']);
  });
});
