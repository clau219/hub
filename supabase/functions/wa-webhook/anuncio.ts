// Quem chega pelo anúncio (patrocinado): a frase pronta cita só a casa anunciada, mas o cliente pode gostar mais de outra.
// A casa da frase pronta não conta como escolha dele, e a primeira resposta apresenta as três, com o que está livre.
const SITE = 'https://clau219.github.io/casas-pipa/';
const DESTAQUE: Record<string, string> = {
  QS40: 'Churrasqueira e varanda ao lado da piscina',
  QS50: 'Varanda gourmet e deck de madeira',
  QS39: 'Duas piscinas e suíte com cama king',
};
const ORDEM = ['QS40', 'QS50', 'QS39'];
// "Olá! Quero a Casa Azul em janeiro. Datas: ___ Somos ___ pessoas." (só o modelo do anúncio; quem escreve por conta própria escolheu mesmo)
const MODELO = /quero a casa \S+ ((?:em|no|na) [^.\n]+\.\s*datas:)/i;
export const semCasaDoAnuncio = (t: string) => String(t || '').replace(MODELO, 'Vi o anúncio e quero conhecer as casas de vocês $1');
export const frasePronta = (t: string) => MODELO.test(t || '') || /\bvi o an[uú]ncio\b/i.test(t || '');

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const moeda = (v: number) => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
const lista = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l.at(-1)}` : l[0] || '');
const trecho = (l: any) => l.aberto ? `a partir de ${dm(l.de)}` : l.de.slice(0, 7) === l.ate.slice(0, 7) ? `${l.de.slice(8, 10)} a ${dm(l.ate)}` : `${dm(l.de)} a ${dm(l.ate)}`;

// ag = agenda (agendaDoMes ou proximasLivres); null = calendário ou tabela fora do ar: apresenta sem datas nem preço
export function textoTresCasas(casas: { id: string; nome: string }[], ag: any, { mes, hospedes }: { mes?: string | null; hospedes?: number | null }): string {
  const ordem = [...casas].sort((a, b) => ORDEM.indexOf(a.id) - ORDEM.indexOf(b.id));
  const blocos = ordem.map(c => {
    const a = ag?.casas.find((x: any) => x.id === c.id);
    const l = [`*${c.nome}*${a?.max ? ` (até ${a.max} pessoas)` : ''}`];
    if (DESTAQUE[c.id]) l.push(DESTAQUE[c.id]);
    if (a && !a.cabe) l.push(`Não comporta ${hospedes} pessoas`);
    else if (a && !a.livres.length) l.push(mes ? `Já ocupada em ${mes}` : 'Sem datas livres nos próximos meses');
    else if (a) {
      l.push(`Livre: ${lista(a.livres.map(trecho))}`);
      const ate = a.inclui && a.max && a.inclui < a.max ? ` (até ${a.inclui} pessoas)` : '';
      if (a.min != null) l.push((a.min === a.maxDiaria ? `Diária de ${moeda(a.min)}` : `Diárias de ${moeda(a.min)} a ${moeda(a.maxDiaria)}`) + ate);
    }
    return l.join('\n');
  });
  const abre = `Que bom ter você aqui 🌴\nTemos ${casas.length} casas no Condomínio Pipa Natureza, em Pipa, todas com 3 suítes e piscina.${ag ? (mes ? ` Em ${mes}:` : ' Estas são as próximas datas livres:') : ''}`;
  const ninguemCabe = !!hospedes && !!ag && ag.casas.every((c: any) => !c.cabe);
  const quando = mes ? 'Quais dias vocês querem' : 'Para quando vocês querem';
  const fim = ninguemCabe ? `Para ${hospedes} pessoas, dá para dividir o grupo em mais de uma casa. ${quando}?`
    : `${quando}${hospedes ? '' : ' e quantas pessoas vão'}? Já te digo o valor total.`;
  return `${abre}\n\n${blocos.join('\n\n')}\n\nFotos das casas: ${SITE}\n\n${fim}`;
}
