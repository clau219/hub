// Desenha o contrato (blocos vindos da função 'contrato' ou da tabela) em HTML. Usado na página do hóspede e no Hub.
import { h } from './util.js';

export const quando = iso => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso)).replace(',', ' às');
export function docHtml(blocos, assinatura, locador, nome) {
  let html = '', lista = false;
  for (const b of blocos) {
    const txt = b.r.map(([t, neg]) => (neg && b.t !== 'h' && b.t !== 'titulo' ? `<b>${h(t)}</b>` : h(t))).join('');
    if (lista !== (b.t === 'li')) { html += lista ? '</ul>' : '<ul>'; lista = !lista; }
    html += b.t === 'li' ? `<li>${txt}</li>` : b.t === 'titulo' ? `<h2 class="doc-titulo">${txt}</h2>` : b.t === 'h' ? `<h3>${txt}</h3>` : `<p>${txt}</p>`;
  }
  if (lista) html += '</ul>';
  if (assinatura) html += `<section class="doc-ass"><h3>ASSINATURAS ELETRÔNICAS</h3>
    <p><b>LOCADOR:</b> ${h(locador)}. Contrato emitido e enviado por link próprio ao LOCATÁRIO.</p>
    <p><b>LOCATÁRIO:</b> ${h(nome)}. Leu e assinou eletronicamente em ${h(quando(assinatura.em))} (horário de Brasília).</p>
    <p class="doc-cod"><b>Código de verificação (SHA-256):</b> ${h(assinatura.codigo)}</p></section>`;
  return `<article class="doc">${html}</article>`;
}
