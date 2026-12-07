# Avisos y alertas por correo

## Funcionalidad

En **Inicio → Avisos por correo**, quien tenga `project.manage` en el proyecto puede redactar un aviso urgente o una convocatoria a reunión, elegir los integrantes destinatarios y consultar los últimos 20 envíos. Este es el permiso que utilizan por defecto el administrador y el jefe de proyecto. Si se concede a otro rol, ese rol también podrá enviar avisos en su alcance.

El jefe escribe el asunto y el mensaje. Las reuniones requieren una fecha y hora futura en **America/Lima**; el mensaje se envía al crear el aviso, no al llegar la hora de la reunión. El lugar, enlace y agenda se incluyen en el texto libre. No se adjunta una invitación de calendario.

Cada integrante recibe un correo individual, sin revelar al resto los correos del equipo. Solo se admiten integrantes activos del proyecto. Máximo 100 destinatarios por aviso, 20 avisos por remitente en 24 horas y un minuto entre avisos nuevos. Un reintento del mismo formulario conserva su identificador y no crea otro mensaje.

El trabajador revisa tareas no eliminadas cuyo vencimiento sea **anterior al día actual de Lima**, coherente con el cronograma de Nexo. Se prioriza `due_date`; en su ausencia se usa la fecha local de `due_at`. A partir de las 8:00 a. m. genera una alerta diaria por tarea para sus responsables (`responsible_id` y asignaciones de tipo `responsible`, sin duplicar personas). Los colaboradores, revisores y observadores no reciben estas alertas salvo que también sean responsables. No alerta proyectos completados o cancelados ni tareas completadas o canceladas. Una tarea en revisión sigue pendiente hasta su validación y puede generar una alerta por retraso.

Antes de despachar cada correo se revisan otra vez las membresías, el correo vigente, el estado del proyecto y los permisos del remitente. Las alertas también comprueban la tarea y su fecha: si se completó, se eliminó, se reprogramó o cambió el responsable, se cancela el envío que ya no corresponde. Una alerta del día anterior no se envía como si fuera actual.

## Activación en el servidor

1. Aplicar `supabase/migrations/20261207000000_project_email_alerts.sql` en el proyecto Supabase de Nexo. No reinstalar el esquema inicial ni ejecutar la migración contra otro proyecto.
2. Configurar `RESEND_API_KEY`, `SUPABASE_SECRET_KEY`, `RESEND_FROM_EMAIL` y `NEXO_SITE_URL`, reutilizando el dominio verificado de invitaciones. Configurar además **CRON_SECRET** con un secreto aleatorio largo, únicamente en el servidor.
3. Desplegar el código y programar una llamada **GET cada 5 minutos** a `https://<dominio-nexo>/api/cron/project-mail` con la cabecera `Authorization: Bearer <CRON_SECRET>`. La ruta rechaza peticiones sin el secreto correcto y no devuelve destinatarios ni contenidos.
4. En Vercel Pro o un plan que admita esa frecuencia, incorporar `crons` de `docs/ejemplos/vercel-project-mail.json` a `vercel.json` en la raíz, conservando las demás opciones existentes. Vercel agrega la autorización usando la variable `CRON_SECRET`. En Vercel Hobby, que limita los Cron Jobs a una ejecución diaria, usar un programador externo que admita la cabecera y la frecuencia necesaria. No agregar el ejemplo de 5 minutos directamente a un proyecto Hobby: impediría desplegar. La configuración se entrega como ejemplo para no imponer un plan de pago al proyecto.
5. Verificar los primeros avisos con destinatarios de prueba elegidos expresamente y comprobar el historial. La implementación y las pruebas automatizadas no envían correos reales ni ejecutan la migración remota por sí solas.

Sin el programador, los avisos manuales intentan enviar hasta 25 correos durante la petición y el botón **Procesar pendientes** permite continuar los que estén listos. Las alertas automáticas y la continuación en segundo plano requieren completar el paso 3. El trabajador procesa hasta 25 destinatarios o unos 40 segundos por ejecución, por lo que los equipos grandes pueden requerir varias ejecuciones. Genera hasta 200 alertas nuevas por pasada y continúa las demás en la siguiente. La capacidad debe ajustarse a las cuotas de Resend y al volumen de proyectos.

## Estados y reintentos

- **Aceptado**: Resend aceptó el correo y devolvió su identificador. No garantiza entrega al buzón. Los rebotes y el spam se revisan en el proveedor; esta funcionalidad no incorpora un webhook de entrega.
- **Pendiente**: espera procesamiento, tiene un envío en curso o espera un reintento temporal.
- **Fallido**: error permanente del proveedor o límite de reintentos alcanzado.
- **Cancelado**: el destinatario, remitente, reunión o tarea ya no cumple las condiciones para enviar.

Cada destinatario tiene una clave de idempotencia estable y un arrendamiento en BD para evitar que dos trabajadores lo procesen simultáneamente. Un fallo temporal, de red o de confirmación se reintenta con el mismo identificador, con al menos 5 minutos de espera, hasta 5 intentos. No se reenvía después de 20 horas desde el primer intento, manteniéndose dentro de la ventana de idempotencia del proveedor. El contenido, proyecto y remitente quedan guardados como estaban al crear el aviso.

El historial no permite reenviar automáticamente los fallidos definitivos: primero se debe revisar la causa y confirmar en Resend si hubo aceptación antes de redactar un nuevo aviso. Los límites y estados se controlan en BD, no solo en la interfaz.

## Validación

`npx tsx --test tests/project-mail.test.ts tests/db-cleanup-performance.test.ts`

Las pruebas usan PostgreSQL local con PGlite y un proveedor simulado. Cubren permisos, separación de proyectos, pertenencia al equipo, doble envío, arrendamientos, reintentos, horarios, fechas en Lima, escape HTML y exclusión de tareas reprogramadas. No necesitan credenciales reales.

Referencias técnicas consultadas: [claves de idempotencia de Resend](https://resend.com/docs/dashboard/emails/idempotency-keys), [límites de Cron Jobs de Vercel](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing).
