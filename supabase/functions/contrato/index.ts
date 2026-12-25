// Página pública do contrato (contrato.html). Sem login: vale o token de 256 bits do link, criado no Hub pelo dono.
//   POST {acao: 'ver', token}                             → resumo da reserva (ou o contrato, se já assinado)
//   POST {acao: 'previa', token, hospede}                 → {documento, codigo} com os dados conferidos; nada é gravado
//   POST {acao: 'assinar', token, hospede, codigo, aceite} → grava a assinatura, se o texto ainda for o mesmo que a pessoa leu
// Valores, datas e texto saem sempre do banco: o navegador só manda os dados da própria pessoa.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { avisarPush } from '../_shared/wa.ts';
import { TOKEN, calcular, cancelamento, montarContrato, somaDias, validarHospede } from './regras.js';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const DIAS_APOS_SAIDA = 30; // depois disso o link do contrato assinado para de abrir (o dono continua vendo no Hub)
const NAO_VALE = 'Este link não vale mais. Peça um novo ao Claudio pelo WhatsApp.';

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'método não suportado' }, 405);
  const bruto = await req.text();
  if (bruto.length > 10000) return json({ error: 'dados longos demais' }, 413);
  let b: any; try { b = JSON.parse(bruto); } catch { b = null; }
  if (!b || typeof b !== 'object' || typeof b.token !== 'string' || !TOKEN.test(b.token)) return json({ error: NAO_VALE }, 404);

  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: c, error } = await sb.from('contratos').select('*').eq('token', b.token).maybeSingle();
    if (error) throw error;
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    if (!c || c.status === 'cancelado') return json({ error: NAO_VALE }, 404);
    const assinado = c.status === 'assinado';
    if (assinado ? hoje > somaDias(c.checkout, DIAS_APOS_SAIDA) : new Date(c.expira_em).getTime() < Date.now() || hoje > c.checkin) return json({ error: NAO_VALE }, 410);

    const { data: cfg, error: e2 } = await sb.from('app_config').select('value').eq('key', 'contrato_modelo').maybeSingle();
    if (e2) throw e2;
    const modelo = JSON.parse(cfg?.value || 'null'), casa = modelo?.casas?.[c.casa];
    if (!casa) throw new Error('contrato_modelo ausente ou sem a casa');

    if (b.acao === 'ver') {
      if (!assinado && !c.visto_em) await sb.from('contratos').update({ visto_em: new Date().toISOString() }).eq('id', c.id);
      const contas = calcular(casa, c);
      return json({
        status: c.status, casa: casa.CASA, casaId: c.casa, checkin: c.checkin, checkout: c.checkout, hospedes: c.hospedes, pet: c.pet, nome: assinado ? null : c.nome,
        noites: contas.noites, base: contas.base, pessoas: contas.pessoas, extra: contas.extra, taxaPet: contas.pet, total: contas.total, caucao: contas.caucao,
        cancelamento: cancelamento(c.checkin), locador: modelo.locador, ...(assinado ? { documento: c.documento, assinatura: publica(c) } : {}),
      });
    }
    if (b.acao !== 'previa' && b.acao !== 'assinar') return json({ error: 'pedido inválido' }, 400);
    if (assinado) return json({ error: 'Este contrato já foi assinado.', assinado: true }, 409);

    const { erros, hospede } = validarHospede(b.hospede, hoje);
    if (Object.keys(erros).length) return json({ error: 'Confira os campos marcados.', erros }, 422);
    const documento = montarContrato(modelo, casa, c, hospede, hoje);
    const codigo = await sha256(JSON.stringify(documento));
    if (b.acao === 'previa') return json({ documento, codigo });

    if (b.aceite !== true) return json({ error: 'Marque que você leu e concorda com o contrato.' }, 400);
    // Mudou algo desde a leitura (texto, dados ou o dia): mostra de novo em vez de gravar o que a pessoa não leu
    if (b.codigo !== codigo) return json({ error: 'O contrato foi atualizado. Leia de novo antes de assinar.', documento, codigo }, 409);
    // Outra reserva confirmada entrou nas mesmas datas enquanto o link estava aberto
    const { data: outras, error: e3 } = await sb.from('bookings').select('id').eq('property_id', c.casa).eq('status', 'confirmada').lt('checkin', c.checkout).gt('checkout', c.checkin);
    if (e3) throw e3;
    if ((outras || []).some((x: any) => x.id !== c.booking_id)) {
      await avisar(sb, 'Contrato parado: datas ocupadas', `${primeiro(hospede.nome)} tentou assinar ${casa.CASA} (${periodo(c)}), mas já há reserva nessas datas.`);
      return json({ error: 'Estas datas acabaram de ficar indisponíveis. Fale com o Claudio pelo WhatsApp antes de pagar.' }, 409);
    }

    const em = new Date().toISOString();
    const assinatura = { em, codigo, ip: (req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 60) || null, navegador: (req.headers.get('user-agent') || '').slice(0, 300) || null };
    // status = 'aguardando' na condição: dois toques no botão (ou um cancelamento no meio) não gravam duas vezes
    const { data: gravado, error: e4 } = await sb.from('contratos').update({ status: 'assinado', hospede, documento, assinatura, assinado_em: em }).eq('id', c.id).eq('status', 'aguardando').select('id').maybeSingle();
    if (e4) throw e4;
    if (!gravado) return json({ error: 'Este contrato já foi assinado ou cancelado. Abra o link de novo.' }, 409);

    // A assinatura já vale. O que vem depois é conveniência: se falhar, só vai para o log
    try { if (c.booking_id) await completarReserva(sb, c.booking_id, hospede, hoje); } catch (e) { console.error('contrato: reserva', (e as Error).message); }
    await avisar(sb, 'Contrato assinado', `${primeiro(hospede.nome)} assinou o contrato da ${casa.CASA} (${periodo(c)}).`);
    return json({ status: 'assinado', documento, assinatura: publica({ assinatura }) });
  } catch (e) {
    console.error('contrato', (e as Error).message);
    return json({ error: 'Algo falhou do nosso lado. Tente de novo em instantes.' }, 500);
  }
});

// Marca "Receber contrato assinado" e põe quem assinou na lista de hóspedes, sem mexer no que já estava preenchido
async function completarReserva(sb: any, id: string, h: any, hoje: string) {
  const { data: b, error } = await sb.from('bookings').select('hospede,etapas,hospedes').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!b) return;
  const doc = h.estrangeiro ? `Passaporte ${h.passaporte}` : `CPF ${h.cpf}`;
  const lista = Array.isArray(b.hospedes) ? b.hospedes : [];
  const mesmo = (x: any) => x.doc === doc || String(x.nome || '').trim().toLowerCase() === h.nome.toLowerCase();
  const r = await sb.from('bookings').update({
    etapas: { ...(b.etapas || {}), contrato: b.etapas?.contrato || hoje, assinatura: hoje },
    hospedes: lista.some(mesmo) ? lista.map((x: any) => mesmo(x) && !x.doc ? { ...x, doc } : x) : [{ nome: h.nome, doc }, ...lista],
    ...(!b.hospede?.trim() || /^(h[óo]spede|a conferir)\b/i.test(b.hospede) ? { hospede: h.nome } : {}),
  }).eq('id', id);
  if (r.error) throw r.error;
}

async function avisar(sb: any, title: string, body: string) {
  try { await avisarPush(sb, { title, body, tag: 'contrato', url: './#/alugueis' }); } catch (e) { console.error('contrato: push', (e as Error).message); }
}
const publica = (c: any) => ({ em: c.assinatura.em, codigo: c.assinatura.codigo });
const primeiro = (n: string) => n.split(' ')[0];
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const periodo = (c: any) => `${ddmm(c.checkin)} a ${ddmm(c.checkout)}`;
async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('');
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
