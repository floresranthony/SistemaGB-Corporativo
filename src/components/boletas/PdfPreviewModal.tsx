import React, { useEffect, useState } from "react";
import { Download, FileText, History, Printer, X } from "lucide-react";
import {
  generarPdfBoletaIndividual,
  type FirmaImagenCargada,
} from "../../utils/boletas/pdfGenerator";
import { construirNombreArchivoPlame } from "../../utils/boletas/constants";
import type { BoletaEmisionDbRow } from "../../utils/boletas/boletasService";
import type { SnapshotBoletaR08 } from "../../utils/boletas/types";

interface Props {
  open: boolean;
  onClose: () => void;
  snapshotActual: SnapshotBoletaR08 | null;
  versionesHistoricas?: BoletaEmisionDbRow[];
  firmaImg?: FirmaImagenCargada | null;
  esBorrador?: boolean;
}

export function PdfPreviewModal({
  open,
  onClose,
  snapshotActual,
  versionesHistoricas = [],
  firmaImg,
  esBorrador = false,
}: Props) {
  const [selectedVersionId, setSelectedVersionId] = useState<number | "borrador">(
    "borrador"
  );
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (versionesHistoricas.length > 0 && !esBorrador) {
      const vig = versionesHistoricas.find((v) => v.es_vigente) || versionesHistoricas[0];
      setSelectedVersionId(vig.id);
    } else {
      setSelectedVersionId("borrador");
    }
  }, [open, versionesHistoricas, esBorrador]);

  const emisionSeleccionada =
    selectedVersionId !== "borrador"
      ? versionesHistoricas.find((v) => v.id === selectedVersionId) || null
      : null;

  const snapActivo: SnapshotBoletaR08 | null =
    emisionSeleccionada?.snapshot_boleta || snapshotActual;

  useEffect(() => {
    if (!open || !snapActivo) {
      setBlobUrl(null);
      return;
    }
    const pdf = generarPdfBoletaIndividual(snapActivo, firmaImg);
    const blob = pdf.output("blob");
    const url = URL.createObjectURL(blob);
    setBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [open, snapActivo, firmaImg]);

  if (!open || !snapActivo) return null;

  const nombreDescarga = emisionSeleccionada
    ? construirNombreArchivoPlame({
        ruc: snapActivo.empresa.ruc,
        anio: snapActivo.periodo_anio,
        mes: snapActivo.periodo_mes,
        codigoDocumentoSunat: snapActivo.trabajador.codigo_documento_sunat,
        numeroDocumento: snapActivo.trabajador.numero_documento,
        version: emisionSeleccionada.version,
        esVigente: emisionSeleccionada.es_vigente,
      })
    : snapActivo.nombre_archivo_plame;

  const handleDescargar = () => {
    const pdf = generarPdfBoletaIndividual(snapActivo, firmaImg);
    pdf.save(nombreDescarga);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-blue-400" />
            <div>
              <div className="text-sm font-bold flex items-center gap-2">
                Vista Previa Boleta R08 · {snapActivo.trabajador.nombre_completo}
                {esBorrador && selectedVersionId === "borrador" && (
                  <span className="px-2 py-0.5 text-[10px] rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 uppercase">
                    Previsualización (no emitida aún)
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-300 font-mono">
                {nombreDescarga} · A4 Horizontal (2 ejemplares) · Generado al vuelo (0 bytes Storage)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {versionesHistoricas.length > 0 && (
              <div className="flex items-center gap-1.5 bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700">
                <History className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={String(selectedVersionId)}
                  onChange={(e) =>
                    setSelectedVersionId(
                      e.target.value === "borrador" ? "borrador" : Number(e.target.value)
                    )
                  }
                  className="bg-transparent text-xs text-white focus:outline-none"
                >
                  {versionesHistoricas.map((v) => (
                    <option key={v.id} value={v.id} className="text-slate-900">
                      Versión {v.version} {v.es_vigente ? "(Vigente)" : "(Histórica)"} ·{" "}
                      {new Date(v.emitido_en).toLocaleDateString("es-PE")}
                    </option>
                  ))}
                  {esBorrador && (
                    <option value="borrador" className="text-slate-900">
                      Borrador actual
                    </option>
                  )}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={handleDescargar}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Download className="w-3.5 h-3.5" /> Descargar PDF
            </button>
            <button
              type="button"
              onClick={() => {
                if (blobUrl) window.open(blobUrl, "_blank");
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white"
            >
              <Printer className="w-3.5 h-3.5" /> Abrir / Imprimir
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-200 p-3">
          {blobUrl ? (
            <iframe
              title="Vista Previa PDF R08"
              src={blobUrl}
              className="w-full h-full rounded-xl border border-slate-300 bg-white"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-slate-500 text-sm">
              Generando vista previa vectorial...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
