import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  Plus,
  Search,
  Star,
  X,
} from "lucide-react";
import { supabase } from "../utils/supabase";
import {
  formatProveedorDbError,
  normalizeRazonSocial,
  validateProveedorInput,
} from "../utils/proveedorValidation";

export interface ProveedorOptionItem {
  id: number;
  ruc?: string | null;
  razon_social: string;
  tariffLabel?: string | null;
  isTariffed?: boolean;
}

interface ProveedorSearchSelectProps {
  value: number | string | "";
  options: ProveedorOptionItem[];
  onChange: (proveedorId: string) => void;
  onQuickCreate?: (initialName?: string) => void;
  placeholder?: string;
  disabled?: boolean;
  compact?: boolean;
}

export function ProveedorSearchSelect({
  value,
  options,
  onChange,
  onQuickCreate,
  placeholder = "Buscar proveedor...",
  disabled = false,
  compact = true,
}: ProveedorSearchSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; openUp: boolean }>({
    top: 0,
    left: 0,
    width: 280,
    openUp: false,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => options.find((o) => String(o.id) === String(value)),
    [options, value]
  );

  const sortedAndFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? options.filter(
          (o) =>
            String(o.razon_social || "").toLowerCase().includes(q) ||
            String(o.ruc || "").toLowerCase().includes(q)
        )
      : options;

    return [...filtered].sort((a, b) => {
      if (Boolean(a.isTariffed) !== Boolean(b.isTariffed)) {
        return a.isTariffed ? -1 : 1;
      }
      return a.razon_social.localeCompare(b.razon_social);
    });
  }, [options, query]);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const dropdownHeight = 290;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < dropdownHeight && rect.top > dropdownHeight;
    const width = Math.max(rect.width, 280);
    const left = Math.min(rect.left, window.innerWidth - width - 12);

    setCoords({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.max(8, left),
      width,
      openUp,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const t = window.setTimeout(() => inputRef.current?.focus(), 0);

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleReposition = () => updatePosition();

    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [open]);

  const choose = (idStr: string) => {
    onChange(idStr);
    setQuery("");
    setOpen(false);
  };

  return (
    <div className="flex items-center gap-1 w-full">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((curr) => !curr)}
        className={`flex-1 min-w-0 flex items-center justify-between gap-1.5 rounded border border-slate-200 bg-white text-left font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-100 disabled:text-slate-400 ${
          compact ? "px-2 py-1 text-[11px]" : "px-3 py-2 text-xs"
        }`}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className={`truncate ${selected ? "text-slate-800" : "text-slate-400 font-normal"}`}>
          {selected ? selected.razon_social : placeholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {onQuickCreate && !disabled && (
        <button
          type="button"
          onClick={() => onQuickCreate()}
          title="Crear nuevo proveedor rápido"
          className={`shrink-0 inline-flex items-center justify-center rounded border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold transition-colors ${
            compact ? "px-1.5 py-1 text-[11px]" : "px-2.5 py-2 text-xs"
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      )}

      {open &&
        !disabled &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: "fixed",
              top: coords.openUp ? undefined : coords.top,
              bottom: coords.openUp ? window.innerHeight - coords.top : undefined,
              left: coords.left,
              width: coords.width,
              zIndex: 9999,
            }}
            className="bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Search input */}
            <div className="p-2 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2 py-1">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setOpen(false);
                    if (e.key === "Enter" && sortedAndFiltered.length === 1) {
                      e.preventDefault();
                      choose(String(sortedAndFiltered[0].id));
                    }
                  }}
                  placeholder="Buscar por nombre o RUC..."
                  className="flex-1 min-w-0 text-xs outline-none bg-transparent text-slate-800 placeholder:text-slate-400"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Options */}
            <div role="listbox" className="max-h-56 overflow-y-auto p-1 space-y-0.5">
              {value !== "" && (
                <button
                  type="button"
                  onClick={() => choose("")}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] text-slate-400 hover:bg-slate-50 italic"
                >
                  -- Quitar selección --
                </button>
              )}

              {sortedAndFiltered.length === 0 ? (
                <div className="px-3 py-4 text-center space-y-2">
                  <p className="text-[11px] text-slate-400">
                    No se encontró ningún proveedor con "{query}".
                  </p>
                  {onQuickCreate && (
                    <button
                      type="button"
                      onClick={() => {
                        const qText = query.trim();
                        setOpen(false);
                        setQuery("");
                        onQuickCreate(qText);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-[11px] font-bold hover:bg-indigo-700"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Crear "{query.trim() || "nuevo proveedor"}"
                    </button>
                  )}
                </div>
              ) : (
                sortedAndFiltered.map((opt) => {
                  const isSel = String(opt.id) === String(value);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={isSel}
                      onClick={() => choose(String(opt.id))}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                        isSel
                          ? "bg-indigo-50 text-indigo-800"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 text-xs font-bold truncate">
                          {opt.isTariffed && (
                            <Star className="w-3 h-3 text-amber-500 fill-amber-400 shrink-0" />
                          )}
                          <span className="truncate">{opt.razon_social}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {opt.ruc ? `RUC: ${opt.ruc}` : ""}
                          {opt.tariffLabel ? ` · ${opt.tariffLabel}` : ""}
                        </div>
                      </div>
                      {isSel && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer quick create */}
            {onQuickCreate && (
              <div className="border-t border-slate-100 p-1.5 bg-slate-50/70">
                <button
                  type="button"
                  onClick={() => {
                    const qText = query.trim();
                    setOpen(false);
                    setQuery("");
                    onQuickCreate(qText);
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-bold text-indigo-700 hover:bg-indigo-50 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo proveedor rápido
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

interface QuickCreateProveedorModalProps {
  initialName?: string;
  onClose: () => void;
  onCreated: (created: { id: number; ruc: string; razon_social: string; activo: boolean }) => void;
}

export function QuickCreateProveedorModal({
  initialName = "",
  onClose,
  onCreated,
}: QuickCreateProveedorModalProps) {
  const isDigits = /^\d+$/.test(initialName.trim());
  const [ruc, setRuc] = useState(isDigits ? initialName.trim().slice(0, 11) : "");
  const [razonSocial, setRazonSocial] = useState(isDigits ? "" : initialName.trim());
  const [contactoNombre, setContactoNombre] = useState("");
  const [contactoTelefono, setContactoTelefono] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanRuc = ruc.replace(/\D/g, "").trim();
    const cleanName = normalizeRazonSocial(razonSocial);

    const validationError = validateProveedorInput({
      ruc: cleanRuc,
      razon_social: cleanName,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    try {
      // Check if RUC already exists
      const { data: existing } = await supabase
        .from("proveedores")
        .select("id, ruc, razon_social, activo")
        .eq("ruc", cleanRuc)
        .maybeSingle();

      if (existing) {
        if (!existing.activo) {
          await supabase.from("proveedores").update({ activo: true }).eq("id", existing.id);
        }
        onCreated({ ...existing, activo: true });
        return;
      }

      const { data: inserted, error: insErr } = await supabase
        .from("proveedores")
        .insert({
          ruc: cleanRuc,
          razon_social: cleanName,
          contacto_nombre: contactoNombre.trim() || null,
          contacto_telefono: contactoTelefono.trim() || null,
          activo: true,
        })
        .select("id, ruc, razon_social, activo")
        .single();

      if (insErr) throw insErr;
      onCreated(inserted);
    } catch (err: any) {
      console.error("Error creating quick proveedor:", err);
      setError(formatProveedorDbError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-600 block">
              Alta Rápida de Proveedor
            </span>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-indigo-600" />
              Nuevo Proveedor
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
              RUC (11 dígitos) *
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={11}
              required
              placeholder="Ej. 20123456789"
              value={ruc}
              onChange={(e) => setRuc(e.target.value.replace(/\D/g, "").slice(0, 11))}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm font-mono bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
              Razón Social / Nombre Comercial *
            </label>
            <input
              type="text"
              required
              placeholder="Ej. DARYZA S.A.C."
              value={razonSocial}
              onChange={(e) => setRazonSocial(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Contacto (Opcional)
              </label>
              <input
                type="text"
                placeholder="Nombre vendedor"
                value={contactoNombre}
                onChange={(e) => setContactoNombre(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1">
                Teléfono (Opcional)
              </label>
              <input
                type="text"
                placeholder="999 999 999"
                value={contactoTelefono}
                onChange={(e) => setContactoTelefono(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-xs font-semibold hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              {saving ? "Guardando..." : "Crear y Seleccionar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
