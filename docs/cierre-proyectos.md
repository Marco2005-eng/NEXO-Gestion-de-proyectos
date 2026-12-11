# Cierre formal de proyectos

## Habilitación antes de la entrega

1. Aplicar las migraciones existentes y después `supabase/migrations/20261210000000_project_formal_closure.sql` en el SQL Editor de Supabase. Es transaccional y conserva los proyectos e historiales existentes.
2. Publicar la versión actual de la aplicación.
3. En Administración → Equipo, comprobar que cada jefe tiene el rol Jefe de proyecto en ese equipo, que sigue vinculado y que su cuenta está activa. Para el responsable principal también se puede usar Organización → Responsables de proyectos. El administrador no puede sustituir sus confirmaciones si no es jefe asignado.
4. Abrir el proyecto y revisar **Cierre y fechas del proyecto**. También aparece en Inicio cuando hay un proyecto seleccionado.

## Demostración

- Con una tarea incompleta, comprobar que el panel explica por qué no permite solicitar cierre.
- Terminar y aprobar el 100% de las tareas. Las que requieren evidencias deben tener entrega final con evidencia, aprobada por otra persona. Las tareas canceladas no cuentan como terminadas; debe existir al menos una completada.
- Cerrar o cancelar los pedidos pendientes, verificar devoluciones y consumos, resolver compras, reservas, ajustes y traslados. Los saldos físicos no reservados no se borran: documentar su conciliación y destino en el resumen final. Quedan en consulta tras el cierre; para moverlos después se requiere reabrir.
- Como jefe, indicar la fecha en que terminó realmente el trabajo y describir el resultado. Esa fecha no puede ser futura ni anterior al inicio registrado.
- Solicitar el cierre: pasa a **En cierre** y se notifica a todos los jefes. Cada decisión pendiente también aparece en **Mis pendientes**. No se registran nuevos trabajos o movimientos mientras se confirma.
- Cada jefe inicia sesión con su cuenta, revisa y confirma. El solicitante también debe confirmar explícitamente. Con dos jefes, una confirmación no basta.
- La última confirmación cambia a **Completado / Proyecto cerrado**. Se guardan por separado la fecha real de trabajo y la fecha/hora de confirmación. Una aprobación tardía no añade retraso a la entrega real.
- Un jefe puede pedir correcciones con un motivo. El proyecto vuelve a En curso; la siguiente solicitud recoge confirmaciones nuevas. Si cambian los jefes activos, se debe renovar la solicitud.

## Fechas e historial

La fecha prevista vigente se compara con la terminación real para indicar adelanto, puntualidad o días de retraso. En proyectos abiertos se informa si el plazo está vencido. Las fechas usan el día de Lima.

Las ampliaciones se solicitan con una nueva fecha y motivo, y requieren unanimidad de los jefes. No se pueden hacer editando directamente el proyecto. Se conservan el plazo original registrado, el vigente y cada decisión; si hubo ampliación se muestran ambas comparaciones.

Para proyectos anteriores, el plazo original registrado es el que existía al instalar esta migración; no se inventan fechas históricas que el sistema no hubiera guardado.

Un jefe puede reabrir indicando un motivo. El cierre anterior y las decisiones se conservan; para cerrar otra vez hay que completar un nuevo proceso. Los proyectos marcados como completados antes de esta función no se convierten automáticamente en cierres confirmados: se pueden reabrir para regularizarlos.

## Comprobaciones automáticas

`npx tsx --test tests/project-closure.test.ts` prueba fechas, pendientes, entrega real con evidencias, unanimidad, confirmaciones duplicadas, rechazo del cierre directo, bloqueo de trabajo, reapertura, ampliaciones y renovación cuando cambian los jefes.
