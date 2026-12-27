// Guia da casa (cartão de boas-vindas em PDF) para o hóspede: GET /guia?r=<código da reserva>
// O link vai na mensagem de boas-vindas. O código (bookings.guia) é secreto e só dele; o PDF fica num bucket privado
// porque tem a senha do Wi-Fi. O link abre de DIAS_ANTES dias antes da entrada até o dia da saída, só com a reserva
// confirmada: cancelou ou acabou a estadia, para de abrir sozinho. A senha do cofre não está no PDF.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const DIAS_ANTES = 7;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const NAO_VALE = 'Este link não está valendo. Peça o guia da casa ao Claudio pelo WhatsApp: (84) 99111-8864.';

Deno.serve(async req => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return aviso('Método não suportado.', 405);
  const r = new URL(req.url).searchParams.get('r') || '';
  if (!UUID.test(r)) return aviso(NAO_VALE, 404);
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: b, error } = await sb.from('bookings').select('property_id,checkin,checkout,status').eq('guia', r).maybeSingle();
    if (error) throw error;
    if (!b || b.status !== 'confirmada') return aviso(NAO_VALE, 404);
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    if (hoje > b.checkout) return aviso(NAO_VALE, 410);
    const abre = new Date(Date.parse(b.checkin) - DIAS_ANTES * 864e5).toISOString().slice(0, 10);
    if (hoje < abre) return aviso(`O guia da casa abre em ${abre.slice(8)}/${abre.slice(5, 7)}, ${DIAS_ANTES} dias antes da sua entrada. Guarde este link.`, 403);
    const { data: s, error: e2 } = await sb.storage.from('guias').createSignedUrl(`${b.property_id}.pdf`, 600);
    if (e2 || !s?.signedUrl) throw e2 || new Error('sem link');
    return new Response(null, { status: 302, headers: { Location: s.signedUrl, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  } catch (e) {
    console.error('guia', (e as Error).message);
    return aviso('Não consegui abrir o guia agora. Tente de novo em alguns minutos.', 500);
  }
});

const aviso = (texto: string, status: number) => new Response(texto, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
