/*
 * Gerador da Ficha de Frequência ao Estágio.
 *
 * Usa o próprio PDF modelo (modelos/ficha-de-frequencia.pdf) como base: cada mês
 * do estágio vira uma cópia da página do modelo, sobre a qual são desenhados
 * o mês/ano e os bloqueios em cinza dos dias em que não há estágio.
 */

const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

// Índice = Date.getDay() (0 = domingo).
const DIAS_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

const MAX_MESES = 24;

/*
 * Geometria da tabela do modelo, em pontos, medida de cima para baixo
 * (a página tem 842 x 596 pt; o pdf-lib mede de baixo para cima, ver toY()).
 * Cada linha da grade tem 1 pt de espessura e começa na coordenada indicada.
 */
const LAYOUT = {
  pageHeight: 596,
  linha: 1,
  // Linha horizontal no topo de cada dia: índice 0 = dia 01 / dia 16; o último valor é a base do dia 31.
  rowTops: [275, 291, 307, 324, 340, 356, 373, 389, 406, 422, 438, 455, 471, 487, 504, 520, 537],
  // Faixa bloqueável de cada quinzena (horários de Manhã e Tarde, Assinatura e Horas/dia):
  // linha à esquerda (após a coluna "Dia") e borda direita da quinzena.
  bloqueio: {
    primeiraQuinzena: { x0: 93, x1: 418 },
    segundaQuinzena: { x0: 447, x1: 772 },
  },
  // Lado direito da tabela (2ª quinzena), usado para apagar dias inexistentes.
  segundaQuinzena: { x0: 418, x1: 772 },
  // Linha "Mês: ____  Ano: ____" (base do texto e centro de cada sublinhado).
  mes: { cx: 351, baseline: 216.5 },
  ano: { cx: 545, baseline: 216.5 },
};

/** Converte "AAAA-MM-DD" em Date local (sem deslocamento de fuso). */
function parseDataISO(valor) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor || "");
  if (!m) return null;
  const data = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Rejeita datas como 31/02, que o Date "corrige" para março.
  if (data.getMonth() !== Number(m[2]) - 1) return null;
  return data;
}

function diasNoMes(ano, mes) {
  return new Date(ano, mes + 1, 0).getDate();
}

/** Lista os meses (ano, mês) entre as duas datas, inclusive. */
function mesesDoPeriodo(inicio, fim) {
  const meses = [];
  let ano = inicio.getFullYear();
  let mes = inicio.getMonth();
  while (ano < fim.getFullYear() || (ano === fim.getFullYear() && mes <= fim.getMonth())) {
    meses.push({ ano, mes });
    mes += 1;
    if (mes === 12) {
      mes = 0;
      ano += 1;
    }
  }
  return meses;
}

/** Valida a entrada; devolve uma mensagem de erro ou null. */
function validarEntrada({ inicio, fim, diasSemana }) {
  if (!inicio) return "Informe uma data de início válida.";
  if (!fim) return "Informe uma data de fim válida.";
  if (fim < inicio) return "A data de fim deve ser igual ou posterior à data de início.";
  if (!diasSemana || diasSemana.length === 0) {
    return "Marque pelo menos um dia da semana em que você fará o estágio.";
  }
  if (mesesDoPeriodo(inicio, fim).length > MAX_MESES) {
    return `O período informado passa de ${MAX_MESES} meses. Confira as datas.`;
  }
  return null;
}

/**
 * Gera o PDF e devolve seus bytes (Uint8Array).
 * @param {object} PDFLib  módulo pdf-lib
 * @param {ArrayBuffer|Uint8Array} modeloBytes  PDF modelo
 * @param {{inicio: Date, fim: Date, diasSemana: number[]}} entrada
 */
async function gerarFolhaDePonto(PDFLib, modeloBytes, entrada) {
  const erro = validarEntrada(entrada);
  if (erro) throw new Error(erro);

  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const { inicio, fim, diasSemana } = entrada;
  const diasEstagio = new Set(diasSemana);

  const modelo = await PDFDocument.load(modeloBytes);
  const doc = await PDFDocument.create();
  doc.setTitle("Ficha de Frequência ao Estágio");

  const fonte = await doc.embedFont(StandardFonts.TimesRoman);
  const fonteNegrito = await doc.embedFont(StandardFonts.TimesRomanBold);

  const CINZA_FUNDO = rgb(0.9, 0.9, 0.9);
  const CINZA_TEXTO = rgb(0.62, 0.62, 0.62);
  const BRANCO = rgb(1, 1, 1);

  const toY = (yTopo) => LAYOUT.pageHeight - yTopo;
  const L = LAYOUT.linha;

  // Retângulo dado em coordenadas "de cima para baixo".
  const retangulo = (pagina, x0, y0, x1, y1, cor) => {
    pagina.drawRectangle({
      x: x0,
      y: toY(y1),
      width: x1 - x0,
      height: y1 - y0,
      color: cor,
    });
  };

  const textoCentralizado = (pagina, texto, cx, baselineTopo, font, size, cor) => {
    const largura = font.widthOfTextAtSize(texto, size);
    pagina.drawText(texto, {
      x: cx - largura / 2,
      y: toY(baselineTopo),
      size,
      font,
      color: cor,
    });
  };

  // Posição de um dia na tabela.
  const posicaoDoDia = (dia) => {
    const primeira = dia <= 15;
    const linha = primeira ? dia - 1 : dia - 16;
    return {
      quinzena: primeira ? LAYOUT.bloqueio.primeiraQuinzena : LAYOUT.bloqueio.segundaQuinzena,
      y0: LAYOUT.rowTops[linha],
      y1: LAYOUT.rowTops[linha + 1],
    };
  };

  for (const { ano, mes } of mesesDoPeriodo(inicio, fim)) {
    const [pagina] = await doc.copyPages(modelo, [0]);
    doc.addPage(pagina);

    // Mês e ano.
    textoCentralizado(pagina, MESES[mes], LAYOUT.mes.cx, LAYOUT.mes.baseline, fonteNegrito, 14, rgb(0, 0, 0));
    textoCentralizado(pagina, String(ano), LAYOUT.ano.cx, LAYOUT.ano.baseline, fonteNegrito, 14, rgb(0, 0, 0));

    const totalDias = diasNoMes(ano, mes);

    for (let dia = 1; dia <= 31; dia += 1) {
      if (dia > totalDias) {
        // Dia inexistente no mês (29–31): remove a linha da tabela.
        const { y0, y1 } = posicaoDoDia(dia);
        // Até o dia 30 a borda vertical do meio pertence também à 1ª quinzena e deve ficar.
        const x0 = dia === 31 ? LAYOUT.segundaQuinzena.x0 - 0.5 : LAYOUT.segundaQuinzena.x0 + L;
        retangulo(pagina, x0, y0 + L, LAYOUT.segundaQuinzena.x1 + L + 0.5, y1 + L + 0.5, BRANCO);
        continue;
      }

      const data = new Date(ano, mes, dia);
      const diaSemana = data.getDay();
      let texto;
      if (data < inicio) texto = "Estágio ainda não iniciado.";
      else if (data > fim) texto = "Estágio finalizado";
      else if (!diasEstagio.has(diaSemana)) texto = DIAS_SEMANA[diaSemana];
      else continue; // dia normal de estágio

      // Bloqueia horários, Assinatura e Horas/dia.
      const { quinzena, y0, y1 } = posicaoDoDia(dia);
      retangulo(pagina, quinzena.x0 + L, y0 + L, quinzena.x1, y1, CINZA_FUNDO);

      const cx = (quinzena.x0 + quinzena.x1) / 2;
      const baseline = y1 - 5; // alinhado com os números dos dias
      textoCentralizado(pagina, texto, cx, baseline, fonte, 10, CINZA_TEXTO);
    }
  }

  return doc.save();
}

function nomeDoArquivo(inicio, fim) {
  const fmt = (d) => `${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
  const a = fmt(inicio);
  const b = fmt(fim);
  return a === b ? `folha-de-ponto_${a}.pdf` : `folha-de-ponto_${a}_a_${b}.pdf`;
}

/* ---------- Interface (página folha-de-ponto.html) ---------- */

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("form-folha");
    if (!form) return;

    const campoInicio = document.getElementById("data-inicio");
    const campoFim = document.getElementById("data-fim");
    const mensagem = document.getElementById("form-mensagem");
    const botao = document.getElementById("btn-gerar");
    const textoBotao = botao.innerHTML;

    const mostrarMensagem = (texto, tipo) => {
      mensagem.textContent = texto;
      mensagem.className = `form-mensagem ${tipo}`;
      mensagem.hidden = !texto;
    };

    // A data de fim não pode ser anterior à de início.
    campoInicio.addEventListener("change", () => {
      campoFim.min = campoInicio.value;
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      mostrarMensagem("", "");

      const entrada = {
        inicio: parseDataISO(campoInicio.value),
        fim: parseDataISO(campoFim.value),
        diasSemana: [...form.querySelectorAll('input[name="dias"]:checked')].map((c) => Number(c.value)),
      };

      const erro = validarEntrada(entrada);
      if (erro) {
        mostrarMensagem(erro, "erro");
        return;
      }

      botao.disabled = true;
      botao.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Gerando...';

      try {
        const resposta = await fetch("modelos/ficha-de-frequencia.pdf");
        if (!resposta.ok) throw new Error("Não foi possível carregar o modelo da ficha.");
        const bytes = await gerarFolhaDePonto(window.PDFLib, await resposta.arrayBuffer(), entrada);

        const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = nomeDoArquivo(entrada.inicio, entrada.fim);
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);

        const paginas = mesesDoPeriodo(entrada.inicio, entrada.fim).length;
        mostrarMensagem(
          `Folha de ponto gerada com ${paginas} ${paginas === 1 ? "página" : "páginas"} (uma por mês). Verifique seus downloads.`,
          "sucesso"
        );
      } catch (e) {
        console.error(e);
        mostrarMensagem(e.message || "Ocorreu um erro ao gerar a folha de ponto.", "erro");
      } finally {
        botao.disabled = false;
        botao.innerHTML = textoBotao;
      }
    });
  });
}

if (typeof module !== "undefined") {
  module.exports = { gerarFolhaDePonto, parseDataISO, validarEntrada, mesesDoPeriodo, nomeDoArquivo };
}
