// Página pública do contrato: resumo e dados → leitura → assinatura. O token vem depois do # do link (não vai para o
// servidor do site nem para históricos de acesso) e tudo passa pela função 'contrato'.
import { CONFIG } from './config.js';
import { h, waLink } from './util.js';
import { docHtml } from './contrato-doc.js';
import { ESTADOS_CIVIS, reais, dataLonga } from './supabase/functions/contrato/regras.js';

const tela = document.getElementById('tela');
const token = new URLSearchParams(location.hash.slice(1)).get('t') || '';
const RASCUNHO = 'contrato:' + token.slice(0, 8);
let c = null, dados = {}, lido = null;
const din = v => reais(v, false).replace(' ', '\u00a0');
const guardar = v => { try { v ? sessionStorage.setItem(RASCUNHO, JSON.stringify(v)) : sessionStorage.removeItem(RASCUNHO); } catch { /* sem armazenamento: segue sem rascunho */ } };

async function chamar(acao, extra = {}) {
  let r;
  try {
    r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/contrato`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CONFIG.SUPABASE_ANON_KEY }, body: JSON.stringify({ acao, token, ...extra }),
    });
  } catch { throw Object.assign(new Error('Sem conexão. Confira a internet e tente de novo.'), { rede: true }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Algo falhou. Tente de novo em instantes.'), { status: r.status }, j);
  return j;
}
function mostrar(html) {
  tela.innerHTML = html;
  window.scrollTo(0, 0);
  tela.querySelector('h1')?.focus({ preventScroll: true });
}

export async function abrir() {
  try { c = await chamar('ver'); }
  catch (e) {
    mostrar(`<h1 tabindex="-1">${e.status === 404 || e.status === 410 ? 'Link vencido' : 'Não consegui abrir o contrato'}</h1><p>${h(e.message)}</p>${e.status === 404 || e.status === 410 ? '' : '<div class="acoes"><button class="btn" id="denovo">Tentar de novo</button></div>'}`);
    tela.querySelector('#denovo')?.addEventListener('click', abrir);
    return;
  }
  document.documentElement.dataset.casa = c.casaId;
  if (c.status === 'assinado') return telaAssinado(false);
  try { dados = JSON.parse(sessionStorage.getItem(RASCUNHO) || '{}'); } catch { dados = {}; }
  telaDados();
}

const resumo = () => `<dl class="resumo">
  <div><dt>Entrada</dt><dd>${dataLonga(c.checkin)}, às 14h</dd></div>
  <div><dt>Saída</dt><dd>${dataLonga(c.checkout)}, às 10h</dd></div>
  <div><dt>Hóspedes</dt><dd>até ${c.hospedes} ${c.hospedes === 1 ? 'pessoa' : 'pessoas'}${c.pet ? ` e ${h(c.pet)}` : ''}</dd></div>
  <div><dt>${c.noites} diárias</dt><dd>${din(c.base)}</dd></div>
  ${c.extra ? `<div><dt>${c.pessoas} ${c.pessoas === 1 ? 'pessoa extra' : 'pessoas extras'}</dt><dd>${din(c.extra)}</dd></div>` : ''}
  ${c.taxaPet ? `<div><dt>Taxa de pet</dt><dd>${din(c.taxaPet)}</dd></div>` : ''}
  <div class="total"><dt>Total</dt><dd>${din(c.total)}</dd></div></dl>`;

const campo = (nome, rotulo, attrs = '', dica = '') => `<label class="campo"><span>${rotulo}</span>${dica ? `<small>${dica}</small>` : ''}<input name="${nome}" value="${h(dados[nome] ?? '')}" aria-describedby="e_${nome}" ${attrs}><span class="erro" id="e_${nome}"></span></label>`;

function telaDados(erros = {}) {
  const k = c.cancelamento;
  dados.nome ??= c.nome || '';
  dados.nacionalidade ??= 'Brasileira';
  mostrar(`<p class="passos">Passo 1 de 2</p><h1 tabindex="-1">Sua estadia na ${h(c.casa)}</h1>
  <p>Confira a reserva, preencha seus dados e leia o contrato na próxima tela.</p>
  ${resumo()}
  <h2>Pagamento e cancelamento</h2>
  <ul class="regras">
    <li>A reserva é confirmada com o pagamento do total.</li>
    <li>Caução de ${din(c.caucao)}, por Pix, até a véspera da entrada. É devolvida em até 48 horas depois da saída, se não houver danos.</li>
    <li>Cancelando até ${dataLonga(k.integral)}, você recebe tudo de volta. De ${dataLonga(k.meioDe)} a ${dataLonga(k.meioAte)}, metade. Depois disso, não há devolução.</li>
  </ul>
  <h2>Seus dados</h2>
  <p class="leve">De quem vai assinar e se responsabilizar pela reserva.</p>
  <form id="f" novalidate>
    ${campo('nome', 'Nome completo', 'autocomplete="name" autocapitalize="words"')}
    <label class="marcar"><input type="checkbox" name="estrangeiro" ${dados.estrangeiro ? 'checked' : ''}><span>Sou estrangeiro e não tenho CPF</span></label>
    <div class="duas" data-br>${campo('cpf', 'CPF', 'inputmode="numeric" autocomplete="off" maxlength="14" placeholder="000.000.000-00"')}
      ${campo('rg', 'RG e órgão emissor', 'autocomplete="off" maxlength="40" placeholder="0.000.000 SSP/RN"', 'Deixe em branco se o seu RG já usa o número do CPF.')}</div>
    <div data-ext>${campo('passaporte', 'Número do passaporte', 'autocomplete="off" maxlength="30" autocapitalize="characters"')}</div>
    <div class="duas">${campo('nascimento', 'Data de nascimento', 'type="date" autocomplete="bday" min="1916-01-01"')}
      <label class="campo"><span>Estado civil</span><select name="estado_civil" aria-describedby="e_estado_civil"><option value="">Escolha</option>${ESTADOS_CIVIS.map(x => `<option ${x === dados.estado_civil ? 'selected' : ''}>${x}</option>`).join('')}</select><span class="erro" id="e_estado_civil"></span></label></div>
    <div class="duas">${campo('nacionalidade', 'Nacionalidade', 'maxlength="40"')}${campo('profissao', 'Profissão', 'autocomplete="organization-title" maxlength="60"')}</div>
    ${campo('endereco', 'Endereço', 'autocomplete="street-address" maxlength="200" placeholder="Rua, número, bairro, cidade e estado"')}
    <div class="duas">${campo('telefone', 'Telefone com DDD', 'type="tel" inputmode="tel" autocomplete="tel" maxlength="30"')}${campo('email', 'E-mail', 'type="email" inputmode="email" autocomplete="email" autocapitalize="off" maxlength="120"')}</div>
    <p class="erro" id="geral" role="alert"></p>
    <button class="btn" type="submit">Ler o contrato</button>
  </form>`);
  const f = tela.querySelector('#f');
  const ler = () => { dados = Object.fromEntries(new FormData(f)); dados.estrangeiro = f.elements.estrangeiro.checked; guardar(dados); };
  const tipo = () => { const ext = f.elements.estrangeiro.checked; f.querySelector('[data-br]').hidden = ext; f.querySelector('[data-br]').style.display = ext ? 'none' : ''; f.querySelector('[data-ext]').hidden = !ext; if (ext && f.elements.nacionalidade.value === 'Brasileira') f.elements.nacionalidade.value = ''; };
  const marcar = l => {
    f.querySelectorAll('[aria-invalid]').forEach(x => x.removeAttribute('aria-invalid'));
    f.querySelectorAll('.campo .erro').forEach(x => (x.textContent = ''));
    for (const [n, msg] of Object.entries(l)) { f.elements[n]?.setAttribute('aria-invalid', 'true'); const e = f.querySelector('#e_' + n); if (e) e.textContent = msg; }
    f.querySelector('[aria-invalid]')?.focus();
  };
  f.elements.cpf.oninput = ev => { const d = ev.target.value.replace(/\D/g, '').slice(0, 11); ev.target.value = d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4'); };
  f.elements.estrangeiro.onchange = tipo;
  // O aviso some assim que a pessoa mexe no campo
  f.addEventListener('input', ev => { ler(); ev.target.removeAttribute('aria-invalid'); const e = f.querySelector('#e_' + ev.target.name); if (e) e.textContent = ''; });
  f.onsubmit = async ev => {
    ev.preventDefault(); ler();
    const btn = f.querySelector('[type=submit]'), geral = f.querySelector('#geral');
    geral.textContent = ''; btn.disabled = true; btn.textContent = 'Montando o contrato…';
    try { lido = await chamar('previa', { hospede: dados }); return telaLeitura(); }
    catch (e) { if (e.assinado) return abrir(); geral.textContent = e.message; marcar(e.erros || {}); }
    btn.disabled = false; btn.textContent = 'Ler o contrato';
  };
  tipo(); if (Object.keys(erros).length) marcar(erros);
}

function telaLeitura(aviso = '') {
  mostrar(`<p class="passos">Passo 2 de 2</p><h1 tabindex="-1">Leia e assine</h1>
  <p>Confira seus dados e as condições. A assinatura fica no fim do contrato.</p>
  ${aviso ? `<p class="erro" role="alert">${h(aviso)}</p>` : ''}
  <div class="acoes"><button class="btn claro" id="voltar">Corrigir meus dados</button></div>
  ${docHtml(lido.documento)}
  <label class="marcar" style="margin-top:22px"><input type="checkbox" id="aceite"><span>Li o contrato e o Anexo I e concordo com as condições. Sei que este aceite vale como minha assinatura eletrônica e que a data, a hora e o endereço de internet ficam registrados.</span></label>
  <p class="erro" id="geral" role="alert"></p>
  <div class="acoes"><button class="btn" id="assinar">Assinar contrato</button></div>`);
  tela.querySelector('#voltar').onclick = () => telaDados();
  const btn = tela.querySelector('#assinar'), geral = tela.querySelector('#geral'), ok = tela.querySelector('#aceite');
  ok.onchange = () => (geral.textContent = '');
  btn.onclick = async () => {
    if (!ok.checked) { geral.textContent = 'Marque que você leu e concorda para assinar.'; ok.focus(); return; }
    geral.textContent = ''; btn.disabled = true; btn.textContent = 'Assinando…';
    try {
      const r = await chamar('assinar', { hospede: dados, codigo: lido.codigo, aceite: true });
      c = { ...c, ...r }; guardar(null); return telaAssinado(true);
    } catch (e) {
      if (e.documento) { lido = { documento: e.documento, codigo: e.codigo }; return telaLeitura(e.message); }
      if (e.assinado) return abrir();
      if (e.erros) return telaDados(e.erros);
      geral.textContent = e.message; btn.disabled = false; btn.textContent = 'Assinar contrato';
    }
  };
}

function telaAssinado(agora) {
  // O nome de quem assinou sai do próprio documento (linha "Nome:" do locatário, a segunda do contrato)
  const nome = c.documento.map(b => b.r.map(x => x[0]).join('')).filter(t => /^Nome:/.test(t))[1]?.replace(/^Nome:\s*/, '') || '';
  const wa = waLink(c.locador.telefone, `Olá! Assinei o contrato da ${c.casa} (${dataLonga(c.checkin)} a ${dataLonga(c.checkout)}). Pode me enviar os dados do pagamento?`);
  mostrar(`<div class="nao-imprime"><p class="feito">Contrato assinado</p><h1 tabindex="-1">${agora ? 'Falta só o pagamento' : `Seu contrato da ${h(c.casa)}`}</h1>
  <p>${agora ? `A reserva é confirmada com o pagamento de ${din(c.total)}. O Claudio envia os dados do pagamento pelo WhatsApp.` : `Se ainda não pagou os ${din(c.total)}, peça os dados do pagamento ao Claudio pelo WhatsApp.`}</p>
  <div class="acoes">${wa ? `<a class="btn" href="${h(wa)}" target="_blank" rel="noopener">Avisar no WhatsApp</a>` : ''}<button class="btn claro" id="pdf">Salvar ou imprimir</button></div>
  <p class="leve">Guarde uma cópia. Este link abre o contrato até 30 dias depois da saída.</p></div>
  ${docHtml(c.documento, c.assinatura, c.locador.nome, nome)}`);
  tela.querySelector('#pdf').onclick = () => window.print();
}

export const pronto = abrir();
