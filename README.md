# Nexo · Gestión de proyectos y recursos

Nexo es un sistema de información web para gestionar proyectos de una organización: alcance, responsables, tareas, evidencias, materiales, presupuesto, documentación y cierre formal. Permite seguir quién realiza cada actividad, qué recursos utiliza, cuándo debe terminar y quién confirma los resultados.

**Estado del repositorio al 10 de diciembre de 2026:** versión funcional para pruebas piloto. El código incluye selección global de proyecto, inventarios independientes y cierre con confirmación de los jefes. Su disponibilidad en un entorno concreto depende de aplicar las migraciones, configurar los servicios y desplegar la versión correspondiente. Este README no certifica que esas operaciones se hayan realizado en la base remota.

## Contenido

- [Base para el informe del equipo](#base-para-el-informe-del-equipo)
- [Problema, objetivo y alcance](#problema-objetivo-y-alcance)
- [Organización del trabajo por proyecto](#organización-del-trabajo-por-proyecto)
- [Actores y permisos](#actores-y-permisos)
- [Módulos del sistema](#módulos-del-sistema)
- [Procesos principales](#procesos-principales)
- [Arquitectura y tecnologías](#arquitectura-y-tecnologías)
- [Modelo de datos y seguridad](#modelo-de-datos-y-seguridad)
- [Instalación y configuración](#instalación-y-configuración)
- [Ejecución](#ejecución)
- [Pruebas y validación](#pruebas-y-validación)
- [Estado y limitaciones](#estado-y-limitaciones)
- [Documentación de apoyo](#documentación-de-apoyo)

## Base para el informe del equipo

Este documento sirve como punto de entrada para describir la implementación. Para sustentar el informe, relacionar cada afirmación con el código, una migración o una prueba; las capturas y los resultados de uso real deben corresponder a la versión efectivamente desplegada.

| Apartado del informe | Contenido que puede desarrollarse | Fuentes del repositorio |
| --- | --- | --- |
| Problema y objetivos | Seguimiento de trabajo, responsabilidades, recursos, plazos y aceptación final | Este README y los flujos funcionales |
| Actores y casos de uso | Administrador, jefes, colaboradores, revisores y responsables de materiales | [Usuarios y asignaciones](docs/usuarios-y-asignaciones.md), [modelo de permisos](docs/modelo-permisos.md) |
| Procesos del negocio | Entregas con evidencia, solicitudes, compras, traslados y cierre | `src/features/`, guías funcionales y `supabase/migrations/` |
| Arquitectura | Monolito modular, cliente/servidor, servicios Supabase y correo | `src/app/`, `src/features/`, `src/lib/supabase/`, `Dockerfile` |
| Datos e integridad | Entidades, relaciones, restricciones, RLS y funciones transaccionales | [Migraciones oficiales](supabase/migrations/) |
| Interfaces | Navegación por proyecto, escritorio y móvil | `src/components/layout/`, componentes de `src/features/` y `/vista-previa` |
| Pruebas | Casos automatizados, resultados y pruebas con distintos usuarios | [Pruebas](tests/), [pruebas piloto](docs/pruebas-piloto.md) |
| Conclusiones y pendientes | Funciones implementadas, activación requerida y límites conocidos | [Estado y limitaciones](#estado-y-limitaciones) |

**No confundir implementación con despliegue:** que una migración esté en Git no demuestra que ya esté aplicada en Supabase. Tampoco los datos de ejemplo, el prototipo de `dist/` o una captura de `/vista-previa` demuestran una operación real guardada.

Al preparar la entrega, anotar el commit utilizado, el entorno probado, las migraciones aplicadas y los resultados obtenidos. Algunos documentos históricos describen propuestas o etapas anteriores; ante diferencias, contrastar con el código, las migraciones actuales y sus pruebas. Los números de tablas, rutas o pruebas de documentos antiguos no deben presentarse como un inventario actualizado sin verificarlos.

## Problema, objetivo y alcance

La gestión de un proyecto requiere relacionar actividades, personas, fechas, recursos y decisiones. Si esos registros se manejan separados, se dificulta conocer el avance aprobado, la disponibilidad de materiales, la inversión acumulada y las condiciones necesarias para terminar el proyecto.

El objetivo de Nexo es integrar ese seguimiento y conservar la trazabilidad desde la planificación hasta el cierre confirmado. El alcance implementado incluye:

- Administración de organizaciones, áreas, usuarios, equipos y permisos.
- Planificación de proyectos y tareas con responsables y fechas.
- Reporte y revisión de avances respaldados por evidencias.
- Inventario por proyecto, compras, pedidos, reservas, entregas, devoluciones, consumos, ajustes y traslados.
- Presupuesto de materiales, inversión, ampliaciones y reportes.
- Documentos con acceso restringido y versiones, y diagramas Mermaid.
- Notificaciones, pendientes, alertas y funciones de correo configurables.
- Cierre formal del proyecto y conservación del historial.

No se presenta como un sistema contable completo: los importes de materiales no equivalen a una contabilidad de pagos, mano de obra o servicios.

## Organización del trabajo por proyecto

La jerarquía funcional es **organización → proyecto → equipo, tareas y recursos**.

En **Proyectos**, el usuario pulsa **Entrar al proyecto**. El selector **Proyecto activo** permite cambiar el contexto al navegar. La selección se conserva por usuario y organización en el navegador; no sustituye la autorización de acceso.

Inicio, tareas, inventario, solicitudes, compras, devoluciones, ajustes, cronograma, pendientes, alertas y reportes utilizan ese contexto. Las opciones administrativas de organización conservan su alcance propio. **Vista general de proyectos** permite supervisar información consolidada, sin compartir las existencias entre proyectos.

Cada proyecto gestiona sus almacenes, saldos, reservas, compras, pedidos y movimientos. Un pedido del proyecto A no puede utilizar un almacén del proyecto B. El catálogo de códigos, unidades y tipos se conserva como referencia común de la organización; el saldo y la ficha de inventario —nombre, mínimo y precio local— pueden mantenerse de forma independiente. Pasar existencias de un proyecto a otro exige un traslado registrado.

La migración de independencia conserva los saldos anteriores: atribuye automáticamente un almacén general solo si sus referencias históricas identifican un único proyecto. Los casos ambiguos quedan para conciliación administrativa; no se reparten ni duplican automáticamente.

## Actores y permisos

| Actor o función | Responsabilidad habitual |
| --- | --- |
| Superadministrador | Administrar la plataforma y sus organizaciones |
| Administrador de organización | Gestionar usuarios, áreas, roles, permisos y presupuesto de su organización |
| Jefe de proyecto | Organizar equipo y tareas, supervisar recursos y participar en las decisiones formales del proyecto |
| Colaborador | Ejecutar tareas, presentar evidencias y solicitar o recibir materiales |
| Revisor o supervisor autorizado | Comprobar entregas y validar avances o solicitar correcciones |
| Responsable de materiales / almacenero | Gestionar existencias, reservas, entregas y operaciones de almacén según sus permisos |
| Aprobador / verificador | Resolver las operaciones que correspondan a su autorización |
| Auditor | Consultar la información autorizada sin modificar las operaciones |

Las acciones dependen de los permisos y del alcance asignado: organización, área o proyecto. Los permisos de varios roles se suman; para probar un rol restringido no debe conservarse un rol adicional de administrador.

El permiso para crear proyectos no concede acceso general a todos los proyectos. El jefe puede tener ese permiso por defecto, pero un administrador autorizado puede retirarlo.

El cierre tiene una regla adicional: **deben confirmar todos los jefes activos vinculados al proyecto**. Ser administrador o tener permiso general de gestión no sustituye esa condición. El solicitante del cierre también confirma explícitamente si es uno de los jefes.

## Módulos del sistema

| Módulo / ruta | Función |
| --- | --- |
| Inicio `/` | Indicadores del proyecto activo, cierre, próximos trabajos, revisión de avances y avisos |
| Proyectos `/proyectos` | Alcance, fechas, presupuesto, selección del proyecto y cierre formal |
| Tareas `/tareas` | Asignaciones, calendario, tablero, lista, entregas y revisión de evidencias |
| Cronograma `/cronograma` | Seguimiento temporal de tareas en Gantt o calendario |
| Mis pendientes `/pendientes` | Acciones por realizar, revisar, corregir o aprobar; incluye confirmaciones de cierre y plazo |
| Alertas `/alertas` | Consultar desvíos y situaciones que requieren atención |
| Materiales `/materiales` | Existencias por proyecto y almacén, carga inicial, Excel y balance |
| Compras `/materiales/compras` | Comprobantes, verificación, ingreso al stock y anulaciones |
| Solicitudes `/solicitudes` | Pedido, aprobación, reserva, entrega, recepción y conciliación de materiales |
| Aprobaciones `/aprobaciones` | Revisión y continuación del flujo de solicitudes de materiales |
| Devoluciones `/materiales/devoluciones` | Registro y verificación de materiales devueltos |
| Ajustes y traslados `/materiales/ajustes` | Correcciones de inventario y movimientos entre almacenes |
| Documentos `/documentos` | Acceso autorizado, revisión y versiones de archivos |
| Diagramas `/diagramas` | Edición y consulta interactiva de diagramas Mermaid |
| Reportes `/reportes` | Avance, inversión, inventario y movimientos; exportación CSV según permisos |
| Administración `/administracion` | Usuarios, invitaciones, equipos, asignaciones, roles y organización |
| Perfil `/perfil` | Datos personales; la apariencia se configura desde los controles de la interfaz |
| Sistema `/sistema` | Administración de plataforma para usuarios autorizados |

## Procesos principales

### 1. Tareas, evidencias y supervisión

```text
Asignar → Ejecutar → Reportar avance y adjuntar evidencias
        → Revisar → Aprobar porcentaje o solicitar correcciones
```

El colaborador reporta el avance total que considera alcanzado. El revisor comprueba los criterios y archivos, y valida el porcentaje correspondiente. El 100 % se registra al aprobar la entrega final; el autor no aprueba su propio trabajo. Se conserva el historial de entregas, evidencias y decisiones.

La comprobación automática es orientativa: analiza la descripción y los metadatos de los archivos, no certifica visualmente el trabajo mostrado en una fotografía.

En móvil se puede tomar una foto o elegir archivos desde la galería, revisar las miniaturas antes de enviar y consultar evidencias desde el detalle. Se admiten JPG, PNG, WebP, PDF y videos MP4/WebM, con los límites del formulario: hasta 10 archivos de 50 MB por entrega. La cámara y la subida real requieren una sesión válida y las capacidades del dispositivo.

### 2. Inventario, compras y solicitudes

```text
Carga inicial o compra verificada → Stock del proyecto
Solicitar → Aprobar → Reservar → Entregar → Confirmar recepción
          → Registrar y verificar consumos o devoluciones → Cerrar pedido
```

- La aprobación de un pedido no reserva por sí sola las existencias.
- La reserva compromete disponibilidad; la entrega descuenta stock físico y libera la reserva correspondiente.
- **Disponible = stock físico − reservado.**
- Las compras incluyen comprobante y verificación. La separación de funciones impide que el registrador apruebe su propia compra.
- El sistema contempla entregas parciales, vales, confirmación de recepción, devoluciones y conciliación de consumos.
- Las cargas Excel validan columnas, cantidades, precios y duplicados. Una operación transaccional fallida se revierte completa.
- Los ajustes y traslados conservan sus decisiones e historial. Un traslado tiene solicitud, aprobación, despacho y recepción.

### 3. Presupuesto e inversión

```text
Presupuesto autorizado − inversión registrada = saldo del proyecto
Solicitar ampliación presupuestal → revisar → aprobar o rechazar
```

La compra o carga inicial registra inversión y aumenta existencias. La entrega al colaborador no vuelve a contar ese importe como gasto. Los costos históricos se conservan; los ingresos antiguos sin precio requieren valorización y sustento.

Una compra puede quedar bloqueada por presupuesto según su flujo de verificación. Los ingresos e importaciones también comprueban saldo e integridad antes de completarse. Una ampliación pendiente no aumenta el presupuesto; la aprobación autorizada lo modifica una sola vez.

**La ampliación de presupuesto y la ampliación de plazo son procesos distintos**, con responsables y reglas propios.

### 4. Cierre formal y fechas del proyecto

```text
Trabajo aprobado y pendientes resueltos → Solicitar cierre → En cierre
    → Confirmación de todos los jefes activos → Proyecto cerrado
    → Si hay observaciones: volver a En curso y resolver correcciones
```

El proyecto no se cierra automáticamente al llegar al 100 %, al alcanzar su fecha prevista ni mediante el selector general de estado.

El panel **Cierre y fechas del proyecto** comprueba tareas, entregas, evidencias, pedidos de materiales, compras, devoluciones, consumos, reservas, ajustes, traslados y ampliaciones de plazo pendientes. Debe existir al menos una tarea completada; las canceladas no cuentan como trabajo terminado. Los saldos físicos no reservados no se borran: su conciliación y destino se documentan en el resultado final.

Se registran por separado:

| Fecha | Significado |
| --- | --- |
| Prevista original registrada | Línea base conservada por el sistema |
| Prevista vigente | Plazo actual, incluidas ampliaciones aprobadas |
| Terminación real del trabajo | Fecha declarada y confirmada por los jefes |
| Confirmación final del cierre | Momento en que se completa la aprobación formal |

La comparación indica terminación anticipada, puntual o con retraso. Una aprobación tardía no cambia la fecha real del trabajo. Los proyectos abiertos muestran su vencimiento según el día de Lima.

Las ampliaciones de plazo requieren motivo, fecha propuesta y confirmación de todos los jefes. Se conservan el plazo original y las decisiones. Si cambian los jefes activos durante una solicitud, esta debe renovarse y recoger nuevas confirmaciones.

Durante el cierre y después de cerrarlo se bloquean cambios operativos. Un jefe puede solicitar correcciones o reabrir con un motivo, conservando el historial. Los proyectos completados antes de incorporar esta función no se consideran automáticamente cierres confirmados; pueden requerir regularización.

En proyectos anteriores, la fecha original registrada es la existente al instalar la migración; no se reconstruyen fechas históricas que no se hubieran guardado.

### 5. Documentos y versiones

```text
Cargar → Definir destinatarios → Consultar o revisar
       → Habilitar corrección → Cargar versión nueva → Conservar historial
```

Los documentos se comparten según sus destinatarios y permisos. Seleccionar todo el equipo incorpora a sus integrantes actuales, no automáticamente a quienes ingresen después. Las correcciones conservan versiones e identifican sus responsables.

### 6. Notificaciones y correo

Las notificaciones internas informan asignaciones, decisiones y confirmaciones pendientes. Las decisiones de cierre y ampliación de plazo también aparecen en **Mis pendientes**.

El código incluye invitaciones por correo mediante **Supabase Auth + Resend**, avisos urgentes, convocatorias a reuniones y alertas por tareas retrasadas. No son funciones necesariamente activas en cada instalación: requieren migraciones, variables del servidor, dominio/remitente habilitado y configuración de redirecciones. Las alertas automáticas requieren además un trabajador programado.

Una convocatoria envía un aviso con fecha y hora; no crea por sí sola un evento de calendario. Que Resend acepte un mensaje no demuestra su entrega en el buzón. Consultar [invitaciones](docs/correos-invitaciones.md) y [avisos y alertas](docs/avisos-y-alertas-correo.md).

### 7. Inicio de sesión con Google

El acceso con correo y contraseña puede complementarse con **Continuar con Google**, usando Supabase Auth. No existe registro público: Google verifica la identidad y Nexo comprueba el correo confirmado, la cuenta y el acceso autorizado. Una invitación vigente continúa en su aceptación explícita; el login no asigna roles ni proyectos.

Se preparan `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y `GOOGLE_AUTH_REDIRECT_URL` en el servidor. El proveedor debe habilitarse en Supabase; el comando `npm run auth:google:configure` permite configurarlo desde `.env.local` con un token personal administrativo. La admisión requiere la migración `20261210010000_google_login_access.sql`. Ver [configuración y pruebas de Google](docs/acceso-google.md). La prueba real queda pendiente de credenciales y configuración válidas.

## Arquitectura y tecnologías

| Componente | Tecnología del repositorio |
| --- | --- |
| Aplicación web | Next.js 16.4.6, React 19 y TypeScript |
| Datos | PostgreSQL mediante Supabase; configuración local de PostgreSQL 17 |
| Autenticación y sesión | Supabase Auth e integración SSR |
| Archivos | Supabase Storage |
| Importación de Excel | ExcelJS |
| Diagramas | Mermaid |
| Correo transaccional | Resend, invocado desde el servidor |
| Entorno de ejecución | Node.js 24; Docker y Docker Compose |
| Pruebas | Node Test Runner, TSX y PostgreSQL embebido con PGlite |

Las versiones declaradas se consultan en [package.json](package.json); [package-lock.json](package-lock.json) fija las dependencias instaladas.

Se utiliza un **monolito modular**: las rutas de Next.js coordinan módulos funcionales, componentes de interfaz y acciones del servidor. Los módulos separan dominio, aplicación e infraestructura cuando corresponde; no todos presentan idéntica estructura de carpetas.

```text
Navegador: React + componentes responsivos
    → Next.js: rutas, sesión y acciones del servidor
        → Supabase: Auth, PostgreSQL/RPC, RLS y Storage
        → Resend: envío de correo cuando está configurado
```

```text
src/
├── app/                  Rutas, layouts y estilos
├── components/           Navegación y componentes compartidos
├── features/             Módulos funcionales
│   ├── workspace/        Contexto global, pantallas y carga de datos
│   ├── projects/         Cierre formal, fechas y confirmaciones
│   ├── tasks/            Entregas, evidencias y revisión
│   ├── materials/        Inventario, pedidos y movimientos
│   ├── purchases/        Compras y comprobantes
│   └── ...               Administración, documentos, reportes y otros
├── lib/supabase/          Clientes de navegador, servidor y administración
└── proxy.ts              Renovación de sesión
supabase/
├── migrations/           Fuente oficial del esquema y reglas de negocio
├── sql/                  Utilidades manuales de administración y diagnóstico
├── seed.sql              Datos de semilla
└── config.toml           Configuración local de Supabase
tests/                    Pruebas de lógica, permisos y transacciones
docs/                     Guías funcionales, técnicas y de validación
public/plantillas/         Plantillas Excel descargables
dist/                     Prototipo HTML original; no es la aplicación actual
Dockerfile                Construcción de desarrollo y producción
compose.yaml              Servicios Docker
```

## Modelo de datos y seguridad

Las entidades centrales incluyen organizaciones, miembros, roles, permisos, proyectos, equipos, tareas, entregas y evidencias; materiales, almacenes, saldos, solicitudes, compras y movimientos; documentos y versiones; notificaciones, auditoría y solicitudes de confirmación del proyecto.

El modelo completo y sus relaciones se definen en [las migraciones](supabase/migrations/). El cierre añade `project_signoffs` y `project_signoff_votes`, vinculadas al proyecto, a sus jefes y a cada decisión.

Las operaciones sensibles se comprueban en el servidor y en PostgreSQL mediante funciones RPC, restricciones, triggers y políticas **RLS**. Las transacciones evitan aplicar parcialmente una operación fallida. La auditoría y los historiales permiten seguir cambios y decisiones.

La separación de funciones se aplica a procesos como revisión de tareas, compras y solicitudes de materiales. El cierre es diferente: exige unanimidad de los jefes activos, incluido quien lo solicitó; no exige que un jefe sea sustituido por un administrador ajeno al proyecto.

Las claves privadas se utilizan únicamente en el servidor. Las credenciales de Supabase, Resend y del trabajador programado no deben publicarse en Git.

## Instalación y configuración

### 1. Dependencias y variables

Requisitos: Node.js 24, npm, un proyecto Supabase y, opcionalmente, Docker Desktop con Compose.

```powershell
npm ci
Copy-Item .env.example .env.local
```

Completar `.env.local` a partir de [.env.example](.env.example):

| Variable | Uso |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL pública del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clave pública para la conexión de la web |
| `SUPABASE_SECRET_KEY` | Operaciones administrativas del servidor, como crear cuentas e invitaciones |
| `RESEND_API_KEY` | Envío de correo transaccional |
| `RESEND_FROM_EMAIL` | Remitente de correo; debe corresponder a la configuración del proveedor |
| `NEXO_SITE_URL` | URL base usada para enlaces y redirecciones de correo; configurar la del entorno |
| `CRON_SECRET` | Autorización del trabajador de alertas por correo |

Las variables `NEXT_PUBLIC_*` se incorporan al cliente y a la compilación. **Nunca usar ese prefijo para una clave secreta o `service_role`.** Sin los servicios opcionales configurados, sus funciones pueden quedar deshabilitadas. Reiniciar el servidor o volver a desplegar después de cambiar variables.

### 2. Esquema y cuentas de Supabase

La fuente oficial es [supabase/migrations/](supabase/migrations/), no los antiguos SQL numerados que algunas guías aún mencionan. Para una instalación nueva, aplicar las migraciones en orden de nombre/fecha mediante el flujo de Supabase utilizado por el equipo. Si se utiliza SQL Editor, ejecutar cada archivo completo y mantener un registro de lo aplicado.

En una base existente, identificar primero las migraciones pendientes. **No reinstalar el esquema inicial, ejecutar semillas ni cargar ejemplos sobre datos reales sin revisar su efecto.** No mezclar instalaciones manuales con un historial de CLI sin reconciliarlos.

Migraciones recientes que deben verificarse para las últimas funciones:

| Archivo | Función |
| --- | --- |
| [20261127000000_email_invitations.sql](supabase/migrations/20261127000000_email_invitations.sql) | Invitaciones por correo |
| [20261127010000_password_recovery_and_project_removal.sql](supabase/migrations/20261127010000_password_recovery_and_project_removal.sql) | Recuperación y retiro de integrantes |
| [20261207000000_project_email_alerts.sql](supabase/migrations/20261207000000_project_email_alerts.sql) | Avisos y alertas por correo |
| [20261209000000_project_inventory_isolation.sql](supabase/migrations/20261209000000_project_inventory_isolation.sql) | Independencia de inventarios por proyecto |
| [20261210000000_project_formal_closure.sql](supabase/migrations/20261210000000_project_formal_closure.sql) | Cierre formal, confirmaciones y ampliaciones de plazo |
| [20261212010000_purchase_material_intake.sql](supabase/migrations/20261212010000_purchase_material_intake.sql) | Registro unificado de ingresos: alta de materiales y compra en una transacción |

Esta tabla no reemplaza las migraciones anteriores. La presencia del archivo en el repositorio no implica que esté aplicada en la base de datos utilizada por el equipo.

Las utilidades manuales están en [supabase/sql/](supabase/sql/):

- `02_crear_administrador.sql`: vincular una cuenta ya creada en Supabase Auth con la organización inicial.
- `03_verificar_instalacion.sql`: consultas de diagnóstico.
- `04_datos_ejemplo.sql`: ejemplos opcionales.
- `12_activar_superadministrador.sql`: designar la cuenta de superadministración, después de revisar sus datos.

Configurar también las URLs autorizadas de autenticación según el entorno. La contraseña de PostgreSQL no es la contraseña de un usuario de Nexo.

Docker ejecuta la aplicación web: **no aplica automáticamente las migraciones de Supabase**.

## Ejecución

### Desarrollo con Node.js

```powershell
npm run dev
```

Abrir [http://localhost:3000](http://localhost:3000). Los usuarios deben estar creados y vinculados a la organización o proyecto. `/vista-previa` utiliza datos ilustrativos y no guarda operaciones reales.

### Aplicación compilada con Docker

```powershell
docker compose --env-file .env.local up --build app
```

### Desarrollo con Docker

```powershell
docker compose --env-file .env.local --profile desarrollo up --build desarrollo
```

Elegir una modalidad a la vez: ambas utilizan por defecto el puerto 3000. Para detener:

```powershell
docker compose --env-file .env.local --profile desarrollo down
```

La configuración utiliza salida **standalone** de Next.js. El Dockerfile prepara el servidor compilado, los recursos estáticos y `public/`; `npm run start` no debe confundirse con el procedimiento de empaquetado standalone. Consultar [Docker](docs/docker.md) para compartir el entorno y acceder desde otro equipo.

## Pruebas y validación

Comandos del repositorio:

```powershell
npm run typecheck
npm test
npm run build
```

Si el entorno Windows impide crear los enlaces internos que utiliza Turbopack, se dispone de la alternativa de compilación con Webpack:

```powershell
npm run build -- --webpack
```

**Validación relacionada con la evolución más reciente, 10 de diciembre de 2026:** 21 pruebas seleccionadas aprobadas y compilación de producción con Webpack correcta. No es un conteo de toda la suite. El panel de cierre se revisó visualmente en escritorio y a 390 px en la vista previa; sus reglas y confirmaciones se comprobaron con PostgreSQL en PGlite, no ejecutando cierres sobre la base remota.

Pruebas de referencia:

| Archivo | Comportamiento comprobado |
| --- | --- |
| [project-closure.test.ts](tests/project-closure.test.ts) | Fechas de Lima, pendientes, unanimidad, cierre, bloqueo, reapertura y ampliaciones |
| [project-inventory-isolation.test.ts](tests/project-inventory-isolation.test.ts) | Almacenes propios, rechazo de cruces, saldos y traslado explícito |
| [workspace-project-context.test.ts](tests/workspace-project-context.test.ts) | Selección del proyecto y filtrado del resumen, inventario y solicitudes |
| [task-progress.test.ts](tests/task-progress.test.ts) | Avance aprobado y reglas de entrega y revisión |
| [pending-actions.test.ts](tests/pending-actions.test.ts) | Pendientes, permisos y separación de funciones |
| [purchase-voucher.test.ts](tests/purchase-voucher.test.ts) | Comprobantes, duplicados, verificación y reversión |
| [workspace-selection.test.ts](tests/workspace-selection.test.ts) | Persistencia de selección y aislamiento entre organizaciones |

Las pruebas de PostgreSQL usan una base embebida y no modifican el Supabase remoto. Las pruebas de correo no envían mensajes reales. Para validar el uso real, seguir [pruebas piloto](docs/pruebas-piloto.md) y registrar cuentas, roles, proyecto, pasos, resultado esperado y resultado obtenido.

## Estado y limitaciones

| Situación | Estado que debe reflejar el informe |
| --- | --- |
| Gestión de proyectos, tareas, materiales y documentación | Implementada; requiere esquema y permisos configurados |
| Selección global e inventario independiente | Implementados; verificar la migración de independencia en el entorno de entrega |
| Cierre formal y ampliación de plazo | Implementados y probados; la activación en Supabase requiere aplicar su migración |
| Experiencia móvil | Adaptaciones verificadas en navegador; probar cámara y subida real en dispositivos con sesión conectada |
| Correo e invitaciones | Código implementado; disponibilidad condicionada por configuración y servicios externos |
| Alertas automáticas por correo | Requieren trabajador programado y secreto del servidor |
| Comprobación automática de evidencias | Orientativa; no reemplaza la revisión humana |
| Inventarios históricos compartidos | Los casos ambiguos necesitan conciliación administrativa |
| Proyectos antiguos marcados como completados | No equivalen a un cierre formal confirmado; pueden requerir regularización |
| Docker y despliegue del equipo | Existen archivos de configuración; registrar por separado su construcción, ejecución y prueba en el entorno de entrega |
| Alcance financiero | Seguimiento de inversión de materiales; no contabilidad completa ni procesamiento de pagos |

No se incluyen en este documento afirmaciones de aceptación por usuarios, uso en producción, métricas de mejora o resultados académicos que no hayan sido medidos por el equipo.

## Documentación de apoyo

| Documento | Contenido |
| --- | --- |
| [Cierre formal](docs/cierre-proyectos.md) | Activación, reglas, fechas y recorrido de demostración |
| [Materiales](supabase/GUIA_MATERIALES.md) | Inventario, Excel, pedidos e independencia por proyecto |
| [Entregas de tareas](supabase/GUIA_ENTREGAS_TAREAS.md) | Avances, evidencias y supervisión |
| [Inversión y presupuesto](supabase/GUIA_INVERSION_PRESUPUESTO.md) | Balance, costos y ampliaciones presupuestales |
| [Usuarios y asignaciones](docs/usuarios-y-asignaciones.md) | Cuentas, equipos y tareas |
| [Permisos de proyectos](supabase/GUIA_PERMISOS_PROYECTOS.md) | Alcance y creación de proyectos |
| [Modelo de permisos](docs/modelo-permisos.md) | Organización de autorizaciones |
| [Documentos](GUIA_DOCUMENTOS.md) | Destinatarios y versiones |
| [Invitaciones por correo](docs/correos-invitaciones.md) | Configuración y límites de las invitaciones |
| [Avisos y alertas por correo](docs/avisos-y-alertas-correo.md) | Reuniones, avisos y trabajador programado |
| [Supabase](docs/conectar-supabase.md) | Conexión y administración inicial; contrastar referencias históricas con `supabase/migrations/` |
| [Docker](docs/docker.md) | Ejecución y colaboración entre equipos |
| [Pruebas piloto](docs/pruebas-piloto.md) | Recorridos de validación con usuarios |
| [Arquitectura](docs/arquitectura.md) | Contexto técnico; contrastar las reglas generales con las excepciones específicas del cierre descritas aquí |

Los usuarios finales acceden desde el navegador a la URL publicada de Nexo; no necesitan instalar Node.js ni Docker.

### Ingresos de materiales: compras y reposiciones

Desde Inventario → **Registrar ingreso**, o desde **Ingresos** en el menú, se registran compras y reposiciones con su comprobante en un solo módulo. El selector permite elegir una ficha existente o crear un material con código, nombre, unidad y clasificación. Para un material existente se sugiere el costo del almacén seleccionado o, si no existe, el costo de referencia del catálogo; siempre es editable según el comprobante. La cantidad corresponde únicamente al ingreso nuevo.

La ficha nueva y la compra se guardan en una transacción: si falla el registro, no queda un material creado parcialmente. Crear materiales requiere permiso de catálogo. Guardar un borrador o enviar a verificación no aumenta existencias: la aprobación independiente de la compra registra el movimiento y el costo. Una reposición conserva su comprobante, cantidad y precio, sin reemplazar compras anteriores. Los reintentos del mismo formulario no duplican el ingreso.

La opción **Existencias previas / stock inicial** del mismo módulo se reserva para materiales que ya estaban en el almacén antes del uso del sistema. No debe emplearse para cargar una compra que se verificará después. El Kardex conserva los movimientos iniciales y las compras verificadas por almacén/proyecto.

Para habilitar el alta desde compras en una base existente, aplicar `20261212010000_purchase_material_intake.sql` después de las migraciones anteriores y desplegar el código. Validación: `tests/material-intake.test.ts` cubre alta atómica, autorización, comprobante obligatorio, reintentos, verificación independiente, reposición e inventarios por proyecto. Las pruebas locales no acreditan que la migración esté aplicada en Supabase remoto.

### Exportación de reportes

En Reportes, seleccionar el tipo, proyecto y filtros y usar **Exportar Excel**, **Exportar PDF** o **Exportar CSV**. Se exportan todas las filas filtradas, no solo la página visible, respetando el permiso `report.export` de cada proyecto incluido. La exportación se deshabilita mientras se cargan datos, si existen errores, si el período es inválido o si no hay filas.

Excel genera un archivo `.xlsx` con hojas Información y Datos, valores numéricos editables, encabezados fijos y autofiltro. El PDF incluye contexto del reporte, filtros, fecha de generación en Lima, tabla paginada y numeración de páginas. Estas exportaciones no requieren una migración nueva. Se validan con `tests/report-export.test.ts` y `tests/report-rows.test.ts`.

### Valorización de ingresos importados desde inventario

En Inventario y kardex → Actualizar material → **Precios históricos / Excel** se consultan los ingresos del material en el proyecto seleccionado. Cada ingreso pendiente muestra fecha, cantidad y almacén y permite a un administrador autorizado registrar su precio unitario histórico y sustento. La operación utiliza `budget.value`, conserva los permisos y controles del balance y no modifica las existencias. No asume que el precio actual de referencia coincida con una compra antigua ni sobrescribe ingresos ya valorizados. No requiere una nueva migración si el balance de presupuesto ya está instalado.

### Atender alertas desde su registro

El botón **Atender** lleva al registro y proyecto de la alerta. Stock bajo abre una compra/reposición con el material y almacén seleccionados y la cantidad pendiente de indicar; si el usuario no tiene permiso de compras, abre la ficha del inventario. Las tareas abren su detalle o revisión, las solicitudes abren la acción disponible según su estado y permisos, las compras pendientes quedan localizadas por comprobante y los documentos abren su detalle. Presupuesto al límite lleva al balance del proyecto. No se ejecuta ninguna corrección ni aprobación al navegar; el usuario completa y confirma la operación. Los enlaces no reemplazan la validación de permisos del servidor.

Los destinos se validan en `tests/alert-target.test.ts`, junto con las pruebas de selección de proyecto y acciones permitidas de solicitudes. No requiere una nueva migración.
