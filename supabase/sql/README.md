# Scripts manuales de utilidad (`supabase/sql/`)

> **Fuente única de verdad del esquema:** todas las migraciones oficiales viven en [`supabase/migrations/`](../migrations/).  
> Los scripts duplicados de instalación/migración que antes estaban aquí fueron retirados para evitar desincronizaciones.

Esta carpeta conserva únicamente scripts manuales opcionales para ejecutar en el SQL Editor de Supabase:

- `02_crear_administrador.sql`: crea la organización inicial y asigna el rol administrador a un usuario ya registrado en `auth.users`.
- `03_verificar_instalacion.sql`: consultas de diagnóstico para comprobar tablas, roles y funciones instaladas.
- `04_datos_ejemplo.sql`: carga datos de demostración idempotentes.
- `12_activar_superadministrador.sql`: habilita un usuario en `public.platform_administrators`.
