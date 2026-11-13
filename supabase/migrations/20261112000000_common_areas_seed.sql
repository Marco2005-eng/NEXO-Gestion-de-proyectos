-- Semilla idempotente de áreas comunes estándar para organizaciones activas.
with comunes(code, name, description) as (
  values
    ('TECNOLOGIA', 'Tecnología', 'Sistemas, redes, infraestructura y transformación digital.'),
    ('FINANZAS', 'Finanzas', 'Presupuestos, tesorería y planificación financiera.'),
    ('LOGISTICA', 'Logística', 'Compras, almacenes, materiales y distribución.'),
    ('INGENIERIA-CIVIL', 'Ingeniería civil', 'Obras, construcción e infraestructura física.'),
    ('RECURSOS-HUMANOS', 'Recursos humanos', 'Personal, capacitación y desarrollo del equipo.'),
    ('OPERACIONES', 'Operaciones', 'Ejecución y coordinación de procesos operativos.'),
    ('ADMINISTRACION', 'Administración', 'Gestión administrativa y servicios internos.'),
    ('COMERCIAL', 'Comercial y ventas', 'Ventas, atención al cliente y desarrollo comercial.'),
    ('MARKETING', 'Marketing y comunicaciones', 'Publicidad, comunicación y posicionamiento.'),
    ('CALIDAD-SEGURIDAD', 'Calidad y seguridad', 'Control de calidad, prevención y seguridad laboral.')
)
insert into public.areas(organization_id, code, name, description, is_active)
select o.id, c.code, c.name, c.description, true
from public.organizations o
cross join comunes c
where o.deleted_at is null
  and not exists (
    select 1
    from public.areas a
    where a.organization_id = o.id
      and (
        a.code = c.code
        or translate(lower(btrim(a.name)), 'áéíóúüñ', 'aeiouun') = translate(lower(c.name), 'áéíóúüñ', 'aeiouun')
      )
  )
on conflict (organization_id, code) do nothing;
