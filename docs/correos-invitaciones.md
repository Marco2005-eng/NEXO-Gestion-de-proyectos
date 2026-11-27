# Invitaciones por correo de Nexo

El servidor de Next.js genera enlaces de Supabase Auth con `generateLink()` y envía los mensajes por la API de Resend. No utiliza el proveedor SMTP integrado de Supabase.

## Puesta en producción

1. Ejecutar en SQL Editor **del proyecto Supabase de Nexo** el archivo `supabase/migrations/20261127000000_email_invitations.sql` completo. La migración crea una tabla, índices, políticas y funciones nuevas; no modifica datos de proyectos ni membresías existentes. Ejecutarla una sola vez (o mediante `supabase db push` si ya se usa ese flujo).
2. En el proyecto Vercel de Nexo mantener las variables de servidor `RESEND_API_KEY` y `SUPABASE_SECRET_KEY`, además de la URL y publishable key habituales de Supabase. No exponer claves con `NEXT_PUBLIC_`.
3. Valores opcionales con estos predeterminados: `NEXO_SITE_URL=https://nexo.mundosubs.net.pe` y `RESEND_FROM_EMAIL=Nexo <invitaciones@correo.nexo.mundosubs.net.pe>`. Para pruebas locales de enlaces se puede usar `NEXO_SITE_URL=http://localhost:3000`.
4. En Supabase, Authentication > URL Configuration: Site URL `https://nexo.mundosubs.net.pe` y Redirect URLs `https://nexo.mundosubs.net.pe/aceptar-invitacion`. No hace falta SMTP. Desactivar el seguimiento de clics de Resend para este dominio de autenticación.
5. Subir el código y desplegar nuevamente en Vercel. Reiniciar `npm run dev` para recargar variables locales.
6. Abrir Administración > Invitaciones, invitar a un correo de prueba autorizado, comprobar que llega el correo, abrir el enlace en una ventana privada, verificarlo y aceptar. Confirmar el rol y el proyecto de destino. Probar también un usuario existente: conserva su contraseña y otros accesos.

## Comportamiento y límites

- Se requieren `user.invite` y `project.manage` en el proyecto elegido. Los roles distintos de Colaborador requieren también `access.manage`. No se invita como administrador de organización.
- Las membresías y roles se asignan solo en una operación transaccional al aceptar; nunca por recibir o abrir el correo.
- Los enlaces requieren una interacción POST para verificar el token: una visita GET de un escáner de correo no lo consume.
- Solo la cuenta vinculada al correo invitado acepta. Cada reenvío incrementa la versión; la anterior deja de conceder acceso al proyecto.
- La invitación vence en una hora. El token de Supabase también puede vencer; un enlace vencido requiere reenvío.
- Espera mínima de un minuto entre reenvíos, máximo cinco intentos por invitación y control de volumen por remitente en BD. Se aplican además las cuotas de Resend y las reglas de Supabase Auth.
- `Enviada` significa que Resend aceptó el mensaje, no garantiza su entrega al buzón. Los rebotes se consultan en Resend; todavía no hay webhook de seguimiento de entrega.
- Si el envío falla, el historial permite reintentarlo. No se borran cuentas ni se conceden roles para compensar un fallo de correo.
- La lista muestra las últimas 100 invitaciones que el usuario tiene permiso de administrar.

## Diseño

Plantilla HTML con tablas, estilos inline, fondo claro y azul de Nexo; incluye versión de texto, datos de organización/proyecto/rol, llamada a la acción y enlace alternativo. No utiliza fuentes remotas, imágenes rastreadoras ni SVG dentro del correo. El favicon web sí es SVG (`src/app/icon.svg`).

## Validación automatizada

`npx tsx --test tests/email-invitations.test.ts tests/email-invitation-send.test.ts tests/db-cleanup-performance.test.ts`

La prueba de BD usa PGlite y aplica todas las migraciones. Ninguna prueba envía correos reales.
