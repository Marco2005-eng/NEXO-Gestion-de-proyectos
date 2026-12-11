# Continuar con Google: configuración local y Vercel

Se utiliza Google OAuth mediante Supabase Auth, conservando las sesiones y las políticas RLS de Nexo. El ID y el secreto en Vercel no habilitan por sí solos el proveedor remoto: hay que configurarlo una vez en Supabase, manualmente o con el comando de este repositorio.

## 1. Variables locales

En `.env.local` ya están preparados los campos vacíos, si ese archivo existe. Completar:

```dotenv
GOOGLE_CLIENT_ID=tu-cliente.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=tu-secreto
GOOGLE_AUTH_REDIRECT_URL=http://localhost:3000/auth/callback
```

Mantener también las variables públicas de Supabase habituales. Las tres variables de Google se leen solo en el servidor; ninguna lleva `NEXT_PUBLIC_`. El botón aparece cuando la configuración está completa. Reiniciar `npm run dev` después de completarla.

## 2. Cliente de Google y Supabase

Crear un cliente OAuth de tipo **Aplicación web** en Google Cloud. En las URI de redirección autorizadas de Google colocar el callback de **Supabase**, no el de la aplicación:

```text
https://<referencia-del-proyecto>.supabase.co/auth/v1/callback
```

En cambio, `http://localhost:3000/auth/callback` es el retorno **de Supabase a Nexo** y debe estar autorizado en Supabase.

### Opción A: configurar desde las variables

Agregar temporalmente a `.env.local` un token personal de Supabase Management API:

```dotenv
SUPABASE_ACCESS_TOKEN=token-personal-de-supabase
# Solo si se utiliza un dominio personalizado de Supabase:
SUPABASE_PROJECT_REF=referencia-del-proyecto
# Opcional: conservar también un retorno de producción exacto:
GOOGLE_AUTH_ADDITIONAL_REDIRECT_URLS=https://tu-dominio/auth/callback
```

El token personal se obtiene en la configuración de la cuenta de Supabase. Es distinto de la Secret key y no hace falta subirlo a Vercel. Después ejecutar:

```powershell
npm run auth:google:configure
```

El comando habilita Google con el ID y el secreto, agrega los retornos a la lista existente, mantiene la comprobación de nonce y **deshabilita el registro público**. No cambia Site URL ni elimina los retornos de invitación o recuperación. No imprime tokens ni secretos. Solo se ejecuta al configurarlo; no forma parte del inicio de sesión ni del build. La preparación del código no ejecuta este comando contra el proyecto remoto.

### Opción B: configurar manualmente

En Supabase → Authentication → Google, habilitar el proveedor y guardar el mismo Client ID y Client Secret. Mantener activa la comprobación de nonce. En URL Configuration, agregar el retorno exacto de Nexo. Deshabilitar **Allow new users to sign up**, porque Nexo admite cuentas creadas por administración o preparadas mediante invitación, no registro público.

## 3. Aplicar la comprobación de acceso

Aplicar, después de las migraciones anteriores:

```text
supabase/migrations/20261210010000_google_login_access.sql
```

La función de acceso consulta exclusivamente al usuario autenticado. Requiere correo confirmado y cuenta no bloqueada; permite cuentas con membresía activa en una organización vigente o administradores de plataforma autorizados. Una invitación enviada, vigente, vinculada al mismo usuario y correo lleva a **Aceptar invitación**. No acepta la invitación, no agrega membresías y no asigna roles.

Un correo desconocido, una invitación vencida, revocada o de otra cuenta no conceden acceso. La suspensión tampoco se sustituye por un nuevo login con Google. Si falla la comprobación, se cierra la sesión local creada durante el intento. El acceso existente con contraseña permanece disponible y no se modifica su flujo.

Las invitaciones ya preparan la cuenta en Supabase Auth mediante el servidor. El destinatario debe aceptar explícitamente el acceso al proyecto; cuando la invitación requiere una contraseña inicial, se conserva ese paso de su flujo actual.

## 4. Prueba local

1. Tener una cuenta autorizada cuyo correo sea el de la cuenta de Google a utilizar.
2. Configurar el proveedor y los retornos, aplicar la migración y reiniciar Nexo.
3. Pulsar **Continuar con Google**, elegir la cuenta y comprobar el retorno a Nexo.
4. Probar una invitación pendiente con otra cuenta: debe pedir aceptación y no asignar acceso automáticamente.
5. Probar un correo no autorizado y otro con membresía suspendida: no deben acceder.
6. Probar cancelación, inicio por contraseña y selección del proyecto.

Si el cliente de Google está en modo de prueba, incluir las cuentas de prueba en su audiencia. No hay una prueba real completada hasta utilizar credenciales válidas y confirmar el recorrido en Google y Supabase.

## 5. Vercel

Configurar como variables de servidor del entorno correspondiente:

```dotenv
GOOGLE_CLIENT_ID=el-mismo-id-configurado-en-supabase
GOOGLE_CLIENT_SECRET=el-mismo-secreto
GOOGLE_AUTH_REDIRECT_URL=https://tu-dominio/auth/callback
```

Agregar ese retorno exacto a la configuración de Supabase, sin reemplazar los retornos anteriores; se puede ejecutar el comando con `GOOGLE_AUTH_ADDITIONAL_REDIRECT_URLS` para autorizar local y producción. Desplegar nuevamente en Vercel. El callback registrado en Google sigue siendo el de Supabase. No se necesitan comodines para dominios de preview; autorizar solo los dominios de prueba elegidos.

No subir `.env.local`, el secreto de Google ni el token personal a Git. No incluir `SUPABASE_ACCESS_TOKEN` en el despliegue normal.

## Validación automatizada

```powershell
npx tsx --test tests/google-login.test.ts tests/google-setup.test.ts tests/google-login-access.test.ts
```

Las pruebas simulan OAuth y la Management API, y validan la autorización en PGlite. No contactan Google ni cambian la configuración remota.

Referencias: [Google en Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [Management API](https://supabase.com/docs/reference/api/v1-update-auth-service-config).
