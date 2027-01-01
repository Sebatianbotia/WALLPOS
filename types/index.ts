/** superadmin = el dueño: todo lo del admin en todas las sedes, y gestión de sedes. */
export type RolUsuario = "superadmin" | "admin" | "cajero" | "mesero" | "cocina";

/** Local del restaurante. Cada sede tiene su propio menú, mesas, caja y ventas. */
export interface Sede {
  _id: string;
  nombre: string;
  direccion?: string;
  telefono?: string;
  nit?: string;
  activa: boolean;
  creadaAt: string;
}

export interface Usuario {
  _id: string;
  nombre: string;
  username: string;
  passwordHash: string;
  rol: RolUsuario;
  activo: boolean;
  puedeEntregarObsequios?: boolean;
  creadoEn: string;
  /**
   * Sedes donde trabaja (el rol es el mismo en todas). El superadmin entra a todas sin
   * importar esta lista. Sin lista (datos de antes de las sedes) vale solo si hay una sede.
   */
  sedeIds?: string[];
}

export type UsuarioPublico = Omit<Usuario, "passwordHash">;

export interface SesionUsuario {
  _id: string;
  usuarioId: string;
  username: string;
  nombre: string;
  rol: RolUsuario;
  dispositivo?: string;
  creadaAt: string;
  ultimoAcceso: string;
  activa: boolean;
  /** Sede en la que trabaja esta sesión. null = todavía no la elige (tiene varias). */
  sedeId?: string | null;
}

export interface GrupoAcompanante {
  _id: string;
  nombre: string; // ej: "Sirope", "Perlas Explosivas", "Borde"
  opciones: string[]; // ej: ["Maracuyá", "Fresa", "Mora"]
}

export interface AcompananteSeleccionado {
  grupo: string; // ej: "Sirope"
  opcion: string; // ej: "Maracuyá"
}

export type AreaPreparacion = "cocina" | "bar" | "postres" | "general";

export interface CategoriaProducto {
  _id: string;
  nombre: string;
  color?: string;
  orden: number;
}

export interface Producto {
  _id: string;
  nombre: string;
  precio: number;
  descripcion?: string;
  categoriaId?: string;
  areaPreparacion?: AreaPreparacion;
  disponible?: boolean; // Control simple de disponibilidad diaria (sin inventario/stock)
  gruposAcompanantes?: string[]; // IDs de GrupoAcompanante asignados a este producto
}

export interface ZonaMesa {
  _id: string;
  nombre: string;
  orden: number;
}

export type TipoElementoPlano =
  | "caja"
  | "entrada"
  | "cocina"
  | "barra"
  | "banos"
  | "muro";

export interface ElementoPlano {
  _id: string;
  tipo: TipoElementoPlano;
  etiqueta: string;
  zonaId: string;
  posX: number;
  posY: number;
  ancho: number;
  alto: number;
}

export type EstadoMesa = "libre" | "ocupada" | "cuenta_pedida" | "reservada";

export interface Mesa {
  _id: string;
  nombre: string;
  zonaId: string;
  capacidad?: number;
  posX?: number;
  posY?: number;
  ancho?: number;
  alto?: number;
  estado: EstadoMesa;
  ordenActualId?: string | null;
  meseroId?: string;
  meseroNombre?: string;
  comensales?: number;
  horaApertura?: string | null;
}

export type EstadoCocinaItem =
  | "pendiente"
  | "preparando"
  | "listo"
  | "entregado"
  | "cancelado";

export interface ItemOrden {
  itemId: string;
  idProducto: string;
  nombre: string;
  precioUnitario: number;
  cantidad: number;
  subtotal: number;
  acompanantes?: AcompananteSeleccionado[];
  notas?: string;
  areaPreparacion: AreaPreparacion;
  estadoCocina: EstadoCocinaItem;
  ronda: number;
  enviadoCocinaAt: string;
  listoAt?: string;
}

export type TipoServicio = "mesa" | "llevar" | "domicilio";

export type EstadoOrden = "abierta" | "cuenta_pedida" | "pagada" | "cancelada";

/** Cambio que deja en cero o achica una cuenta, con quién lo hizo. */
export interface CambioOrden {
  accion: "anular_producto" | "reducir_cantidad" | "liberar_mesa" | "cancelar_pedido" | "modificar_pedido";
  detalle: string;
  por: string;
  rol?: RolUsuario;
  equipo?: string;
  at: string;
}

export interface OrdenMesa {
  _id: string;
  codigo: string;
  tipoServicio: TipoServicio;
  mesaId?: string;
  mesaNombre?: string;
  zonaNombre?: string;
  meseroId?: string;
  meseroNombre?: string;
  cliente?: string;
  comensales?: number;
  estado: EstadoOrden;
  items: ItemOrden[];
  rondaActual: number;
  subtotal: number;
  descuento: number;
  propina: number;
  valorDomicilio?: number;
  total: number;
  notas?: string;
  creadaAt: string;
  actualizadaAt: string;
  cerradaAt?: string;
  cambios?: CambioOrden[];
}

export interface ItemVenta {
  idProducto: string;
  nombre: string;
  precioUnitario: number;
  cantidad: number;
  subtotal: number;
  acompanantes?: AcompananteSeleccionado[];
  notas?: string;
}

export type MetodoPago =
  | "efectivo"
  | "tarjeta"
  | "transferencia"
  | "nequi_daviplata"
  | "mixto"
  | "otro";

export interface PagoParcial {
  metodoPago: Exclude<MetodoPago, "mixto">;
  monto: number;
}

export interface Venta {
  _id: string;
  codigo: string;
  fechaHora: string; // ISO string
  cliente?: string;
  metodoPago: MetodoPago;
  items: ItemVenta[];
  subtotal?: number;
  descuento?: number;
  propina?: number;
  valorDomicilio?: number;
  total: number;
  notas?: string;
  ordenId?: string;
  tipoServicio?: TipoServicio;
  mesaId?: string;
  mesaNombre?: string;
  meseroNombre?: string;
  cajeroNombre?: string;
  comensales?: number;
  pagos?: PagoParcial[];
}

export interface ConfiguracionComanda {
  activada: boolean;
  nombreImpresora: string; // Vacío para predeterminada del sistema
  anchoPapel: "80mm" | "58mm";
  incluirPrecios: boolean;
  tamanoFuente: "normal" | "grande" | "compacto";
  tituloComanda: string;
  cortarPapel: boolean;
  copias: number;
  imprimirFacturaAlCobrar?: boolean;
  incluirPropinaEnFactura?: boolean;
  rolImpresionComanda?: "cajero" | "admin";
  nombreNegocio?: string;
  anchoImpresionMm?: number;
  margenIzquierdoMm?: number;
  modoImpresion?: "navegador" | "escpos_serial";
  baudRateSerial?: number;
}

export interface ReglaDescuento {
  id: string;
  nombre: string;
  tipo: "porcentaje" | "monto_fijo";
  valor: number;
  diasSemana?: number[]; // 0=Dom .. 6=Sáb
  fechaEspecial?: string; // YYYY-MM-DD
  activo: boolean;
}

export interface ConfiguracionRestaurante {
  moduloCocinaActivo: boolean;
  propinaSugeridaPct: number;
  descuentos?: ReglaDescuento[];
}

export type TipoMovimientoCaja = "ingreso" | "egreso";

export type OrigenMovimientoCaja = "venta" | "manual";

export interface MovimientoCaja {
  _id: string;
  fechaHora: string; // ISO string
  tipo: TipoMovimientoCaja;
  origen: OrigenMovimientoCaja;
  monto: number;
  motivo: string;
  metodoPago?: MetodoPago;
  ventaId?: string;
  ventaCodigo?: string;
  usuarioNombre?: string;
  notas?: string;
}

export interface DbSchema {
  usuarios?: Usuario[];
  sesiones?: SesionUsuario[];
  categorias?: CategoriaProducto[];
  productos: Producto[];
  ventas: Venta[];
  gruposAcompanantes: GrupoAcompanante[];
  configuracionComanda?: ConfiguracionComanda;
  configuracionRestaurante?: ConfiguracionRestaurante;
  movimientosCaja?: MovimientoCaja[];
  zonas?: ZonaMesa[];
  mesas: Mesa[];
  elementosPlano?: ElementoPlano[];
  ordenes?: OrdenMesa[];
  historial: any[];
}

export type PeriodoFiltro = "hoy" | "ayer" | "semana" | "mes" | "rango" | "todos";

export interface FiltrosVentas {
  periodo?: PeriodoFiltro;
  fechaInicio?: string;
  fechaFin?: string;
  busqueda?: string;
  metodoPago?: string;
}

export interface MetricasVentas {
  totalRecaudado: number;
  totalVentas: number;
  ticketPromedio: number;
  productosVendidos: number;
}

export interface FiltrosCaja {
  periodo?: PeriodoFiltro;
  fechaInicio?: string;
  fechaFin?: string;
  tipo?: TipoMovimientoCaja | "todos";
  origen?: OrigenMovimientoCaja | "todos";
  metodoPago?: string;
  busqueda?: string;
}

export interface MetricasCaja {
  totalIngresos: number;
  totalIngresosEfectivo: number;
  totalIngresosTransferencia: number;
  totalEgresos: number;
  gananciaNeta: number;
  efectivoEnCaja: number;
  totalPropinas: number;
  totalMovimientos: number;
}

export interface InformeDomicilios {
  resumen: { cantidad: number; total: number; efectivo: number; transferencia: number; mixto: number };
  porDia: { fecha: string; cantidad: number; total: number }[];
  domicilios: {
    _id: string;
    codigo: string;
    fechaHora: string;
    cliente: string;
    metodoPago: MetodoPago;
    valorDomicilio: number;
    total: number;
  }[];
}

export interface CloudSyncState {
  lastModifiedAt: string | null;
  lastSyncedAt: string | null;
  lastSyncedHash: string | null;
  lastBackupKey: string | null;
  lastError: string | null;
}

export interface CloudBackupFile {
  key: string;
  label: string;
  lastModified: string;
  sizeBytes: number;
  esReciente: boolean;
}

export interface CloudBackupStatus {
  configured: boolean;
  pendingSync: boolean;
  lastModifiedAt: string | null;
  lastSyncedAt: string | null;
  lastBackupKey: string | null;
  lastError: string | null;
  /** Solo con base de datos: estado del guardado (un admin ve solo lo de su sede). */
  almacen?: {
    ultimoError: string | null;
    rechazados: { sede: string; coleccion: string; id: string; mensaje: string; at: string }[];
  };
}

export interface ProductoObsequio {
  _id: string;
  nombre: string;
  descripcion?: string;
  categoria?: string;
  precio: number; // 0 = gratuito
  disponible: boolean;
  createdAt: string;
}

export interface ConfiguracionObsequioProducto {
  idProducto: string;
  nombre: string;
  precioNormal: number;
  precioEspecial: number;
  activo: boolean;
}

export interface ItemObsequio {
  idProducto: string;
  nombre: string;
  precioNormal: number;
  precioEspecial: number;
  cantidad: number;
  subtotal: number;
  esGratuito: boolean;
}

export interface RegistroObsequio {
  _id: string;
  codigo: string;
  fechaHora: string;
  beneficiario: string;
  motivo: string;
  metodoPago: MetodoPago | "cortesia";
  items: ItemObsequio[];
  total: number;
  valorComercial: number;
  ahorroTotal: number;
  cantidadGratuitos: number;
  cantidadEspeciales: number;
  creadoPor?: string;
}

export interface MetricasObsequios {
  totalRegistros: number;
  productosGratuitosEntregados: number;
  productosEspecialesEntregados: number;
  totalProductosEntregados: number;
  totalRecaudado: number;
  valorComercialRegalado: number;
}
