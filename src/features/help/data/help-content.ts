export interface OnboardingStep {
  id: number;
  title: string;
  subtitle: string;
  description: string;
  highlights: string[];
  recommendedRoute?: string;
  recommendedRouteLabel?: string;
  iconName: string;
}

export interface RouteHelp {
  title: string;
  subtitle: string;
  description: string;
  keyActions: string[];
  tip: string;
  shortcut?: string;
}

export interface FaqItem {
  id: string;
  category: 'inicio' | 'tareas' | 'materiales' | 'aprobaciones' | 'sistema';
  question: string;
  answer: string;
  keywords: string[];
  routeLink?: string;
  routeLabel?: string;
}

export interface QuickScenario {
  id: string;
  goal: string;
  userRole: string;
  steps: string[];
  targetRoute: string;
  targetLabel: string;
}

export interface GlossaryTerm {
  term: string;
  meaning: string;
  category: string;
}

export const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: 1,
    title: '1. ¿Cómo se organiza Nexo?',
    subtitle: 'Organización > Proyectos > Tareas > Avances',
    description:
      'Nexo es un sistema integral de gestión empresarial. Todo tu trabajo se estructura jerárquicamente en Organizaciones (tu empresa o cliente), Proyectos (obras, contratos, desarrollos) y Tareas asignadas con fechas, ponderación y responsables.',
    highlights: [
      'Puedes cambiar de organización en cualquier momento desde el selector superior.',
      'Cada proyecto tiene presupuesto asignado, fechas límite y un equipo con roles definidos.',
      'Las tareas tienen entregables concretos y porcentaje de avance medible.',
    ],
    recommendedRoute: '/proyectos',
    recommendedRouteLabel: 'Ver Proyectos',
    iconName: 'projects',
  },
  {
    id: 2,
    title: '2. Tu día a día y tareas asignadas',
    subtitle: 'Enfócate en lo que te corresponde sin distracciones',
    description:
      'Desde "Mis tareas" accedes de inmediato a todas las actividades donde has sido designado como responsable. Puedes reportar avances cuantitativos (0% a 100%), describir tus logros y adjuntar enlaces o evidencias de cumplimiento.',
    highlights: [
      'El progreso no se edita arbitrariamente: se registra mediante entregas y avances justificados.',
      'Al llegar al 100%, tu entrega pasa automáticamente al estado "En revisión" para ser validada.',
      'Recibirás notificaciones en la campana superior cuando tu trabajo sea revisado.',
    ],
    recommendedRoute: '/tareas?vista=mias',
    recommendedRouteLabel: 'Ir a Mis Tareas',
    iconName: 'tasks',
  },
  {
    id: 3,
    title: '3. Aprobaciones y Segregación de Funciones (SoD)',
    subtitle: 'Regla de Oro: Quien ejecuta no puede aprobar su propio trabajo',
    description:
      'Para garantizar transparencia y cumplimiento ante auditorías, Nexo aplica estrictamente el principio de Segregación de Funciones (SoD). Un jefe de proyecto o revisor validará la calidad antes de cerrar la tarea o autorizar salidas de almacén.',
    highlights: [
      'Si eres el autor de una entrega, el sistema no te permitirá auto-aprobarla.',
      'Si tienes rol de Revisor o Jefe, en "Mis pendientes" verás la lista de entregas y solicitudes por revisar.',
      'Puedes aprobar con felicitación o devolver con observaciones constructivas.',
    ],
    recommendedRoute: '/pendientes',
    recommendedRouteLabel: 'Revisar Mis Pendientes',
    iconName: 'approvals',
  },
  {
    id: 4,
    title: '4. Materiales, Almacén e Inventario',
    subtitle: 'Ciclo completo: Solicitud > Aprobación > Vale de salida > Devolución',
    description:
      'Controla cada tornillo, saco de cemento o equipo con el Kardex en tiempo real. Los materiales requeridos para una tarea se solicitan mediante un flujo seguro que descuenta stock y valida el presupuesto del proyecto.',
    highlights: [
      'Registra compras de proveedores con número de comprobante (factura/guía) obligatorio.',
      'El almacenero entrega insumos únicamente con el "Vale de salida" y código de retiro.',
      'El material sobrante se devuelve al almacén mediante conciliación para cerrar la solicitud.',
    ],
    recommendedRoute: '/materiales',
    recommendedRouteLabel: 'Explorar Materiales',
    iconName: 'materials',
  },
  {
    id: 5,
    title: '5. Alertas tempranas y Cronograma',
    subtitle: 'Anticípate a los retrasos antes de que ocurran',
    description:
      'El motor de alertas de Nexo calcula automáticamente desvíos en el cronograma, tareas vencidas, materiales sin stock y documentos por expirar. El cronograma interactivo te permite ver el diagrama Gantt de todas las tareas.',
    highlights: [
      'Alertas Rojas: Requieren acción inmediata (fechas vencidas o compras bloqueadas por presupuesto).',
      'Alertas Amarillas: Advertencias preventivas (vencimiento próximo en menos de 7 días).',
      'Puedes silenciar temporalmente una alerta (Snooze) una vez que tomaste conocimiento.',
    ],
    recommendedRoute: '/alertas',
    recommendedRouteLabel: 'Consultar Alertas',
    iconName: 'bell',
  },
];

export const ROUTE_CONTEXT_HELP: Record<string, RouteHelp> = {
  '/': {
    title: 'Panel de Inicio',
    subtitle: 'Visión general de tu espacio de trabajo',
    description:
      'Aquí encuentras un resumen visual con el estado de proyectos activos, métricas rápidas de avance y accesos directos a tus actividades prioritarias.',
    keyActions: [
      'Revisar el estado general de los proyectos de tu organización.',
      'Identificar tareas críticas con fechas próximas.',
      'Acceder rápidamente a la bandeja de pendientes.',
    ],
    tip: 'Utiliza el selector de organizaciones en la barra superior para cambiar entre empresas o clientes.',
  },
  '/resumen': {
    title: 'Resumen Ejecutivo',
    subtitle: 'Métricas e indicadores globales',
    description:
      'Muestra gráficos de avance de proyectos, presupuesto ejecutado y volumen de actividades completadas.',
    keyActions: [
      'Analizar el cumplimiento porcentual acumulado.',
      'Monitorear indicadores de desempeño del equipo.',
    ],
    tip: 'Las métricas se recalculan en tiempo real cuando se aprueban entregas.',
  },
  '/pendientes': {
    title: 'Mis Pendientes',
    subtitle: 'Bandeja central de decisiones y aprobaciones',
    description:
      'Reúne todas las solicitudes de materiales y entregas de tareas que están esperando tu revisión y aprobación según tus roles en cada proyecto.',
    keyActions: [
      'Revisar entregables de tareas y validar si cumplen los criterios.',
      'Aprobar o rechazar solicitudes de salida de materiales de almacén.',
      'Agregar observaciones si el trabajo requiere ajustes antes de ser aceptado.',
    ],
    tip: 'Si eres ejecutor de una tarea, no verás tu propia entrega aquí para evitar conflicto de intereses.',
  },
  '/tareas': {
    title: 'Tablero de Tareas',
    subtitle: 'Gestión y seguimiento operativo',
    description:
      'Visualiza todas las tareas de la organización o proyecto seleccionado. Filtra por estado (Pendiente, En progreso, En revisión, Completada) o por responsable.',
    keyActions: [
      'Crear nuevas tareas asignando responsable, fecha límite y ponderación.',
      'Reportar avance porcentual con justificación.',
      'Filtrar por "Mis tareas" para ver solo las que tienes a tu cargo.',
    ],
    tip: 'Una tarea con 100% de avance requiere revisión formal del jefe para marcarse como completada.',
  },
  '/proyectos': {
    title: 'Gestión de Proyectos',
    subtitle: 'Creación, presupuesto y asignaciones',
    description:
      'Administra la cartera de proyectos. Define fechas de inicio y fin, presupuesto asignado, jefe de proyecto y áreas vinculadas.',
    keyActions: [
      'Crear nuevos proyectos con presupuesto base.',
      'Asignar miembros del equipo con roles específicos.',
      'Consultar la curva de avance acumulado del proyecto.',
    ],
    tip: 'El presupuesto disponible limita las compras de materiales para evitar sobrecostos no autorizados.',
  },
  '/cronograma': {
    title: 'Cronograma y Planificación',
    subtitle: 'Línea de tiempo y diagrama Gantt',
    description:
      'Representación temporal de todas las actividades. Permite visualizar dependencias, solapamientos y la ruta crítica de los proyectos.',
    keyActions: [
      'Analizar fechas planificadas vs. tiempo real.',
      'Detectar cuellos de botella y posibles desvíos en el calendario.',
    ],
    tip: 'Las fechas del cronograma respetan la zona horaria oficial del proyecto.',
  },
  '/alertas': {
    title: 'Centro de Alertas Inteligentes',
    subtitle: 'Detección automática de anomalías y riesgos',
    description:
      'Calcula en tiempo real riesgos operativos: tareas vencidas, materiales agotados, exceso presupuestal y documentos por caducar.',
    keyActions: [
      'Revisar alertas clasificadas por severidad (Crítica, Advertencia, Informativa).',
      'Silenciar temporalmente (Snooze) alertas ya gestionadas.',
      'Navegar directamente al elemento que originó la alerta.',
    ],
    tip: 'Las alertas se limpian automáticamente cuando resuelves la causa raíz (por ejemplo, al registrar la entrega).',
  },
  '/materiales': {
    title: 'Inventario y Kardex',
    subtitle: 'Catálogo de materiales y control de existencias',
    description:
      'Consulta el stock actual, costo unitario promedio, valor total en almacén y el historial de movimientos en el kardex físico-valorizado.',
    keyActions: [
      'Buscar materiales por código o descripción.',
      'Importar o actualizar el catálogo masivamente con archivo Excel.',
      'Revisar el kardex detallado de entradas, salidas y saldos.',
    ],
    tip: 'Puedes descargar la plantilla oficial en Excel para importar rápidamente cientos de ítems.',
  },
  '/materiales/compras': {
    title: 'Registro de Compras',
    subtitle: 'Ingresos al almacén con sustento fiscal',
    description:
      'Registra las adquisiciones de materiales a proveedores. Requiere número de factura o guía de remisión para garantizar trazabilidad.',
    keyActions: [
      'Registrar compra de materiales aumentando el stock en almacén.',
      'Adjuntar comprobante y datos de proveedor.',
      'Verificar que el monto esté cubierto por el presupuesto del proyecto.',
    ],
    tip: 'Una compra no puede ser eliminada una vez registrada; se debe anular formalmente para auditoría.',
  },
  '/solicitudes': {
    title: 'Solicitudes y Vales de Salida',
    subtitle: 'Despacho controlado de insumos para proyectos',
    description:
      'Flujo para solicitar materiales desde las obras y despacharlos desde el almacén con vale de salida formal y código de verificación.',
    keyActions: [
      'Crear nueva solicitud especificando ítems, cantidades y tarea destino.',
      'Generar vale de salida una vez aprobada la solicitud.',
      'Confirmar la entrega física mediante código de seguridad.',
    ],
    tip: 'El vale de salida protege tanto al almacenero como al receptor con fecha, hora y firma digital.',
  },
  '/materiales/devoluciones': {
    title: 'Devoluciones y Conciliación',
    subtitle: 'Reingreso de sobrantes al almacén',
    description:
      'Permite devolver al almacén los materiales que no se utilizaron en obra y conciliar la cantidad realmente consumida.',
    keyActions: [
      'Reingresar stock no utilizado al almacén central.',
      'Cerrar solicitudes de materiales con la conciliación final.',
    ],
    tip: 'El consumo real del proyecto se calcula restando lo devuelto de lo inicialmente despachado.',
  },
  '/materiales/ajustes': {
    title: 'Ajustes y Traslados de Inventario',
    subtitle: 'Correcciones de stock y movimiento entre almacenes',
    description:
      'Registra mermas, desmedros, ajustes por inventario físico y transferencias de materiales entre diferentes almacenes u obras.',
    keyActions: [
      'Realizar ajustes positivos o negativos con motivo justificado.',
      'Efectuar traslados entre sedes conservando el costo unitario.',
    ],
    tip: 'Cada ajuste queda registrado en la auditoría con el usuario responsable.',
  },
  '/documentos': {
    title: 'Repositorio Documental',
    subtitle: 'Archivos protegidos, versiones y vencimientos',
    description:
      'Almacena contratos, planos, especificaciones técnicas y licencias. Soporta documentos privados por área y control de fechas de vencimiento.',
    keyActions: [
      'Subir documentos asignándoles categoría y fecha de expiración.',
      'Restringir acceso para que solo miembros de ciertas áreas los lean.',
      'Descargar versiones vigentes e históricas.',
    ],
    tip: 'Si un documento tiene fecha de vencimiento próxima, el sistema generará una alerta preventiva.',
  },
  '/diagramas': {
    title: 'Diagramas de Procesos',
    subtitle: 'Visualización de flujos y arquitectura',
    description:
      'Diagramas Mermaid interactivos que explican los flujos de tareas, estados de materiales y estructura organizativa.',
    keyActions: ['Examinar los mapas de procesos del sistema para entender el flujo empresarial.'],
    tip: 'Puedes hacer zoom e interactuar con cada diagrama directamente en pantalla.',
  },
  '/reportes': {
    title: 'Reportes y Exportación',
    subtitle: 'Informes ejecutivos y exportación en CSV seguro',
    description:
      'Genera reportes de avance de tareas, ejecución presupuestal, kardex de materiales y auditoría. Exporta a CSV neutralizando fórmulas maliciosas.',
    keyActions: [
      'Consultar reportes consolidados por proyecto o periodo.',
      'Descargar datos en CSV seguro compatible con Microsoft Excel.',
    ],
    tip: 'La exportación protege contra inyecciones de fórmulas CSV comunes en hojas de cálculo.',
  },
  '/administracion': {
    title: 'Administración de la Organización',
    subtitle: 'Usuarios, roles y permisos de acceso',
    description:
      'Control central de usuarios de la organización. Asigna roles predefinidos (Administrador, Jefe de Proyecto, Almacenero, Revisor, Colaborador, Auditor).',
    keyActions: [
      'Invitar nuevos colaboradores mediante correo electrónico.',
      'Asignar roles y permisos específicos.',
      'Habilitar o deshabilitar módulos según las necesidades del equipo.',
    ],
    tip: 'Usa las plantillas de roles para asignar permisos recomendados en un solo clic.',
  },
  '/perfil': {
    title: 'Mi Perfil de Usuario',
    subtitle: 'Datos personales y preferencias',
    description:
      'Gestiona tus nombres, apellidos, documento de identidad y revisa las organizaciones y roles a los que perteneces.',
    keyActions: [
      'Actualizar tu nombre visible en las tareas y firmas de vales.',
      'Verificar tu correo institucional y datos de contacto.',
    ],
    tip: 'Tus iniciales en la esquina superior se calculan a partir de tu nombre registrado aquí.',
  },
};

export const FAQ_LIST: FaqItem[] = [
  {
    id: 'faq-1',
    category: 'aprobaciones',
    question: '¿Por qué no puedo aprobar una tarea o entrega que yo mismo realicé?',
    answer:
      'Nexo aplica el principio de Segregación de Funciones (SoD, Separation of Duties). Por norma de control interno y auditoría, ningún colaborador puede certificar su propio trabajo. Debe ser validado por el Jefe de Proyecto o un Revisor designado.',
    keywords: ['aprobar', 'sod', 'entrega', 'revisor', 'segregacion', 'permiso'],
    routeLink: '/pendientes',
    routeLabel: 'Ir a Mis Pendientes',
  },
  {
    id: 'faq-2',
    category: 'tareas',
    question: '¿Cómo reporto el avance de una tarea asignada a mí?',
    answer:
      'Entra a "Mis tareas", selecciona la tarea en la que estás trabajando y pulsa en "Registrar avance". Indica el porcentaje alcanzado (por ejemplo 50%), redacta una breve descripción del hito cumplido y adjunta el enlace o archivo de evidencia.',
    keywords: ['avance', 'tarea', 'porcentaje', 'evidencia', 'reportar', 'hito'],
    routeLink: '/tareas?vista=mias',
    routeLabel: 'Ver Mis Tareas',
  },
  {
    id: 'faq-3',
    category: 'materiales',
    question: '¿Cómo pido materiales del almacén para una tarea u obra?',
    answer:
      'Dirígete a "Solicitudes y salidas" > "Nueva solicitud". Elige el proyecto, la tarea y agrega los materiales con las cantidades requeridas. Una vez enviada, el jefe de proyecto o supervisor la aprobará y el almacenero emitirá el vale de salida.',
    keywords: ['solicitar', 'materiales', 'almacen', 'vale', 'salida', 'pedir'],
    routeLink: '/solicitudes',
    routeLabel: 'Crear Solicitud',
  },
  {
    id: 'faq-4',
    category: 'materiales',
    question: '¿Qué es el código de retiro en el Vale de Salida?',
    answer:
      'Es un código de seguridad de 6 dígitos que se genera cuando el almacenero aprueba el despacho. El solicitante o transportista presenta este código en ventanilla para validar la entrega física de los insumos.',
    keywords: ['codigo', 'retiro', 'vale', 'seguridad', 'despacho'],
    routeLink: '/solicitudes',
    routeLabel: 'Ver Solicitudes',
  },
  {
    id: 'faq-5',
    category: 'materiales',
    question: '¿Cómo subo o actualizo el catálogo de materiales con Excel?',
    answer:
      'En el módulo "Inventario y kardex", haz clic en "Descargar plantilla Excel". Rellena las columnas (Código, Descripción, Unidad, Categoría, Stock inicial, Costo unitario) y súbelo mediante el botón "Importar Excel". El sistema validará que no haya duplicados.',
    keywords: ['excel', 'importar', 'catalogo', 'kardex', 'plantilla', 'xlsx'],
    routeLink: '/materiales',
    routeLabel: 'Ir a Inventario',
  },
  {
    id: 'faq-6',
    category: 'sistema',
    question: '¿Cómo cambio entre diferentes empresas u organizaciones?',
    answer:
      'En la esquina superior derecha de la pantalla encontrarás un menú desplegable con el nombre de tu organización actual. Selecciónalo para alternar entre todas las organizaciones a las que tienes acceso.',
    keywords: ['organizacion', 'empresa', 'cambiar', 'workspace', 'espacio'],
  },
  {
    id: 'faq-7',
    category: 'sistema',
    question: '¿Cómo activo el modo oscuro o cambio el tamaño de letra?',
    answer:
      'En la barra superior, pulsa el botón de apariencia (icono de paleta o sol/luna). Allí puedes elegir entre Modo Claro, Modo Oscuro o Seguir al Sistema, así como ajustar la escala de texto para mayor comodidad visual.',
    keywords: ['tema', 'oscuro', 'claro', 'fuente', 'accesibilidad', 'apariencia'],
  },
  {
    id: 'faq-8',
    category: 'tareas',
    question: '¿Qué significa la ponderación de una tarea?',
    answer:
      'La ponderación es el peso relativo que tiene una tarea sobre el avance total del proyecto (por ejemplo, valor 1 a 10). Una tarea con ponderación 10 influye mucho más en el porcentaje global del proyecto que una de ponderación 1.',
    keywords: ['ponderacion', 'peso', 'calculo', 'progreso', 'porcentaje'],
    routeLink: '/tareas',
    routeLabel: 'Explorar Tablero',
  },
  {
    id: 'faq-9',
    category: 'materiales',
    question: '¿Qué hago si sobraron materiales en la obra?',
    answer:
      'Entra a "Materiales" > "Devoluciones". Selecciona la solicitud correspondiente e indica las unidades que están regresando en buen estado al almacén. Esto reingresará el stock y ajustará el costo real del proyecto.',
    keywords: ['devolucion', 'sobrante', 'almacen', 'conciliacion', 'reingreso'],
    routeLink: '/materiales/devoluciones',
    routeLabel: 'Ir a Devoluciones',
  },
  {
    id: 'faq-10',
    category: 'sistema',
    question: '¿Qué significa cuando una alerta está en Rojo vs. Amarillo?',
    answer:
      'Rojo indica un incumplimiento activo que requiere solución inmediata (por ejemplo, tarea que ya venció o compra que supera el presupuesto). Amarillo es una advertencia preventiva (vencimiento en los próximos 7 días o stock por debajo del mínimo).',
    keywords: ['alerta', 'rojo', 'amarillo', 'semaforo', 'vencimiento', 'urgente'],
    routeLink: '/alertas',
    routeLabel: 'Ver Alertas',
  },
];

export const QUICK_SCENARIOS: QuickScenario[] = [
  {
    id: 'sc-1',
    goal: 'Ver las tareas que tengo que realizar hoy',
    userRole: 'Colaborador / Ejecutor',
    steps: [
      'Ve al menú lateral izquierdo y haz clic en "Mis tareas".',
      'Revisa las tarjetas que se encuentran en "Pendiente" o "En progreso".',
      'Haz clic en la tarea para ver los detalles, fecha límite y requisitos del entregable.',
    ],
    targetRoute: '/tareas?vista=mias',
    targetLabel: 'Abrir Mis Tareas',
  },
  {
    id: 'sc-2',
    goal: 'Pedir insumos o herramientas para mi trabajo',
    userRole: 'Responsable de Tarea',
    steps: [
      'Accede a "Solicitudes y salidas" en el menú de Materiales.',
      'Haz clic en "+ Nueva Solicitud".',
      'Selecciona el Proyecto y la Tarea asociada.',
      'Busca los materiales y escribe las cantidades exactas.',
      'Presiona "Enviar solicitud" para que tu jefe la apruebe.',
    ],
    targetRoute: '/solicitudes',
    targetLabel: 'Crear Solicitud de Materiales',
  },
  {
    id: 'sc-3',
    goal: 'Revisar y validar el entregable de un compañero',
    userRole: 'Jefe de Proyecto / Revisor',
    steps: [
      'Ve a "Mis pendientes" en el menú superior izquierdo.',
      'Filtra por la sección "Entregas por revisar".',
      'Examina la evidencia o link adjuntado por el ejecutor.',
      'Si todo está conforme, pulsa "Aprobar entrega". Si faltan correcciones, escribe observaciones y devuelve.',
    ],
    targetRoute: '/pendientes',
    targetLabel: 'Abrir Mis Pendientes',
  },
  {
    id: 'sc-4',
    goal: 'Ingresar una compra de materiales con factura',
    userRole: 'Almacenero / Comprador',
    steps: [
      'Navega a "Materiales" > "Compras".',
      'Haz clic en "Registrar Compra".',
      'Ingresa el número de Factura o Guía de Remisión, proveedor y fecha.',
      'Agrega los materiales comprados, cantidades y costo unitario.',
      'Guarda el registro: el stock aumentará automáticamente en el Kardex.',
    ],
    targetRoute: '/materiales/compras',
    targetLabel: 'Registrar Compra',
  },
];

export const GLOSSARY: GlossaryTerm[] = [
  {
    term: 'SoD (Segregación de Funciones)',
    meaning:
      'Control de auditoría que separa la ejecución de la aprobación para evitar fraudes, auto-aprobaciones y errores.',
    category: 'Gobernanza',
  },
  {
    term: 'Kardex Físico-Valorizado',
    meaning:
      'Registro cronológico de cada entrada, salida y saldo de un material, calculando el costo promedio ponderado en tiempo real.',
    category: 'Almacén',
  },
  {
    term: 'Vale de Salida',
    meaning:
      'Documento formal y foliado emitido por almacén que acredita el egreso físico de insumos hacia una obra o tarea específica.',
    category: 'Almacén',
  },
  {
    term: 'Ampliación Presupuestal',
    meaning:
      'Incremento formal y justificado del techo financiero asignado a un proyecto, registrado de forma inmutable.',
    category: 'Finanzas',
  },
  {
    term: 'Ponderación',
    meaning:
      'Factor numérico que define el peso relativo de una tarea en el cálculo del porcentaje de avance total del proyecto.',
    category: 'Planificación',
  },
  {
    term: 'Conciliación de Materiales',
    meaning:
      'Comparación final entre la cantidad despachada, lo realmente instalado en obra y el sobrante devuelto al almacén.',
    category: 'Almacén',
  },
];
