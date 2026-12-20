import { diasEnMes, formatIsoDate, normalizarTexto } from "./constants";
import type {
  EmpresaMaestro,
  EstadoVinculacion,
  FilaExcelCompact,
  MotivoPendiente,
  PeriodoSeleccionado,
  VinculoMaestro,
} from "./types";

export interface ResultadoVinculacionFila {
  empresa: EmpresaMaestro | null;
  vinculo: VinculoMaestro | null;
  estado_vinculacion: EstadoVinculacion;
  vinculado_manualmente?: boolean;
  motivos: MotivoPendiente[];
  advertencias: string[];
  discrepancias_maestro: Array<{
    campo: string;
    valor_excel: string;
    valor_maestro: string;
  }>;
  candidatos_ambiguos?: VinculoMaestro[];
}

export function resolverEmpresaPorAlias(
  empresaRaw: string,
  empresas: EmpresaMaestro[]
): EmpresaMaestro | null {
  const norm = normalizarTexto(empresaRaw);
  if (!norm) return null;

  for (const emp of empresas) {
    if (normalizarTexto(emp.razon_social) === norm) return emp;
    if (emp.ruc && normalizarTexto(emp.ruc) === norm) return emp;
    for (const alias of emp.aliases_planilla || []) {
      if (normalizarTexto(alias) === norm) return emp;
    }
  }
  return null;
}

function esVinculoVigenteEnPeriodo(
  v: VinculoMaestro,
  periodo: PeriodoSeleccionado
): boolean {
  const inicioMes = formatIsoDate(periodo.anio, periodo.mes, 1);
  const finMes = formatIsoDate(
    periodo.anio,
    periodo.mes,
    diasEnMes(periodo.anio, periodo.mes)
  );
  if (v.fecha_ingreso && v.fecha_ingreso > finMes) return false;
  if (v.fecha_cese && v.fecha_cese < inicioMes) return false;
  return true;
}

function compararNombresSimilares(nombreExcel: string, apellidos: string, nombres: string): boolean {
  const a = normalizarTexto(nombreExcel).replace(/[^A-Z0-9 ]/g, "");
  const b1 = normalizarTexto(`${apellidos} ${nombres}`).replace(/[^A-Z0-9 ]/g, "");
  const b2 = normalizarTexto(`${nombres} ${apellidos}`).replace(/[^A-Z0-9 ]/g, "");
  if (a === b1 || a === b2) return true;
  // Comparar conjunto de tokens para tolerar orden distinto
  const setA = new Set(a.split(" ").filter(Boolean));
  const setB = new Set(b1.split(" ").filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return false;
  let comunes = 0;
  for (const t of setA) {
    if (setB.has(t)) comunes++;
  }
  return comunes >= Math.min(setA.size, setB.size);
}

function compararRegimenExcelConMaestro(
  alRaw: string | null | undefined,
  vinculo: VinculoMaestro
): boolean {
  const al = normalizarTexto(alRaw);
  const tipo = vinculo.persona.sistema_pension_tipo;
  if (!al || al === "-" || al === "0") {
    return tipo === "NINGUNO";
  }
  if (al === "ONP" || al === "SNP") {
    return tipo === "ONP";
  }
  if (tipo !== "AFP") return false;
  const aliases = (vinculo.persona.sistema_pension_aliases || []).map(normalizarTexto);
  if (aliases.includes(al)) return true;
  const nombreMaestro = normalizarTexto(vinculo.persona.sistema_pension_nombre);
  if (al.startsWith("PRI") && nombreMaestro.includes("PRIMA")) return true;
  if (al.startsWith("INT") && nombreMaestro.includes("INTEGRA")) return true;
  if (al.startsWith("PRO") && nombreMaestro.includes("PROFUTURO")) return true;
  if (al.startsWith("HAB") && nombreMaestro.includes("HABITAT")) return true;
  return false;
}

export function vincularFilasConMaestros(
  filas: FilaExcelCompact[],
  empresas: EmpresaMaestro[],
  vinculos: VinculoMaestro[],
  periodo: PeriodoSeleccionado,
  empresasIncluidasIds?: number[],
  vinculosManualesPorFila?: Map<number, number>
): Map<number, ResultadoVinculacionFila> {
  const resultados = new Map<number, ResultadoVinculacionFila>();

  // Detectar duplicados exactos (empresa, documento) dentro del mismo Excel
  const conteoEmpDoc = new Map<string, number[]>();
  const empresaPorFila = new Map<number, EmpresaMaestro | null>();

  for (const fila of filas) {
    const emp = resolverEmpresaPorAlias(fila.empresa_raw, empresas);
    empresaPorFila.set(fila.fila_excel, emp);
    if (emp && fila.documento_raw) {
      const key = `${emp.id}|${fila.documento_raw.trim()}`;
      const list = conteoEmpDoc.get(key) || [];
      list.push(fila.fila_excel);
      conteoEmpDoc.set(key, list);
    }
  }

  for (const fila of filas) {
    const motivos: MotivoPendiente[] = [];
    const advertencias: string[] = [];
    const discrepancias: Array<{
      campo: string;
      valor_excel: string;
      valor_maestro: string;
    }> = [];

    const emp = empresaPorFila.get(fila.fila_excel) ?? null;

    if (!fila.empresa_raw || !emp) {
      motivos.push({
        codigo: "VINC_SIN_EMPRESA",
        categoria: "VINCULACION",
        mensaje: fila.empresa_raw
          ? `Empresa "${fila.empresa_raw}" no corresponde a ninguna empresa habilitada en el sistema.`
          : "Falta la empresa en columna B.",
        columna: "B",
        dato_observado: fila.empresa_raw || "(vacío)",
        accion_requerida: "Verificar alias de empresa o excluir fila fuera de alcance V1.",
        bloqueante: true,
      });
      resultados.set(fila.fila_excel, {
        empresa: null,
        vinculo: null,
        estado_vinculacion: "SIN_EMPRESA",
        motivos,
        advertencias,
        discrepancias_maestro: discrepancias,
      });
      continue;
    }

    if (
      empresasIncluidasIds &&
      empresasIncluidasIds.length > 0 &&
      !empresasIncluidasIds.includes(emp.id)
    ) {
      motivos.push({
        codigo: "VINC_EMPRESA_NO_SELECCIONADA",
        categoria: "CONFIGURACION",
        mensaje: `La empresa ${emp.razon_social} no está seleccionada para este periodo.`,
        columna: "B",
        dato_observado: fila.empresa_raw,
        accion_requerida: "Activar la empresa en la configuración del periodo si corresponde emitirla.",
        bloqueante: true,
      });
    }

    const doc = (fila.documento_raw || "").trim();

    // 0. Verificar si el usuario asignó manualmente un vínculo autorizado de ESTA misma empresa
    const manualVinculoId = vinculosManualesPorFila?.get(fila.fila_excel);
    if (manualVinculoId) {
      const vinculoManual = vinculos.find((v) => v.id === manualVinculoId) || null;
      if (!vinculoManual) {
        motivos.push({
          codigo: "VINC_MANUAL_NO_EXISTE",
          categoria: "VINCULACION",
          mensaje: `El vínculo asignado manualmente (#${manualVinculoId}) ya no existe en el sistema.`,
          columna: "D",
          dato_observado: doc || "(vacío)",
          accion_requerida: "Seleccionar nuevamente al trabajador en el buscador manual.",
          bloqueante: true,
        });
        resultados.set(fila.fila_excel, {
          empresa: emp,
          vinculo: null,
          estado_vinculacion: "NO_ENCONTRADO",
          motivos,
          advertencias,
          discrepancias_maestro: discrepancias,
        });
        continue;
      }

      if (vinculoManual.empresa_interna_id !== emp.id) {
        motivos.push({
          codigo: "VINC_MANUAL_OTRA_EMPRESA",
          categoria: "VINCULACION",
          mensaje: `No se permite vincular un trabajador de otra empresa a una fila de ${emp.razon_social}.`,
          columna: "B/D",
          dato_observado: doc || "(vacío)",
          accion_requerida: "Seleccionar un vínculo perteneciente a la misma empresa de la planilla.",
          bloqueante: true,
        });
        resultados.set(fila.fila_excel, {
          empresa: emp,
          vinculo: null,
          estado_vinculacion: "NO_ENCONTRADO",
          motivos,
          advertencias,
          discrepancias_maestro: discrepancias,
        });
        continue;
      }

      advertencias.push(
        `Vinculación manual autorizada: Excel Doc "${doc || "vacío"}" → Ficha Sistema Doc "${vinculoManual.persona.numero_documento}" (${vinculoManual.persona.apellidos} ${vinculoManual.persona.nombres}).`
      );

      if (
        fila.nombre_raw &&
        !compararNombresSimilares(
          fila.nombre_raw,
          vinculoManual.persona.apellidos,
          vinculoManual.persona.nombres
        )
      ) {
        discrepancias.push({
          campo: "Nombre",
          valor_excel: fila.nombre_raw,
          valor_maestro: `${vinculoManual.persona.apellidos} ${vinculoManual.persona.nombres}`,
        });
        advertencias.push(
          `Discrepancia de nombre: Excel "${fila.nombre_raw}" vs Maestro "${vinculoManual.persona.apellidos} ${vinculoManual.persona.nombres}".`
        );
      }

      if (!compararRegimenExcelConMaestro(fila.AL_afp_codigo, vinculoManual)) {
        discrepancias.push({
          campo: "Régimen pensionario",
          valor_excel: fila.AL_afp_codigo || "(vacío)",
          valor_maestro: vinculoManual.persona.sistema_pension_nombre,
        });
      }

      resultados.set(fila.fila_excel, {
        empresa: emp,
        vinculo: vinculoManual,
        estado_vinculacion: "VINCULADO",
        vinculado_manualmente: true,
        motivos,
        advertencias,
        discrepancias_maestro: discrepancias,
      });
      continue;
    }

    if (!doc) {
      motivos.push({
        codigo: "VINC_SIN_DOCUMENTO",
        categoria: "VINCULACION",
        mensaje: "Falta número de documento en columna D.",
        columna: "D",
        dato_observado: "(vacío)",
        accion_requerida: "Revisar fila en Excel original y confirmar identidad del trabajador.",
        bloqueante: true,
      });
      resultados.set(fila.fila_excel, {
        empresa: emp,
        vinculo: null,
        estado_vinculacion: "SIN_DOCUMENTO",
        motivos,
        advertencias,
        discrepancias_maestro: discrepancias,
      });
      continue;
    }

    // Duplicado en la misma empresa dentro del Excel
    const keyDup = `${emp.id}|${doc}`;
    const filasDup = conteoEmpDoc.get(keyDup) || [];
    if (filasDup.length > 1) {
      motivos.push({
        codigo: "VINC_DUPLICADO_EXCEL",
        categoria: "VINCULACION",
        mensaje: `El documento ${doc} aparece repetido en ${emp.razon_social} (filas ${filasDup.join(", ")}).`,
        columna: "D",
        dato_observado: doc,
        accion_requerida: "Revisar ambos registros en Excel para evitar doble emisión.",
        bloqueante: true,
      });
      resultados.set(fila.fila_excel, {
        empresa: emp,
        vinculo: null,
        estado_vinculacion: "DUPLICADO_EXCEL",
        motivos,
        advertencias,
        discrepancias_maestro: discrepancias,
      });
      continue;
    }

    // Buscar vínculos en ESA empresa exacta conservando ceros iniciales (y permitiendo match exacto; si excel perdió un cero inicial para DNI de 7 dígitos, marcar ambiguo en vez de emparejar silenciosamente)
    const candidatosEmpresa = vinculos.filter(
      (v) =>
        v.empresa_interna_id === emp.id &&
        v.persona.numero_documento.trim() === doc
    );

    if (candidatosEmpresa.length === 0) {
      // Verificar si existe con ceros iniciales distintos (ej. Excel numérico perdió '0') para informar sin sustituir automáticamente
      const docSinCeros = doc.replace(/^0+/, "");
      const posiblesConCeros = vinculos.filter(
        (v) =>
          v.empresa_interna_id === emp.id &&
          v.persona.numero_documento.trim().replace(/^0+/, "") === docSinCeros
      );

      if (posiblesConCeros.length > 0) {
        motivos.push({
          codigo: "VINC_DOC_AMBIGUO_CEROS",
          categoria: "VINCULACION",
          mensaje: `Documento "${doc}" no coincide exactamente, pero existen posibles coincidencias con ceros iniciales (${posiblesConCeros.map((c) => c.persona.numero_documento).join(", ")}).`,
          columna: "D",
          dato_observado: doc,
          accion_requerida: "Confirmar vínculo correcto en la mesa de revisión.",
          bloqueante: true,
        });
        resultados.set(fila.fila_excel, {
          empresa: emp,
          vinculo: null,
          estado_vinculacion: "AMBIGUO",
          motivos,
          advertencias,
          discrepancias_maestro: discrepancias,
          candidatos_ambiguos: posiblesConCeros,
        });
        continue;
      }

      motivos.push({
        codigo: "VINC_NO_ENCONTRADO",
        categoria: "VINCULACION",
        mensaje: `No existe vínculo laboral registrado para documento ${doc} en ${emp.razon_social}.`,
        columna: "D",
        dato_observado: doc,
        accion_requerida: "Verificar alta/vínculo en Fichas de Personal para esa empresa (no se sustituye con otra empresa).",
        bloqueante: true,
      });
      resultados.set(fila.fila_excel, {
        empresa: emp,
        vinculo: null,
        estado_vinculacion: "NO_ENCONTRADO",
        motivos,
        advertencias,
        discrepancias_maestro: discrepancias,
      });
      continue;
    }

    // Filtrar por vigencia en el periodo
    const vigentes = candidatosEmpresa.filter((v) =>
      esVinculoVigenteEnPeriodo(v, periodo)
    );

    if (vigentes.length === 0) {
      const ref = candidatosEmpresa[0];
      motivos.push({
        codigo: "VINC_FECHA_INCOMPATIBLE",
        categoria: "VINCULACION",
        mensaje: `El vínculo encontrado (ingreso: ${ref.fecha_ingreso || "—"}, cese: ${ref.fecha_cese || "—"}) no está vigente en ${String(periodo.mes).padStart(2, "0")}/${periodo.anio}.`,
        columna: "I",
        dato_observado: fila.fecha_ingreso_raw || "(vacío)",
        accion_requerida: "Revisar fechas de ingreso/cese entre Excel y Fichas de Personal.",
        bloqueante: true,
      });
      resultados.set(fila.fila_excel, {
        empresa: emp,
        vinculo: null,
        estado_vinculacion: "FECHA_INCOMPATIBLE",
        motivos,
        advertencias,
        discrepancias_maestro: discrepancias,
        candidatos_ambiguos: candidatosEmpresa,
      });
      continue;
    }

    if (vigentes.length > 1) {
      motivos.push({
        codigo: "VINC_MULTIPLE_VIGENTE",
        categoria: "VINCULACION",
        mensaje: `Se encontraron ${vigentes.length} vínculos vigentes para ${doc} en ${emp.razon_social} durante el periodo.`,
        columna: "D",
        dato_observado: doc,
        accion_requerida: "Seleccionar manualmente el vínculo laboral correspondiente.",
        bloqueante: true,
      });
      resultados.set(fila.fila_excel, {
        empresa: emp,
        vinculo: null,
        estado_vinculacion: "AMBIGUO",
        motivos,
        advertencias,
        discrepancias_maestro: discrepancias,
        candidatos_ambiguos: vigentes,
      });
      continue;
    }

    // Coincidencia inequívoca
    const vinculo = vigentes[0];

    // Contrastes informativos/revisión sin mutar maestros: nombre, fecha ingreso, AFP
    if (
      fila.nombre_raw &&
      !compararNombresSimilares(
        fila.nombre_raw,
        vinculo.persona.apellidos,
        vinculo.persona.nombres
      )
    ) {
      discrepancias.push({
        campo: "Nombre",
        valor_excel: fila.nombre_raw,
        valor_maestro: `${vinculo.persona.apellidos} ${vinculo.persona.nombres}`,
      });
      advertencias.push(
        `Discrepancia de nombre: Excel "${fila.nombre_raw}" vs Maestro "${vinculo.persona.apellidos} ${vinculo.persona.nombres}".`
      );
    }

    if (
      fila.fecha_ingreso_raw &&
      vinculo.fecha_ingreso &&
      fila.fecha_ingreso_raw !== vinculo.fecha_ingreso
    ) {
      discrepancias.push({
        campo: "Fecha ingreso",
        valor_excel: fila.fecha_ingreso_raw,
        valor_maestro: vinculo.fecha_ingreso,
      });
      advertencias.push(
        `Discrepancia de fecha de ingreso: Excel ${fila.fecha_ingreso_raw} vs Maestro ${vinculo.fecha_ingreso}.`
      );
    }

    if (!compararRegimenExcelConMaestro(fila.AL_afp_codigo, vinculo)) {
      discrepancias.push({
        campo: "Régimen pensionario",
        valor_excel: fila.AL_afp_codigo || "(vacío)",
        valor_maestro: vinculo.persona.sistema_pension_nombre,
      });
    }

    resultados.set(fila.fila_excel, {
      empresa: emp,
      vinculo,
      estado_vinculacion: "VINCULADO",
      motivos,
      advertencias,
      discrepancias_maestro: discrepancias,
    });
  }

  return resultados;
}
