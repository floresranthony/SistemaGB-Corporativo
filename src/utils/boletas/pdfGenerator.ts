import { jsPDF } from "jspdf";
import JSZip from "jszip";
import { construirNombreArchivoPlame, sanitizarNombreCarpeta } from "./constants";
import type { LineaConceptoBoleta, SnapshotBoletaR08 } from "./types";

export interface FirmaImagenCargada {
  dataUrl: string;
  format: "PNG" | "JPEG" | "WEBP";
  widthPx?: number;
  heightPx?: number;
}

const PAGE_W = 297;
const PAGE_H = 210;
const MARGIN_X = 9;
const CENTER_GAP = 10;
const COPY_W = (PAGE_W - MARGIN_X * 2 - CENTER_GAP) / 2; // 134.5 mm
const LEFT_X = MARGIN_X;
const RIGHT_X = MARGIN_X + COPY_W + CENTER_GAP;

const BLUE_HEADER: [number, number, number] = [198, 217, 236]; // #C6D9EC
const BLUE_SUB: [number, number, number] = [217, 229, 243]; // #D9E5F3
const BORDER_COLOR: [number, number, number] = [45, 55, 72];
const TEXT_DARK: [number, number, number] = [17, 24, 39];

function fmtMonto(n: number): string {
  return Number(n || 0).toFixed(2);
}

interface ItemTablaConcepto {
  tipo: "SUBHEADER" | "LINEA" | "NETO";
  texto?: string;
  linea?: LineaConceptoBoleta;
  neto?: number;
}

function construirItemsTablaConceptos(snap: SnapshotBoletaR08): ItemTablaConcepto[] {
  const ingresos = snap.lineas.filter((l) => l.seccion === "INGRESO");
  const descuentos = snap.lineas.filter((l) => l.seccion === "DESCUENTO");
  const aportesTrab = snap.lineas.filter((l) => l.seccion === "APORTE_TRABAJADOR");

  const items: ItemTablaConcepto[] = [];
  items.push({ tipo: "SUBHEADER", texto: "Ingresos" });
  for (const l of ingresos) items.push({ tipo: "LINEA", linea: l });

  if (descuentos.length > 0) {
    items.push({ tipo: "SUBHEADER", texto: "Descuentos" });
    for (const l of descuentos) items.push({ tipo: "LINEA", linea: l });
  }

  if (aportesTrab.length > 0) {
    items.push({ tipo: "SUBHEADER", texto: "Aportes del Trabajador" });
    for (const l of aportesTrab) items.push({ tipo: "LINEA", linea: l });
  }

  items.push({ tipo: "NETO", neto: snap.totales.neto_boleta });
  return items;
}

function drawCellRect(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  fill?: [number, number, number]
) {
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.2);
  if (fill) {
    doc.setFillColor(...fill);
    doc.rect(x, y, w, h, "FD");
  } else {
    doc.rect(x, y, w, h, "S");
  }
}

function drawTextCentered(
  doc: jsPDF,
  text: string | string[],
  x: number,
  y: number,
  w: number,
  h: number,
  fontSize: number,
  bold = false
) {
  doc.setFont("helvetica", bold ? "bold" : "normal");
  doc.setFontSize(fontSize);
  doc.setTextColor(...TEXT_DARK);
  const lines = Array.isArray(text) ? text : [text];
  const lineH = fontSize * 0.39;
  const totalH = lines.length * lineH;
  const startY = y + (h - totalH) / 2 + lineH * 0.78;
  lines.forEach((ln, idx) => {
    doc.text(ln, x + w / 2, startY + idx * lineH, { align: "center" });
  });
}

function drawTextLeft(
  doc: jsPDF,
  text: string | string[],
  x: number,
  y: number,
  h: number,
  fontSize: number,
  bold = false,
  padX = 1.2
) {
  doc.setFont("helvetica", bold ? "bold" : "normal");
  doc.setFontSize(fontSize);
  doc.setTextColor(...TEXT_DARK);
  const lines = Array.isArray(text) ? text : [text];
  const lineH = fontSize * 0.39;
  const totalH = lines.length * lineH;
  const startY = y + (h - totalH) / 2 + lineH * 0.78;
  lines.forEach((ln, idx) => {
    doc.text(ln, x + padX, startY + idx * lineH);
  });
}

function drawCabeceraYEmpleador(
  doc: jsPDF,
  x: number,
  snap: SnapshotBoletaR08,
  esContinuacion: boolean
): number {
  let y = 10.5;

  // Título R08 + Fecha/Hora reales (sin atribución a SUNAT ni PDT PLAME)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(...TEXT_DARK);
  doc.text(
    esContinuacion
      ? "R08: Trabajador – Datos de boleta de pago (Continuación)"
      : "R08: Trabajador – Datos de boleta de pago",
    x,
    y
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.text("(Contiene datos mínimos de una Boleta de Pago)", x, y + 3.4);

  // Fecha y hora reales alineadas a la derecha de cada ejemplar
  doc.setFontSize(6.8);
  doc.text(snap.fecha_generacion_str, x + COPY_W, y, { align: "right" });
  doc.text(snap.hora_generacion_str, x + COPY_W, y + 3.4, { align: "right" });

  y += 6.8;

  // Caja Empleador (banda azul-celeste)
  const boxH = esContinuacion ? 11.5 : 15.5;
  drawCellRect(doc, x, y, COPY_W, boxH, BLUE_HEADER);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(...TEXT_DARK);
  doc.text(`RUC : ${snap.empresa.ruc}`, x + 1.5, y + 3.3);
  doc.text(`Empleador : ${snap.empresa.razon_social}`, x + 1.5, y + 6.9);
  doc.text(`Periodo : ${snap.periodo_str}`, x + 1.5, y + 10.5);

  if (!esContinuacion) {
    // Número de Orden vacío si no existe (sin texto PDT Planilla Electrónica)
    doc.text(
      `Número de Orden : ${snap.numero_orden || ""}`,
      x + 1.5,
      y + 14.1
    );
  } else {
    doc.setFont("helvetica", "bold");
    doc.text(
      `Trabajador: ${snap.trabajador.tipo_documento} ${snap.trabajador.numero_documento} - ${snap.trabajador.nombre_completo}`,
      x + 48,
      y + 10.5
    );
  }

  return y + boxH + 2.5;
}

function drawBloqueTrabajador(
  doc: jsPDF,
  x: number,
  yStart: number,
  snap: SnapshotBoletaR08
): number {
  let y = yStart;
  const t = snap.trabajador;
  const a = snap.asistencia;

  // --- FILA 1: Documento de Identidad (Tipo | Número) | Nombre y Apellidos | Situación ---
  const wTipo = 13.5;
  const wNum = 21.5;
  const wDoc = wTipo + wNum; // 35
  const wNom = 64.5;
  const wSit = COPY_W - wDoc - wNom; // 35

  // Headers (2 niveles para Documento de Identidad)
  drawCellRect(doc, x, y, wDoc, 4.2, BLUE_HEADER);
  drawTextCentered(doc, "Documento de Identidad", x, y, wDoc, 4.2, 6.2, false);
  drawCellRect(doc, x, y + 4.2, wTipo, 4.2, BLUE_HEADER);
  drawTextCentered(doc, "Tipo", x, y + 4.2, wTipo, 4.2, 6.2, false);
  drawCellRect(doc, x + wTipo, y + 4.2, wNum, 4.2, BLUE_HEADER);
  drawTextCentered(doc, "Número", x + wTipo, y + 4.2, wNum, 4.2, 6.2, false);

  drawCellRect(doc, x + wDoc, y, wNom, 8.4, BLUE_HEADER);
  drawTextCentered(doc, "Nombre y Apellidos", x + wDoc, y, wNom, 8.4, 6.5, false);

  drawCellRect(doc, x + wDoc + wNom, y, wSit, 8.4, BLUE_HEADER);
  drawTextCentered(doc, "Situación", x + wDoc + wNom, y, wSit, 8.4, 6.5, false);
  y += 8.4;

  // Values Fila 1
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  const nomLines = doc.splitTextToSize(t.nombre_completo, wNom - 2.4) as string[];
  const sitLines = doc.splitTextToSize(t.situacion, wSit - 2) as string[];
  const r1H = Math.max(4.6, Math.max(nomLines.length, sitLines.length) * 3.1 + 1.4);

  drawCellRect(doc, x, y, wTipo, r1H);
  drawTextCentered(doc, t.tipo_documento, x, y, wTipo, r1H, 6.4);
  drawCellRect(doc, x + wTipo, y, wNum, r1H);
  drawTextCentered(doc, t.numero_documento, x + wTipo, y, wNum, r1H, 6.4);
  drawCellRect(doc, x + wDoc, y, wNom, r1H);
  drawTextCentered(doc, nomLines, x + wDoc, y, wNom, r1H, 6.4);
  drawCellRect(doc, x + wDoc + wNom, y, wSit, r1H);
  drawTextCentered(doc, sitLines, x + wDoc + wNom, y, wSit, r1H, 6.2);
  y += r1H;

  // --- FILA 2: Fecha de Ingreso | Tipo de Trabajador | Régimen Pensionario | CUSPP ---
  const wFec = 26;
  const wTipTrab = 31;
  const wReg = 42.5;
  const wCuspp = COPY_W - wFec - wTipTrab - wReg; // 35

  drawCellRect(doc, x, y, wFec, 4.4, BLUE_HEADER);
  drawTextCentered(doc, "Fecha de Ingreso", x, y, wFec, 4.4, 6.3);
  drawCellRect(doc, x + wFec, y, wTipTrab, 4.4, BLUE_HEADER);
  drawTextCentered(doc, "Tipo de Trabajador", x + wFec, y, wTipTrab, 4.4, 6.3);
  drawCellRect(doc, x + wFec + wTipTrab, y, wReg, 4.4, BLUE_HEADER);
  drawTextCentered(doc, "Régimen Pensionario", x + wFec + wTipTrab, y, wReg, 4.4, 6.3);
  drawCellRect(doc, x + wFec + wTipTrab + wReg, y, wCuspp, 4.4, BLUE_HEADER);
  drawTextCentered(doc, "CUSPP", x + wFec + wTipTrab + wReg, y, wCuspp, 4.4, 6.3);
  y += 4.4;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.2);
  const regLines = doc.splitTextToSize(t.regimen_pensionario || "-", wReg - 2) as string[];
  const tipTrabLines = doc.splitTextToSize(t.tipo_trabajador || "-", wTipTrab - 2) as string[];
  const r2H = Math.max(4.6, Math.max(regLines.length, tipTrabLines.length) * 3.0 + 1.4);

  drawCellRect(doc, x, y, wFec, r2H);
  drawTextCentered(doc, t.fecha_ingreso_str || "", x, y, wFec, r2H, 6.3);
  drawCellRect(doc, x + wFec, y, wTipTrab, r2H);
  drawTextCentered(doc, tipTrabLines, x + wFec, y, wTipTrab, r2H, 6.2);
  drawCellRect(doc, x + wFec + wTipTrab, y, wReg, r2H);
  drawTextCentered(doc, regLines, x + wFec + wTipTrab, y, wReg, r2H, 6.1);
  drawCellRect(doc, x + wFec + wTipTrab + wReg, y, wCuspp, r2H);
  drawTextCentered(doc, t.cuspp || "", x + wFec + wTipTrab + wReg, y, wCuspp, r2H, 6.3);
  y += r2H;

  // --- FILA 3: Días | Condición | Jornada Ordinaria | Sobretiempo ---
  const wDL = 14;
  const wDNL = 16;
  const wDS = 16;
  const wCond = 18.5;
  const wJH = 18.5;
  const wJM = 16.5;
  const wSH = 18.5;
  const wSM = COPY_W - (wDL + wDNL + wDS + wCond + wJH + wJM + wSH); // 16.5

  const h3Top = 4.2;
  const h3Bot = 4.4;
  const h3Tot = h3Top + h3Bot;

  drawCellRect(doc, x, y, wDL, h3Tot, BLUE_HEADER);
  drawTextCentered(doc, ["Días", "Laborados"], x, y, wDL, h3Tot, 6.0);
  drawCellRect(doc, x + wDL, y, wDNL, h3Tot, BLUE_HEADER);
  drawTextCentered(doc, ["Días No", "Laborados"], x + wDL, y, wDNL, h3Tot, 6.0);
  drawCellRect(doc, x + wDL + wDNL, y, wDS, h3Tot, BLUE_HEADER);
  drawTextCentered(doc, ["Días", "subsidiados"], x + wDL + wDNL, y, wDS, h3Tot, 6.0);
  drawCellRect(doc, x + wDL + wDNL + wDS, y, wCond, h3Tot, BLUE_HEADER);
  drawTextCentered(doc, "Condición", x + wDL + wDNL + wDS, y, wCond, h3Tot, 6.1);

  const xJ = x + wDL + wDNL + wDS + wCond;
  drawCellRect(doc, xJ, y, wJH + wJM, h3Top, BLUE_HEADER);
  drawTextCentered(doc, "Jornada Ordinaria", xJ, y, wJH + wJM, h3Top, 6.1);
  drawCellRect(doc, xJ, y + h3Top, wJH, h3Bot, BLUE_HEADER);
  drawTextCentered(doc, "Total Horas", xJ, y + h3Top, wJH, h3Bot, 5.9);
  drawCellRect(doc, xJ + wJH, y + h3Top, wJM, h3Bot, BLUE_HEADER);
  drawTextCentered(doc, "Minutos", xJ + wJH, y + h3Top, wJM, h3Bot, 5.9);

  const xS = xJ + wJH + wJM;
  drawCellRect(doc, xS, y, wSH + wSM, h3Top, BLUE_HEADER);
  drawTextCentered(doc, "Sobretiempo", xS, y, wSH + wSM, h3Top, 6.1);
  drawCellRect(doc, xS, y + h3Top, wSH, h3Bot, BLUE_HEADER);
  drawTextCentered(doc, "Total Horas", xS, y + h3Top, wSH, h3Bot, 5.9);
  drawCellRect(doc, xS + wSH, y + h3Top, wSM, h3Bot, BLUE_HEADER);
  drawTextCentered(doc, "Minutos", xS + wSH, y + h3Top, wSM, h3Bot, 5.9);
  y += h3Tot;

  // Values Fila 3 (Sobretiempo siempre en blanco)
  const r3H = 4.6;
  drawCellRect(doc, x, y, wDL, r3H);
  drawTextCentered(doc, String(a.dias_laborados), x, y, wDL, r3H, 6.4);
  drawCellRect(doc, x + wDL, y, wDNL, r3H);
  drawTextCentered(
    doc,
    a.dias_no_laborados > 0 ? String(a.dias_no_laborados) : "",
    x + wDL,
    y,
    wDNL,
    r3H,
    6.4
  );
  drawCellRect(doc, x + wDL + wDNL, y, wDS, r3H);
  drawTextCentered(doc, String(a.dias_subsidiados), x + wDL + wDNL, y, wDS, r3H, 6.4);
  drawCellRect(doc, x + wDL + wDNL + wDS, y, wCond, r3H);
  drawTextCentered(doc, t.condicion_domicilio, x + wDL + wDNL + wDS, y, wCond, r3H, 6.0);

  drawCellRect(doc, xJ, y, wJH, r3H);
  drawTextCentered(doc, String(a.jornada_horas), xJ, y, wJH, r3H, 6.4);
  drawCellRect(doc, xJ + wJH, y, wJM, r3H);
  drawTextCentered(
    doc,
    a.jornada_minutos > 0 ? String(a.jornada_minutos) : "",
    xJ + wJH,
    y,
    wJM,
    r3H,
    6.4
  );

  drawCellRect(doc, xS, y, wSH, r3H);
  drawCellRect(doc, xS + wSH, y, wSM, r3H);
  y += r3H;

  // --- FILA 4: Motivo de Suspensión de Labores | Otros empleadores de 5ta ---
  const wSTip = 15;
  const wSMot = 68;
  const wSDias = 16.5;
  const wSuspTot = wSTip + wSMot + wSDias; // 99.5
  const wOtros = COPY_W - wSuspTot; // 35

  drawCellRect(doc, x, y, wSuspTot, 4.2, BLUE_HEADER);
  drawTextCentered(doc, "Motivo de Suspensión de Labores", x, y, wSuspTot, 4.2, 6.2);
  drawCellRect(doc, x, y + 4.2, wSTip, 4.2, BLUE_HEADER);
  drawTextCentered(doc, "Tipo", x, y + 4.2, wSTip, 4.2, 6.2);
  drawCellRect(doc, x + wSTip, y + 4.2, wSMot, 4.2, BLUE_HEADER);
  drawTextCentered(doc, "Motivo", x + wSTip, y + 4.2, wSMot, 4.2, 6.2);
  drawCellRect(doc, x + wSTip + wSMot, y + 4.2, wSDias, 4.2, BLUE_HEADER);
  drawTextCentered(doc, "N.º Días", x + wSTip + wSMot, y + 4.2, wSDias, 4.2, 6.2);

  drawCellRect(doc, x + wSuspTot, y, wOtros, 8.4, BLUE_HEADER);
  drawTextCentered(
    doc,
    ["Otros empleadores por", "Rentas de 5ta categoría"],
    x + wSuspTot,
    y,
    wOtros,
    8.4,
    5.9
  );
  y += 8.4;

  const susps = a.suspensiones.length > 0 ? a.suspensiones : [{ tipo: "", motivo: "", dias: 0 }];
  const suspRowHeights: number[] = [];
  const suspLinesArr: string[][] = [];

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.0);
  for (const s of susps) {
    const ml = s.motivo ? (doc.splitTextToSize(s.motivo, wSMot - 2.4) as string[]) : [""];
    suspLinesArr.push(ml);
    suspRowHeights.push(Math.max(4.4, ml.length * 2.8 + 1.4));
  }
  const totalSuspH = suspRowHeights.reduce((acc, h) => acc + h, 0);

  let ySusp = y;
  susps.forEach((s, idx) => {
    const rh = suspRowHeights[idx];
    drawCellRect(doc, x, ySusp, wSTip, rh);
    drawTextCentered(doc, s.tipo, x, ySusp, wSTip, rh, 6.1);
    drawCellRect(doc, x + wSTip, ySusp, wSMot, rh);
    drawTextLeft(doc, suspLinesArr[idx], x + wSTip, ySusp, rh, 5.9);
    drawCellRect(doc, x + wSTip + wSMot, ySusp, wSDias, rh);
    drawTextCentered(doc, s.dias > 0 ? String(s.dias) : "", x + wSTip + wSMot, ySusp, wSDias, rh, 6.1);
    ySusp += rh;
  });

  drawCellRect(doc, x + wSuspTot, y, wOtros, totalSuspH);
  drawTextCentered(doc, t.otros_empleadores_quinta, x + wSuspTot, y, wOtros, totalSuspH, 6.3);

  return y + totalSuspH + 2.0;
}

function medirAlturaItemConcepto(doc: jsPDF, item: ItemTablaConcepto, wConcepto: number): number {
  if (item.tipo === "SUBHEADER") return 3.8;
  if (item.tipo === "NETO") return 4.3;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.1);
  const lines = doc.splitTextToSize(item.linea?.concepto || "", wConcepto - 2.4) as string[];
  return Math.max(3.6, lines.length * 2.65 + 0.95);
}

function drawBloqueConceptosRango(
  doc: jsPDF,
  x: number,
  yStart: number,
  items: ItemTablaConcepto[]
): number {
  const wCod = 15;
  const wIng = 17.5;
  const wDesc = 17.5;
  const wNeto = 16.5;
  const wConc = COPY_W - wCod - wIng - wDesc - wNeto; // 68 mm

  let y = yStart;

  // Cabecera tabla conceptos
  const hHead = 4.4;
  drawCellRect(doc, x, y, wCod, hHead, BLUE_HEADER);
  drawTextCentered(doc, "Código", x, y, wCod, hHead, 6.2);
  drawCellRect(doc, x + wCod, y, wConc, hHead, BLUE_HEADER);
  drawTextCentered(doc, "Conceptos", x + wCod, y, wConc, hHead, 6.2);
  drawCellRect(doc, x + wCod + wConc, y, wIng, hHead, BLUE_HEADER);
  drawTextCentered(doc, "Ingresos S/.", x + wCod + wConc, y, wIng, hHead, 6.0);
  drawCellRect(doc, x + wCod + wConc + wIng, y, wDesc, hHead, BLUE_HEADER);
  drawTextCentered(doc, "Descuentos S/.", x + wCod + wConc + wIng, y, wDesc, hHead, 6.0);
  drawCellRect(doc, x + wCod + wConc + wIng + wDesc, y, wNeto, hHead, BLUE_HEADER);
  drawTextCentered(doc, "Neto S/.", x + wCod + wConc + wIng + wDesc, y, wNeto, hHead, 6.0);
  y += hHead;

  const yBodyStart = y;

  for (const item of items) {
    const rh = medirAlturaItemConcepto(doc, item, wConc);
    if (item.tipo === "SUBHEADER") {
      doc.setFillColor(...BLUE_SUB);
      doc.rect(x, y, COPY_W, rh, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.2);
      doc.setTextColor(...TEXT_DARK);
      doc.text(item.texto || "", x + 1.2, y + rh * 0.72);
    } else if (item.tipo === "LINEA" && item.linea) {
      const l = item.linea;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.1);
      doc.setTextColor(...TEXT_DARK);
      const lines = doc.splitTextToSize(l.concepto, wConc - 2.4) as string[];
      drawTextCentered(doc, l.codigo, x, y, wCod, rh, 6.1);
      drawTextLeft(doc, lines, x + wCod, y, rh, 6.0);

      const montoStr = fmtMonto(l.importe);
      const yTxt = y + rh / 2 + 1.0;
      if (l.seccion === "INGRESO") {
        doc.text(montoStr, x + wCod + wConc + wIng - 1.2, yTxt, { align: "right" });
      } else {
        doc.text(montoStr, x + wCod + wConc + wIng + wDesc - 1.2, yTxt, {
          align: "right",
        });
      }
    } else if (item.tipo === "NETO") {
      drawCellRect(doc, x, y, COPY_W, rh, BLUE_HEADER);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.6);
      doc.setTextColor(...TEXT_DARK);
      doc.text("Neto a Pagar", x + 1.2, y + rh * 0.72);
      doc.text(fmtMonto(item.neto ?? 0), x + COPY_W - 1.2, y + rh * 0.72, {
        align: "right",
      });
    }
    y += rh;
  }

  // Borde exterior envolvente del cuerpo de conceptos
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.2);
  doc.rect(x, yBodyStart, COPY_W, y - yBodyStart, "S");

  return y + 2.2;
}

function drawBloqueEmpleadorYFirma(
  doc: jsPDF,
  x: number,
  yStart: number,
  snap: SnapshotBoletaR08,
  firmaImg?: FirmaImagenCargada | null
): number {
  const aportesEmp = snap.lineas.filter((l) => l.seccion === "APORTE_EMPLEADOR");
  let y = yStart;

  const hHead = 4.2;
  drawCellRect(doc, x, y, COPY_W, hHead, BLUE_HEADER);
  drawTextLeft(doc, "Aportes de Empleador", x, y, hHead, 6.4, true, 1.4);
  y += hHead;

  const wCod = 15;
  const wMonto = 20;
  const wConc = COPY_W - wCod - wMonto;
  const yBodyStart = y;

  for (const l of aportesEmp) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.1);
    const lines = doc.splitTextToSize(l.concepto, wConc - 2.4) as string[];
    const rh = Math.max(3.6, lines.length * 2.65 + 0.95);
    drawTextCentered(doc, l.codigo, x, y, wCod, rh, 6.1);
    drawTextLeft(doc, lines, x + wCod, y, rh, 6.0);
    doc.text(fmtMonto(l.importe), x + COPY_W - 1.2, y + rh / 2 + 1.0, {
      align: "right",
    });
    y += rh;
  }

  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.2);
  doc.rect(x, yBodyStart, COPY_W, Math.max(4, y - yBodyStart), "S");
  y += 2.8;

  // Espacio reservado para firma autorizada de la empresa
  const firmaBoxW = 44;
  const firmaBoxH = 18;
  if (firmaImg?.dataUrl) {
    let drawW = firmaBoxW;
    let drawH = firmaBoxH;
    if (firmaImg.widthPx && firmaImg.heightPx && firmaImg.heightPx > 0) {
      const ratio = firmaImg.widthPx / firmaImg.heightPx;
      if (ratio > firmaBoxW / firmaBoxH) {
        drawW = firmaBoxW;
        drawH = firmaBoxW / ratio;
      } else {
        drawH = firmaBoxH;
        drawW = firmaBoxH * ratio;
      }
    }
    try {
      doc.addImage(firmaImg.dataUrl, firmaImg.format, x + 2, y, drawW, drawH);
    } catch {
      // Fallback silencioso a línea de firma si el formato de imagen falla
      drawFallbackFirma(doc, x + 2, y + 12, snap);
    }
  } else {
    drawFallbackFirma(doc, x + 2, y + 12, snap);
  }

  return y + firmaBoxH + 2;
}

function drawFallbackFirma(
  doc: jsPDF,
  x: number,
  y: number,
  snap: SnapshotBoletaR08
) {
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.25);
  doc.line(x, y, x + 44, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.2);
  doc.setTextColor(...TEXT_DARK);
  doc.text(
    snap.firma.firmante_nombre || snap.empresa.razon_social,
    x + 22,
    y + 3.2,
    { align: "center" }
  );
  if (snap.firma.firmante_cargo) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.8);
    doc.text(snap.firma.firmante_cargo, x + 22, y + 6.0, { align: "center" });
  }
}

function drawPageNumber(doc: jsPDF, pagina: number, totalPaginas: number) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(...TEXT_DARK);
  const label =
    totalPaginas > 1 ? `Página: ${pagina} de ${totalPaginas}` : `Página: ${pagina}`;
  doc.text(label, PAGE_W - MARGIN_X, 7.5, { align: "right" });
}

export function renderBoletaEnDocumento(
  doc: jsPDF,
  snap: SnapshotBoletaR08,
  firmaImg?: FirmaImagenCargada | null,
  esPrimeraBoleta = true
): void {
  if (!esPrimeraBoleta) {
    doc.addPage("a4", "landscape");
  }

  const wConc = COPY_W - (15 + 17.5 + 17.5 + 16.5);
  const todosItems = construirItemsTablaConceptos(snap);
  const aportesEmpCount = snap.lineas.filter(
    (l) => l.seccion === "APORTE_EMPLEADOR"
  ).length;
  const alturaBloqueFinal = 4.2 + Math.max(1, aportesEmpCount) * 3.7 + 22.5; // aportes + firma

  // Medir cuánto espacio deja la cabecera + bloque trabajador en página 1
  const yStartP1 = 10.5 + 6.8 + 15.5 + 2.5;
  const estSusp = Math.max(1, snap.asistencia.suspensiones.length) * 4.4;
  const yTrasTrabP1 = yStartP1 + 8.4 + 4.8 + 4.4 + 4.8 + 8.6 + 4.6 + 8.4 + estSusp + 2.4;

  const yMaxSinBloqueFinal = PAGE_H - 8;
  const yMaxConBloqueFinal = PAGE_H - 5 - alturaBloqueFinal;

  // Particionar ítems por página para mantener ambos ejemplares sincronizados
  const paginas: Array<{
    items: ItemTablaConcepto[];
    incluirBloqueFinal: boolean;
  }> = [];

  let cursor = 0;
  let pageIdx = 0;

  while (cursor < todosItems.length) {
    const yBase = pageIdx === 0 ? yTrasTrabP1 + 4.4 : 10.5 + 6.8 + 11.5 + 2.5 + 4.4;
    let yActual = yBase;
    const chunk: ItemTablaConcepto[] = [];

    while (cursor < todosItems.length) {
      const hItem = medirAlturaItemConcepto(doc, todosItems[cursor], wConc);
      const esUltimo = cursor === todosItems.length - 1;
      const limite = esUltimo ? yMaxConBloqueFinal : yMaxSinBloqueFinal;

      if (chunk.length > 0 && yActual + hItem > limite) {
        break;
      }
      chunk.push(todosItems[cursor]);
      yActual += hItem;
      cursor++;
    }

    const esUltimaPagItems = cursor >= todosItems.length;
    const cabeBloqueFinal = esUltimaPagItems && yActual + 2.2 <= yMaxConBloqueFinal;

    paginas.push({
      items: chunk,
      incluirBloqueFinal: cabeBloqueFinal,
    });

    if (esUltimaPagItems && !cabeBloqueFinal) {
      paginas.push({
        items: [],
        incluirBloqueFinal: true,
      });
    }
    pageIdx++;
  }

  const totalPaginas = paginas.length;

  paginas.forEach((pag, idx) => {
    if (idx > 0) {
      doc.addPage("a4", "landscape");
    }
    drawPageNumber(doc, idx + 1, totalPaginas);

    // Dibujar ejemplar izquierdo y ejemplar derecho idénticos
    for (const copyX of [LEFT_X, RIGHT_X]) {
      let y = drawCabeceraYEmpleador(doc, copyX, snap, idx > 0);
      if (idx === 0) {
        y = drawBloqueTrabajador(doc, copyX, y, snap);
      }
      if (pag.items.length > 0) {
        y = drawBloqueConceptosRango(doc, copyX, y, pag.items);
      }
      if (pag.incluirBloqueFinal) {
        drawBloqueEmpleadorYFirma(doc, copyX, y, snap, firmaImg);
      }
    }
  });
}

export function generarPdfBoletaIndividual(
  snap: SnapshotBoletaR08,
  firmaImg?: FirmaImagenCargada | null
): jsPDF {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
    compress: true,
  });
  renderBoletaEnDocumento(doc, snap, firmaImg, true);
  return doc;
}

export function generarPdfConsolidado(
  snapshots: SnapshotBoletaR08[],
  firmasPorStoragePath: Map<string, FirmaImagenCargada>
): jsPDF {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
    compress: true,
  });
  snapshots.forEach((snap, idx) => {
    const firmaImg = snap.firma.storage_path
      ? firmasPorStoragePath.get(snap.firma.storage_path) ?? null
      : null;
    renderBoletaEnDocumento(doc, snap, firmaImg, idx === 0);
  });
  return doc;
}

export async function generarZipBoletasPlame(
  snapshots: SnapshotBoletaR08[],
  firmasPorStoragePath: Map<string, FirmaImagenCargada>,
  onProgress?: (procesadas: number, total: number) => void
): Promise<Blob> {
  const zip = new JSZip();

  for (let i = 0; i < snapshots.length; i++) {
    const snap = snapshots[i];
    const firmaImg = snap.firma.storage_path
      ? firmasPorStoragePath.get(snap.firma.storage_path) ?? null
      : null;

    const pdf = generarPdfBoletaIndividual(snap, firmaImg);
    const pdfArrayBuffer = pdf.output("arraybuffer");

    const carpetaMes = `${snap.periodo_anio}-${String(snap.periodo_mes).padStart(2, "0")}`;
    const carpetaEmp = `${snap.empresa.ruc}_${sanitizarNombreCarpeta(snap.empresa.razon_social)}`;
    const nombreArchivo =
      snap.nombre_archivo_plame ||
      construirNombreArchivoPlame({
        ruc: snap.empresa.ruc,
        anio: snap.periodo_anio,
        mes: snap.periodo_mes,
        codigoDocumentoSunat: snap.trabajador.codigo_documento_sunat,
        numeroDocumento: snap.trabajador.numero_documento,
        version: snap.version,
        esVigente: true,
      });

    zip.file(`${carpetaMes}/${carpetaEmp}/${nombreArchivo}`, pdfArrayBuffer);
    if (onProgress) onProgress(i + 1, snapshots.length);
  }

  return zip.generateAsync({ type: "blob" });
}
