import {
  LayoutDashboard,
  Users,
  ClipboardList,
  Package,
  Settings,
  PieChart,
  Briefcase,
  UserSquare,
  FileText,
  Calendar,
  ClipboardCheck,
  Inbox,
  CheckSquare,
  Truck,
  Box,
  Shirt,
  ShieldAlert,
  Building,
  Key,
  Database,
  TrendingUp,
  Wallet,
  History,
  FileCheck2,
} from "lucide-react";

export const navigationStructure = [
  {
    name: "Dashboards",
    icon: LayoutDashboard,
    items: [
      {
        name: "Resumen Logístico",
        path: "/dashboards/logistico",
        icon: PieChart,
      },
      {
        name: "Dashboard de Gastos",
        path: "/dashboards/gastos",
        icon: Wallet,
      },
      { name: "Resumen RRHH", path: "/dashboards/rrhh", icon: Briefcase },
    ],
  },
  {
    name: "Pizarra Digital",
    icon: LayoutDashboard,
    items: [
      { name: "Pizarra de Vacantes", path: "/rrhh/pizarra", icon: LayoutDashboard },
      { name: "Dashboard de Requerimientos", path: "/rrhh/pizarra-dashboard", icon: TrendingUp },
    ],
  },
  {
    name: "Recursos Humanos",
    icon: Users,
    items: [
      { name: "Fichas de Personal", path: "/rrhh/fichas", icon: UserSquare },
      { name: "Control de Vacaciones", path: "/rrhh/vacaciones", icon: Calendar },
      { name: "Tareo por Sedes", path: "/rrhh/tareo", icon: ClipboardCheck },
      { name: "Boletas Mensuales (R08)", path: "/rrhh/boletas-r08", icon: FileCheck2 },
    ],
  },
  {
    name: "Requerimientos",
    icon: ClipboardList,
    items: [
      {
        name: "Materiales",
        path: "/requerimientos/materiales",
        icon: Inbox,
      },
      {
        name: "Uniformes y EPP",
        path: "/requerimientos/uniformes",
        icon: Shirt,
      },
    ],
  },
  {
    name: "Almacén",
    icon: Package,
    items: [
      { name: "Catálogo Maestro", path: "/almacen/catalogo", icon: Box },
      {
        name: "Inventario de Uniformes",
        path: "/almacen/uniformes",
        icon: Shirt,
      },
      {
        name: "Kardex de Entregas",
        path: "/almacen/kardex",
        icon: FileText,
      },
      {
        name: "Auditoría de Stock",
        path: "/almacen/auditoria",
        icon: ShieldAlert,
      },
      {
        name: "Auditoría de Precios",
        path: "/almacen/auditoria-precios",
        icon: History,
      },
    ],
  },
  {
    name: "Reportes",
    icon: FileText,
    items: [
      {
        name: "Descarga de Reportes",
        path: "/reportes/descarga",
        icon: FileText,
      },
    ],
  },
  {
    name: "Configuración",
    icon: Settings,
    items: [
      {
        name: "Estructura Comercial",
        path: "/config/estructura",
        icon: Building,
      },
      { name: "Accesos y Roles", path: "/config/accesos", icon: Key },
      {
        name: "Diccionarios de Datos",
        path: "/config/diccionarios",
        icon: Database,
      },
    ],
  },
];
