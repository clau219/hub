// Apresentação da casa em PDF, mandada sozinha a quem está pedindo informações (possível cliente), depois da resposta.
// Os PDFs são material de divulgação (bucket público 'apresentacoes'); os links ficam em app_config 'apresentacoes':
//   { "QS40": { "link": "https://…/casa-azul.pdf", "arquivo": "Casa Azul - Apresentação.pdf" }, … }
// Casa fora da lista não é enviada; sem a chave, o envio fica desligado.
// Cada casa vai uma vez só por conversa. Não vai para quem já tem reserva, nem em agradecimento, pagamento etc.
import { enviarDocumento, ultimoErroEnvio } from '../_shared/wa.ts';

type Casa = { id: string; nome: string };
const ASSUNTOS = ['disponibilidade_preco', 'duvida'];
const chave = (s: unknown) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const rotulo = (nome: string) => `Apresentação da ${nome}`;

// Quais casas mostrar: a que o cliente citou (se houve consulta, só se estiver livre); sem casa definida, as livres nas datas
export function casasParaMostrar(x: any, cot: any): string[] {
  const livres = cot ? (cot.casas || []).filter((c: any) => c.status === 'livre').map((c: any) => c.id) : null;
  if (x?.casa && x.casa !== 'qualquer') return !livres || livres.includes(x.casa) ? [x.casa] : [];
  return livres || [];
}

async function jaTemReserva(sb: any, contato_id: string | null, nome: string | null, hoje: string) {
  const { data, error } = await sb.from('bookings').select('hospede,contato_id').eq('status', 'confirmada').gte('checkout', hoje);
  if (error) throw error;
  const n = chave(nome);
  // Nome completo igual (nome e sobrenome): só o primeiro nome confundiria um cliente novo com um hóspede
  return (data || []).some((b: any) => (contato_id && b.contato_id === contato_id) || (n.includes(' ') && chave(b.hospede) === n));
}

// Nunca derruba a resposta: se algo falhar, fica no log e no retorno
export async function mandarApresentacao(sb: any, e: { wa_id: string; nome?: string | null; phoneId?: string }, conversa: any, r: any, hoje: string, teste: boolean): Promise<{ enviadas: string[]; motivo?: string }> {
  const enviadas: string[] = [];
  try {
    const x = r.extracao;
    if (!r.respondeu || !x || !ASSUNTOS.includes(x.assunto)) return { enviadas };
    const ids = casasParaMostrar(x, r.cotacao);
    if (!ids.length) return { enviadas };
    const { data: cfg } = await sb.from('app_config').select('value').eq('key', 'apresentacoes').maybeSingle();
    if (!cfg?.value) return { enviadas };
    const lista = JSON.parse(cfg.value) || {};
    if (await jaTemReserva(sb, conversa.contato_id, e.nome || conversa.nome, hoje)) return { enviadas, motivo: 'já tem reserva' };
    const [{ data: casas }, { data: antes, error }] = await Promise.all([
      sb.from('properties').select('id,nome').order('nome'),
      sb.from('wa_messages').select('texto').eq('wa_id', e.wa_id).eq('autor', 'robo').eq('tipo', 'document'),
    ]);
    if (error) throw error; // sem saber o que já foi, não arrisca repetir
    for (const c of (casas || []) as Casa[]) {
      const pdf = lista[c.id];
      if (!ids.includes(c.id) || !pdf?.link || (antes || []).some((m: any) => String(m.texto).includes(rotulo(c.nome)))) continue;
      const legenda = `${rotulo(c.nome)}: fotos, quartos e tudo o que a casa tem 😊`;
      const ok = teste ? { wamid: `teste-doc-${crypto.randomUUID()}` } : await enviarDocumento(e.wa_id, { link: pdf.link, arquivo: pdf.arquivo || `${c.nome}.pdf`, legenda }, e.phoneId);
      if (!ok) return { enviadas, motivo: `apresentação da ${c.nome} não saiu: ${ultimoErroEnvio()}` };
      await sb.from('wa_messages').insert({ wamid: ok.wamid, wa_id: e.wa_id, deal_id: r.deal_id, direcao: 'out', autor: 'robo', tipo: 'document', texto: `[document] ${legenda}` });
      enviadas.push(c.id);
    }
    return { enviadas };
  } catch (err) {
    console.error('apresentação', err);
    return { enviadas, motivo: `apresentação não saiu: ${(err as Error).message}` };
  }
}
