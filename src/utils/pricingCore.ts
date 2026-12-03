export const DEFAULT_IGV_RATE = 0.18;

export interface ProductoProveedor {
  id: number;
  producto_id: number;
  proveedor_id: number;
  nombre_producto_proveedor: string | null;
  sku_proveedor: string | null;
  precio_unitario: number;
  incluye_igv: boolean;
  tasa_igv: number;
  precio_sin_igv: number;
  precio_con_igv: number;
  moneda: string;
  es_preferido: boolean;
  activo: boolean;
  actualizado_por_id?: number | null;
  creado_en?: string;
  actualizado_en?: string;
  proveedores?: {
    id: number;
    ruc: string;
    razon_social: string;
    activo?: boolean;
  };
  productos?: {
    id: number;
    sku: string | null;
    nombre: string;
    categoria_id?: number;
  };
}

export interface ClienteCategoriaProveedor {
  id: number;
  cliente_id: number;
  categoria_id: number;
  proveedor_id: number;
  activo: boolean;
}

export interface ClienteProductoProveedor {
  id: number;
  cliente_id: number;
  producto_id: number;
  proveedor_id: number;
  origen: "MANUAL" | "APRENDIDO";
}

export interface NormalizedPrices {
  precioOrigen: number;
  incluyeIgv: boolean;
  tasaIgv: number;
  precioSinIgv: number;
  precioConIgv: number;
  montoIgv: number;
}

export interface ResolvedSupplierTariff {
  proveedor_id: number;
  producto_proveedor_id: number | null;
  nombre_producto_proveedor: string | null;
  incluye_igv: boolean;
  tasa_igv: number;
  precio_unitario_origen: number | null;
  precio_unitario_sin_igv: number | null;
  precio_unitario_con_igv: number | null;
  moneda: string;
  source:
    | "CLIENTE_PRODUCTO"
    | "CLIENTE_CATEGORIA"
    | "PRODUCTO_PREFERIDO"
    | "UNICO_PROVEEDOR"
    | "SIN_ASIGNAR";
}

export function roundTo(value: number, decimals = 4): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function calculateNormalizedPrices(
  precioOrigen: number,
  incluyeIgv: boolean,
  tasaIgv = DEFAULT_IGV_RATE
): NormalizedPrices {
  const safePrice = Math.max(0, Number(precioOrigen) || 0);
  const safeRate = Number.isFinite(tasaIgv) && tasaIgv >= 0 ? tasaIgv : DEFAULT_IGV_RATE;

  const precioConIgv = incluyeIgv
    ? roundTo(safePrice, 4)
    : roundTo(safePrice * (1 + safeRate), 4);
  const precioSinIgv = incluyeIgv
    ? roundTo(safePrice / (1 + safeRate), 4)
    : roundTo(safePrice, 4);
  const montoIgv = roundTo(precioConIgv - precioSinIgv, 4);

  return {
    precioOrigen: roundTo(safePrice, 4),
    incluyeIgv,
    tasaIgv: safeRate,
    precioSinIgv,
    precioConIgv,
    montoIgv,
  };
}

export function formatCurrencyPEN(amount: number | null | undefined, decimals = 2): string {
  const num = Number(amount);
  if (amount === null || amount === undefined || !Number.isFinite(num)) {
    return "S/ 0.00";
  }
  return `S/ ${num.toLocaleString("es-PE", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function canViewFinancialData(role: string | null | undefined): boolean {
  return role === "admin" || role === "gerencia" || role === "logistica";
}

export function canEditFinancialData(role: string | null | undefined): boolean {
  return role === "admin" || role === "logistica";
}

/**
 * Cascada de resolución automática de proveedor y tarifa para un cliente + producto:
 * 1. Memoria o excepción puntual en cliente_producto_proveedores
 * 2. Regla por defecto en cliente_categoria_proveedores
 * 3. Proveedor preferido en producto_proveedores
 * 4. Único proveedor activo del producto
 * 5. Sin asignar (Modo Mes 1: Logística completa en la aprobación)
 */
export function resolveSupplierForClientProduct(params: {
  clienteId?: number | null;
  productoId: number;
  categoriaId?: number | null;
  clientProductRules: ClienteProductoProveedor[];
  clientCategoryRules: ClienteCategoriaProveedor[];
  productSuppliers: ProductoProveedor[];
}): ResolvedSupplierTariff | null {
  const {
    clienteId,
    productoId,
    categoriaId,
    clientProductRules,
    clientCategoryRules,
    productSuppliers,
  } = params;

  const activeTariffs = productSuppliers.filter(
    (pp) => pp.producto_id === productoId && pp.activo !== false
  );

  const buildFromTariff = (
    tariff: ProductoProveedor,
    source: ResolvedSupplierTariff["source"]
  ): ResolvedSupplierTariff => {
    const normalized = calculateNormalizedPrices(
      Number(tariff.precio_unitario || 0),
      tariff.incluye_igv !== false,
      Number(tariff.tasa_igv ?? DEFAULT_IGV_RATE)
    );
    return {
      proveedor_id: tariff.proveedor_id,
      producto_proveedor_id: tariff.id,
      nombre_producto_proveedor: tariff.nombre_producto_proveedor || null,
      incluye_igv: normalized.incluyeIgv,
      tasa_igv: normalized.tasaIgv,
      precio_unitario_origen: normalized.precioOrigen,
      precio_unitario_sin_igv:
        tariff.precio_sin_igv != null ? Number(tariff.precio_sin_igv) : normalized.precioSinIgv,
      precio_unitario_con_igv:
        tariff.precio_con_igv != null ? Number(tariff.precio_con_igv) : normalized.precioConIgv,
      moneda: tariff.moneda || "PEN",
      source,
    };
  };

  // 1. Memoria / Excepción Cliente + Producto
  if (clienteId) {
    const prodRule = clientProductRules.find(
      (r) => r.cliente_id === clienteId && r.producto_id === productoId
    );
    if (prodRule) {
      const tariff = activeTariffs.find((t) => t.proveedor_id === prodRule.proveedor_id);
      if (tariff) {
        return buildFromTariff(tariff, "CLIENTE_PRODUCTO");
      }
      return {
        proveedor_id: prodRule.proveedor_id,
        producto_proveedor_id: null,
        nombre_producto_proveedor: null,
        incluye_igv: true,
        tasa_igv: DEFAULT_IGV_RATE,
        precio_unitario_origen: null,
        precio_unitario_sin_igv: null,
        precio_unitario_con_igv: null,
        moneda: "PEN",
        source: "CLIENTE_PRODUCTO",
      };
    }

    // 2. Regla Cliente + Categoría
    if (categoriaId) {
      const catRule = clientCategoryRules.find(
        (r) => r.cliente_id === clienteId && r.categoria_id === categoriaId && r.activo !== false
      );
      if (catRule) {
        const tariff = activeTariffs.find((t) => t.proveedor_id === catRule.proveedor_id);
        if (tariff) {
          return buildFromTariff(tariff, "CLIENTE_CATEGORIA");
        }
        return {
          proveedor_id: catRule.proveedor_id,
          producto_proveedor_id: null,
          nombre_producto_proveedor: null,
          incluye_igv: true,
          tasa_igv: DEFAULT_IGV_RATE,
          precio_unitario_origen: null,
          precio_unitario_sin_igv: null,
          precio_unitario_con_igv: null,
          moneda: "PEN",
          source: "CLIENTE_CATEGORIA",
        };
      }
    }
  }

  // 3. Proveedor preferido en producto_proveedores
  const preferred = activeTariffs.find((t) => t.es_preferido);
  if (preferred) {
    return buildFromTariff(preferred, "PRODUCTO_PREFERIDO");
  }

  // 4. Único proveedor activo
  if (activeTariffs.length === 1) {
    return buildFromTariff(activeTariffs[0], "UNICO_PROVEEDOR");
  }

  return null;
}
