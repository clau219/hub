// Contrato online das reservas diretas (Aluguéis > Contrato): cria o link que o hóspede abre, preenche e assina em
// contrato.html, e acompanha a situação de cada um. A tabela 'contratos' não entra no store: tem dados pessoais e o
// contrato inteiro, e o store guarda cópia no navegador.
import { S, prop, save } from './store.js';
import { h, today, addDays, fmtDate, waLink } from './util.js';
import { modal, toast, confirmInline } from './ui.js';
import * as db from './db.js';
import { alternar } from './hospedagem.js';
import { docHtml } from './contrato-doc.js';
import { calcular, reais, DIAS_LINK } from './supabase/functions/contrato/regras.js';

const din = v => reais(v, false).replace(' ', '\u00a0');
const COLUNAS = 'id,token,booking_id,casa,checkin,checkout,hospedes,total,caucao,nome,telefone,status,expira_em,visto_em,assinado_em,hospede';
const novoToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export const linkDe = c => new URL('contrato.html', location.href.split('#')[0]).href + '#t=' + c.token;
// Vale 7 dias, sem passar do dia da entrada
const validade = checkin => { const a = new Date(Date.now() + DIAS_LINK * 864e5).toISOString(), z = new Date(checkin + 'T23:59:59-03:00').toISOString(); return a < z ? a : z; };
const vencido = c => c.status === 'aguardando' && new Date(c.expira_em) < new Date();
const tabela = () => db.client().from('contratos');
const ok = ({ data, error }) => { if (error) throw error; return data; };

export function mensagem(c) {
  const n = String(c.nome || '').trim().split(/\s+/)[0];
  const ate = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(new Date(c.expira_em));
  const d = iso => iso.split('-').reverse().join('/');
  return `Olá${n ? `, ${n}` : ''}! Segue o contrato da sua estadia na ${prop(c.casa).nome}, de ${d(c.checkin)} a ${d(c.checkout)}. É só preencher seus dados, ler e assinar pelo celular:\n\n${linkDe(c)}\n\nO link vale até ${ate}.`;
}

let modelo = null; // casas com capacidade e regra de pessoa extra (app_config 'contrato_modelo')
async function lerCasas() {
  if (modelo) return modelo;
  const m = JSON.parse(ok(await db.client().from('app_config').select('value').eq('key', 'contrato_modelo').maybeSingle())?.value || 'null');
  if (!m?.casas) throw new Error('O modelo do contrato ainda não foi gravado no banco.');
  return (modelo = m.casas);
}

// ---------- Criar ----------
export async function contratoForm(b0) {
  if (db.mode !== 'supabase') { toast('O contrato online precisa do Hub conectado ao Supabase', 4000); return; }
  let casas;
  try { casas = await lerCasas(); } catch (e) { toast('Não consegui abrir: ' + e.message, 5000); return; }
  const reservas = S.bookings.filter(b => b.status === 'confirmada' && b.origem === 'direto' && b.checkin >= today()).sort((a, b) => a.checkin.localeCompare(b.checkin));
  const ini = b0 || reservas.find(b => !b.etapas?.contrato && !b.etapas?.assinatura) || null;
  if (ini && !reservas.includes(ini)) reservas.unshift(ini);
  const d = modal('Contrato', `
    <label>Reserva<select name="bk"><option value="">Nova (ainda sem reserva no Hub)</option>${reservas.map(b => `<option value="${b.id}" ${b.id === ini?.id ? 'selected' : ''}>${h(`${prop(b.property_id).nome} · ${b.hospede || 'sem nome'} · ${fmtDate(b.checkin)} a ${fmtDate(b.checkout)}${b.etapas?.assinatura ? ' (já assinado)' : ''}`)}</option>`).join('')}</select></label>
    <div class="grid2">
      <label class="span2">Casa<select name="casa">${S.properties.filter(p => casas[p.id]).map(p => `<option value="${p.id}">${h(p.nome)}</option>`).join('')}</select></label>
      <label>Entrada<input name="checkin" type="date" min="${today()}"></label>
      <label>Saída<input name="checkout" type="date" min="${today()}"></label>
    </div>
    <div class="grid2">
      <label>Pessoas<select name="hospedes"></select></label>
      <label>Valor das diárias (R$)<input name="valor" type="number" min="1" step="0.01" inputmode="decimal"></label>
      <label>Animal<select name="pet"><option value="">Não</option><option>1 cachorro</option><option>2 cachorros</option><option>1 gato</option><option>2 gatos</option></select></label>
      <label>Pagamento<select name="forma"><option value="PIX">Pix</option><option value="cartão de crédito">Cartão de crédito</option></select></label>
      <label>Nome do hóspede<input name="nome" maxlength="120"></label>
      <label>WhatsApp do hóspede<input name="telefone" type="tel" maxlength="30" placeholder="(84) 90000-0000"></label>
    </div>
    <div id="ctConta" class="ct-conta" aria-live="polite"></div>
    <p class="muted small">O hóspede preenche os próprios documentos. O link vale ${DIAS_LINK} dias.</p>`, {
    submit: 'Criar link',
    onSubmit: async f => {
      const q = ler(), r = calcular(casas[q.casa], q);
      if (r.erros.length) throw new Error(r.erros[0] + '.');
      if (q.checkin < today()) throw new Error('A entrada precisa ser de hoje em diante.');
      const ocupada = choque(q, 'confirmada');
      if (ocupada) throw new Error(`Já existe reserva de ${ocupada.hospede || ocupada.origem} nessas datas (${fmtDate(ocupada.checkin)} a ${fmtDate(ocupada.checkout)}).`);
      const b = S.bookings.find(x => x.id === f.bk);
      const novo = ok(await tabela().insert({
        token: novoToken(), booking_id: b?.id || null, casa: q.casa, checkin: q.checkin, checkout: q.checkout, hospedes: q.hospedes, valor_diarias: q.valor_diarias,
        pet: q.pet || null, forma_pagamento: f.forma, total: r.total, caucao: r.caucao, nome: f.nome.trim() || null, telefone: f.telefone.trim() || null, status: 'aguardando', expira_em: validade(q.checkin),
      }).select(COLUNAS).single());
      if (b) {
        // Um link por reserva: o anterior, ainda sem assinatura, deixa de valer
        ok(await tabela().update({ status: 'cancelado' }).eq('booking_id', b.id).eq('status', 'aguardando').neq('id', novo.id));
        await save('bookings', { etapas: alternar(b, 'contrato', true) }, b.id);
      }
      atualizarLista();
      setTimeout(() => linkPronto(novo), 0); // depois que esta janela fechar
    },
  });
  const campo = n => d.querySelector(`[name=${n}]`);
  const ler = () => ({ casa: campo('casa').value, checkin: campo('checkin').value, checkout: campo('checkout').value, hospedes: +campo('hospedes').value, valor_diarias: +campo('valor').value, pet: campo('pet').value });
  const choque = (q, status) => S.bookings.find(x => x.id !== campo('bk').value && x.property_id === q.casa && x.status === status && x.checkin < q.checkout && x.checkout > q.checkin);
  const lugares = () => {
    const max = casas[campo('casa').value].capacidade, atual = Math.min(+campo('hospedes').value || 2, max);
    campo('hospedes').innerHTML = Array.from({ length: max }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
    campo('hospedes').value = String(atual);
  };
  const conta = () => {
    const q = ler(), r = calcular(casas[q.casa], q), el = d.querySelector('#ctConta'), b = S.bookings.find(x => x.id === campo('bk').value);
    if (r.erros.length) { el.innerHTML = `<p class="muted">${h(r.erros[0])}.</p>`; return; }
    const linhas = [[`${r.noites} diárias`, r.base], r.extra && [`${r.pessoas} ${r.pessoas === 1 ? 'pessoa extra' : 'pessoas extras'}`, r.extra], r.pet && ['Taxa de pet', r.pet]].filter(Boolean);
    const extras = r.total - r.base, difere = b && +b.valor > 0 && Math.abs(r.total - b.valor) > 0.009, cabe = difere && b.valor - extras > 0;
    const bloq = choque(q, 'bloqueio');
    el.innerHTML = `<dl>${linhas.map(([a, v]) => `<div><dt>${a}</dt><dd>${din(v)}</dd></div>`).join('')}
      <div class="ct-total"><dt>Total do contrato</dt><dd>${din(r.total)}</dd></div><div><dt>Caução, à parte</dt><dd>${din(r.caucao)}</dd></div></dl>
      ${difere ? `<p class="late-lbl">A reserva no Hub está com ${din(b.valor)}.</p>${cabe ? `<button type="button" class="btn" id="ctFechar">Usar ${din(b.valor)} como total</button>` : ''}` : ''}
      ${bloq ? `<p class="muted">Estas datas estão bloqueadas no calendário (${fmtDate(bloq.checkin)} a ${fmtDate(bloq.checkout)}). Siga se o bloqueio é para este hóspede.</p>` : ''}`;
    el.querySelector('#ctFechar')?.addEventListener('click', () => { campo('valor').value = String(Math.round((b.valor - extras) * 100) / 100); conta(); });
  };
  const escolher = () => {
    const b = S.bookings.find(x => x.id === campo('bk').value);
    ['casa', 'checkin', 'checkout'].forEach(n => (campo(n).disabled = !!b));
    if (b) {
      campo('casa').value = b.property_id; campo('checkin').value = b.checkin; campo('checkout').value = b.checkout;
      campo('valor').value = b.valor || ''; campo('nome').value = /^(h[óo]spede|a conferir)\b/i.test(b.hospede || '') ? '' : b.hospede || '';
      campo('telefone').value = S.contacts.find(c => c.id === b.contato_id)?.telefone || '';
    }
    lugares();
    if (b?.hospedes?.length) campo('hospedes').value = String(Math.min(b.hospedes.length, casas[b.property_id].capacidade));
    conta();
  };
  campo('bk').onchange = escolher;
  campo('casa').onchange = () => { lugares(); conta(); };
  campo('checkin').onchange = () => { const e = campo('checkin').value; if (e && campo('checkout').value <= e) campo('checkout').value = addDays(e, 3); conta(); };
  ['checkout', 'hospedes', 'pet'].forEach(n => (campo(n).onchange = conta));
  campo('valor').oninput = conta;
  escolher();
  return d;
}

// Link criado: mandar pelo WhatsApp (abre a conversa com o texto pronto; quem envia é o dono) ou copiar
function linkPronto(c) {
  const wa = waLink(c.telefone, mensagem(c));
  const d = modal('Link do contrato pronto', `<p>${h(c.nome || 'O hóspede')} abre, preenche os dados e assina. Você recebe um aviso no celular quando assinar.</p>
    <label>Mensagem<textarea id="ctMsg" rows="7" readonly>${h(mensagem(c))}</textarea></label>
    <div class="row-btns">${wa ? `<a class="btn primary" id="ctWa" href="${h(wa)}" target="_blank" rel="noopener">Abrir no WhatsApp</a>` : ''}
      <button type="button" class="btn" id="ctCopiar">Copiar mensagem</button><a class="btn" href="${h(linkDe(c))}" target="_blank" rel="noopener">Ver como o hóspede vê</a></div>`);
  d.querySelector('#ctCopiar').onclick = () => copiar(mensagem(c));
}
async function copiar(t) {
  try { await navigator.clipboard.writeText(t); toast('Mensagem copiada'); } catch { toast('Não consegui copiar neste navegador'); }
}

// ---------- Acompanhar ----------
let alvo = null;
export function montarLista(el) { alvo = el; return atualizarLista(); }
async function atualizarLista() {
  const el = alvo;
  if (!el || db.mode !== 'supabase') return;
  let l;
  try { l = ok(await tabela().select(COLUNAS).neq('status', 'cancelado').gte('checkout', today()).order('checkin')); }
  catch (e) { console.warn('contratos', e); el.innerHTML = '<h2>Contratos</h2><p class="empty">Não consegui carregar os contratos.</p>'; el.hidden = false; return; }
  el.hidden = !l.length;
  el.innerHTML = `<h2>Contratos</h2><ul class="ct-lista">${l.map(c => {
    const [rot, cls] = c.status === 'assinado' ? ['Assinado', 'ok'] : vencido(c) ? ['Link vencido', 'no'] : c.visto_em ? ['Aberto, falta assinar', 'warn'] : ['Enviado, ainda não abriu', ''];
    return `<li data-ct="${c.id}"><span class="ct-quem"><b>${h(c.hospede?.nome || c.nome || 'Sem nome')}</b><small>${h(prop(c.casa).nome)} · ${fmtDate(c.checkin)} a ${fmtDate(c.checkout)} · ${din(c.total)}</small></span>
      <span class="ab-st ${cls}">${rot}</span><span class="row-btns">${c.status === 'assinado'
        ? `<button class="btn" data-a="ver">Ver contrato</button>${c.booking_id ? '' : '<button class="btn primary" data-a="reservar">Recebi o pagamento: criar reserva</button>'}`
        : `${vencido(c) ? '<button class="btn" data-a="renovar">Renovar link</button>' : '<button class="btn" data-a="link">Enviar de novo</button>'}<button class="btn danger" data-a="cancelar">Cancelar link</button>`}</span></li>`;
  }).join('')}</ul>`;
  el.querySelectorAll('[data-a]').forEach(btn => (btn.onclick = () => agir(btn, l.find(c => c.id === btn.closest('[data-ct]').dataset.ct))));
}
async function agir(btn, c) {
  try {
    if (btn.dataset.a === 'link') return linkPronto(c);
    if (btn.dataset.a === 'ver') return await verContrato(c);
    if (btn.dataset.a === 'renovar') {
      if (c.checkin < today()) return toast('A data de entrada já passou. Crie um contrato novo.', 4000);
      const n = ok(await tabela().update({ expira_em: validade(c.checkin) }).eq('id', c.id).eq('status', 'aguardando').select(COLUNAS).single());
      await atualizarLista(); return linkPronto(n);
    }
    if (!confirmInline(btn)) return;
    if (btn.dataset.a === 'cancelar') {
      ok(await tabela().update({ status: 'cancelado' }).eq('id', c.id).eq('status', 'aguardando'));
      toast('Link cancelado');
    } else if (btn.dataset.a === 'reservar') {
      const choque = S.bookings.find(x => x.property_id === c.casa && x.status === 'confirmada' && x.checkin < c.checkout && x.checkout > c.checkin);
      if (choque) return toast(`Já existe reserva de ${choque.hospede || choque.origem} nessas datas. Confira antes de criar.`, 6000);
      btn.disabled = true;
      const x = c.hospede, dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(c.assinado_em));
      const b = await save('bookings', { property_id: c.casa, origem: 'direto', status: 'confirmada', hospede: x.nome, checkin: c.checkin, checkout: c.checkout, valor: c.total,
        etapas: { orcamento: dia, contrato: dia, assinatura: dia }, hospedes: [{ nome: x.nome, doc: x.estrangeiro ? `Passaporte ${x.passaporte}` : `CPF ${x.cpf}` }], veiculos: [], notas: `Contrato assinado online em ${fmtDate(dia)}. Tel. ${x.telefone}` });
      ok(await tabela().update({ booking_id: b.id }).eq('id', c.id));
      toast('Reserva criada');
    }
    await atualizarLista();
  } catch (e) { console.error(e); btn.disabled = false; toast('Não deu certo: ' + (e.message || e), 5000); }
}

// Abre o contrato assinado numa aba própria, pronto para imprimir ou salvar em PDF. A aba abre antes da consulta:
// depois de uma espera o navegador trata como pop-up e bloqueia.
async function verContrato(c) {
  const w = window.open('', '_blank');
  if (!w) return toast('O navegador bloqueou a aba. Libere pop-ups para o Hub.', 5000);
  try {
    const { documento, assinatura } = ok(await tabela().select('documento,assinatura').eq('id', c.id).single());
    const casas = await db.client().from('app_config').select('value').eq('key', 'contrato_modelo').maybeSingle();
    const locador = JSON.parse(ok(casas).value).locador.nome;
    const base = new URL('.', location.href.split('#')[0]).href;
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${h(`Contrato - ${prop(c.casa).nome} - ${c.hospede.nome}`)}</title><link rel="stylesheet" href="${h(base)}contrato.css"></head>
      <body><main><div class="acoes nao-imprime"><button class="btn" onclick="print()">Salvar em PDF ou imprimir</button></div>${docHtml(documento, assinatura, locador, c.hospede.nome)}</main></body></html>`);
    w.document.close();
  } catch (e) { w.close(); throw e; }
}
