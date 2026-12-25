// Modelo de contrato fictício, no mesmo formato do app_config 'contrato_modelo' (o de verdade fica só no banco)
const casa = (CASA, NUMERO, x = {}) => ({ CASA, NUMERO, capacidade: 6, incluidos: 6, extra: 0, QUARTOS: '3 suítes', BANHEIROS: '3', CASAL: '2', SOLTEIRO: '2', SOFAS: 'não há', DEMAIS: 'piscina',
  anexo: { Sala: ['sofá', 'mesa'], Cozinha: ['cooktop'] }, ...x });
const p = (...r) => ({ t: 'p', r }), n = s => [s, true], t = s => [s, false];
export const MODELO = {
  locador: { nome: 'Locador de Teste', telefone: '(84) 90000-0000' },
  casas: { QS39: casa('Casa Frida', '39', { capacidade: 8, extra: 150 }), QS40: casa('Casa Azul', '40'), QS50: casa('Casa Terracota', '50', { capacidade: 7, incluidos: 7 }) },
  blocos: [
    { t: 'titulo', r: [n('CONTRATO')] }, { t: 'h', r: [n('LOCADOR')] }, p(n('Nome:'), t(' Locador de Teste')),
    { t: 'h', r: [n('LOCATÁRIO')] }, p(n('Nome:'), t(' {{NOME}}')), p(n('CPF:'), t(' {{CPF}}')), p(n('RG:'), t(' {{RG}}')), p(n('Nascimento:'), t(' {{NASCIMENTO}}')), p(n('Endereço:'), t(' {{ENDERECO}}')),
    p(n('1.'), t(' {{CASA}}, Casa {{NUMERO}}, de {{ENTRADA}} a {{SAIDA}}, {{NOITES}} diárias, {{HOSPEDES}} pessoas.{{REGRA_EXTRA}}')),
    p(n('2.'), t(' Total {{TOTAL}}: {{COMPOSICAO}}. Caução {{CAUCAO}}. {{PETS}}')), { t: 'li', r: [t('{{CANC1}}')] }, { t: 'li', r: [t('{{CANC2}}')] }, { t: 'li', r: [t('{{CANC3}}')] },
    p(t('Tibau do Sul/RN, {{DATA}}.')), { t: 'titulo', r: [n('ANEXO I')] }, { t: 'anexo', r: [] },
  ],
};
export const CONFIG_MODELO = { key: 'contrato_modelo', value: JSON.stringify(MODELO) };
export const HOSPEDE = { nome: 'Maria da Silva', estado_civil: 'Casado(a)', nacionalidade: 'Brasileira', cpf: '52998224725', rg: '1.234.567 SSP/PE', nascimento: '1990-02-03', endereco: 'Rua Exemplo, 1, Natal/RN', email: 'maria@exemplo.com', profissao: 'Arquiteta', telefone: '(84) 98888-7777' };
export const TK = 'A'.repeat(43);
export const contrato = (x = {}) => ({ id: 'c1', token: TK, booking_id: null, casa: 'QS39', checkin: '2026-12-10', checkout: '2026-12-14', hospedes: 8, valor_diarias: 4000, pet: '1 cachorro', forma_pagamento: 'PIX',
  total: 5350, caucao: 700, nome: 'Maria', telefone: '84988887777', status: 'aguardando', expira_em: '2026-10-26T15:00:00Z', visto_em: null, hospede: null, documento: null, assinatura: null, assinado_em: null, ...x });
export const textoDe = doc => doc.map(b => b.r.map(x => x[0]).join('')).join('\n');
