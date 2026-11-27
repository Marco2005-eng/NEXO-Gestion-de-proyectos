# Recuperación de contraseña y retiro del equipo

## Activación

1. En SQL Editor del proyecto Supabase de **Nexo**, ejecutar completo `supabase/migrations/20261127010000_password_recovery_and_project_removal.sql` una sola vez. Requiere la migración anterior de invitaciones, ya utilizada por Nexo. Crea tablas privadas de recuperación, índices y funciones nuevas, y refuerza la validación de asignaciones. No elimina cuentas ni miembros existentes.
2. En Authentication > URL Configuration conservar la Site URL de Nexo y agregar a Redirect URLs: `https://nexo.mundosubs.net.pe/restablecer-contrasena`. Conservar también la URL de aceptación de invitaciones.
3. No se necesitan variables nuevas: utiliza `RESEND_API_KEY`, `SUPABASE_SECRET_KEY` y los ajustes opcionales de remitente y URL ya documentados.
4. Subir el código y esperar al despliegue Ready en Vercel. Reiniciar el servidor local si se desea probar allí. Los enlaces usan la URL pública configurada en `NEXO_SITE_URL`.

## Recuperación

Desde «¿Olvidaste tu contraseña?» el usuario solicita un enlace. Supabase genera el token de tipo recovery y Resend entrega un correo con los colores de Nexo. No usa SMTP de Supabase.

Abrir el enlace muestra un botón de verificación: un GET automático de un escáner no consume el token. Al verificar, se establece una sesión y un permiso de cambio de un solo uso, vinculado a la cuenta y válido diez minutos. El cambio requiere dos contraseñas coincidentes de 10 a 128 caracteres. Después solicita cierre global de sesiones e invita a iniciar sesión de nuevo; los JWT ya emitidos siguen las reglas de vencimiento de Supabase.

Las respuestas públicas no identifican qué correos tienen cuenta. Se limitan las solicitudes en la BD (espera de un minuto, tres por correo por hora, diez por IP por hora y cien por hora en total). Solo se almacenan hashes de correo e IP para ese control. Se eliminan registros antiguos al tramitar solicitudes. Las claves, tokens y contraseñas nunca se incluyen en mensajes de error.

El ojito permite mostrar u ocultar el valor que se escribe en inicio de sesión, aceptación de invitación, registro administrativo y nueva contraseña. No recupera contraseñas almacenadas.

## Quitar personas

Administración > Equipo por proyecto > Quitar del proyecto. Requiere permiso `project.manage`. Para retirar roles de proyecto distintos de Colaborador también se necesita `access.manage`.

El diálogo explica las consecuencias y requiere confirmación. Si la persona tiene tareas abiertas como responsable, colaborador o revisor, primero se reasignan. No permite auto-retiro, retirar al jefe/patrocinador designado sin reemplazo ni quitar al último jefe activo.

La operación marca la salida del equipo, vence todos los roles de ese proyecto (incluidos los programados para el futuro), cancela invitaciones pendientes al mismo proyecto y registra auditoría. Conserva la cuenta, la membresía organizacional, tareas cerradas, entregas, evidencias, comentarios y accesos de otros proyectos. Los permisos heredados de organización o área permanecen y el resultado lo indica.

## Validación

`npx tsx --test tests/password-recovery.test.ts tests/project-removal-recovery-db.test.ts tests/email-invitations.test.ts tests/db-cleanup-performance.test.ts`

Para la prueba real, después de publicar: solicitar recuperación con un correo propio autorizado; abrir el enlace, elegir la contraseña manualmente, iniciar sesión con ella y comprobar el mensaje de éxito. Probar el retiro con un miembro de demostración sin tareas abiertas y verificar otro proyecto. Las pruebas automatizadas no envían correos reales ni cambian contraseñas de usuarios reales.
