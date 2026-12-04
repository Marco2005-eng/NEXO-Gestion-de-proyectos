from pathlib import Path
from copy import deepcopy
from hashlib import sha256
import json
from docx import Document
from docx.shared import Cm, Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.style import WD_STYLE_TYPE
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from PIL import Image

ROOT = Path(__file__).resolve().parent
SOURCE = Path(r'C:\Users\lenovo\Desktop\1110\2026-II\Interaccion Humano computador\Modelo de informe de proyecto final.docx')
OUT = ROOT / 'Informe_final_Encuentralo_individual.docx'
doc = Document(SOURCE)
body = doc._element.body
for child in list(body):
    if child.tag != qn('w:sectPr'):
        body.remove(child)

normal = doc.styles['Normal']
normal.font.name = 'Arial'
normal.font.size = Pt(11)
normal.font.color.rgb = RGBColor(0, 0, 0)
normal.paragraph_format.line_spacing = 1.1
normal.paragraph_format.space_after = Pt(6)
normal.paragraph_format.widow_control = True
for name, size in [('Title', 18), ('Heading 1', 14), ('Heading 2', 12), ('Heading 3', 11)]:
    if name not in doc.styles:
        doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
    style = doc.styles[name]
    style.font.name = 'Arial'
    style.font.size = Pt(size)
    style.font.bold = True
    style.font.color.rgb = RGBColor(0, 0, 0)
    style.paragraph_format.space_before = Pt(10)
    style.paragraph_format.space_after = Pt(8)
    style.paragraph_format.keep_with_next = True
    style.paragraph_format.line_spacing = 1.1
    if name.startswith('Heading'):
        outline = OxmlElement('w:outlineLvl')
        outline.set(qn('w:val'), str(int(name[-1]) - 1))
        style.element.get_or_add_pPr().append(outline)
for name in ['Caption', 'Code']:
    if name not in doc.styles:
        doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
doc.styles['Caption'].font.name = 'Arial'
doc.styles['Caption'].font.size = Pt(9)
doc.styles['Caption'].font.color.rgb = RGBColor(0, 0, 0)
doc.styles['Caption'].paragraph_format.space_after = Pt(9)
doc.styles['Code'].font.name = 'Consolas'
doc.styles['Code'].font.size = Pt(9)
doc.styles['Code'].paragraph_format.line_spacing = 1
section = doc.sections[0]
section.different_first_page_header_footer = True
section.header_distance = Cm(1.25)
section.footer_distance = Cm(1.25)
footer = section.footer.paragraphs[0]
footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
field = OxmlElement('w:fldSimple')
field.set(qn('w:instr'), 'PAGE')
footer._p.append(field)
doc.core_properties.title = 'Informe final del proyecto Encuéntralo'
doc.core_properties.subject = 'Interacción Humano Computador y accesibilidad web'
doc.core_properties.author = ''
doc.core_properties.last_modified_by = ''
doc.core_properties.comments = ''

pending_page = False

def p(text, style=None):
    global pending_page
    para = doc.add_paragraph(text, style)
    if pending_page:
        para.paragraph_format.page_break_before = True
        pending_page = False
    if style is None:
        para.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    return para

def h(text, level=1):
    return p(text, f'Heading {level}')

def page():
    global pending_page
    if not doc.paragraphs:
        doc.add_page_break()
    else:
        pending_page = True

def table(headers, rows, widths=None):
    t = doc.add_table(rows=1, cols=len(headers))
    t.autofit = False
    if widths:
        for col, width in zip(t.columns, widths):
            col.width = Cm(width)
    for cell, text in zip(t.rows[0].cells, headers):
        cell.text = text
        cell.paragraphs[0].runs[0].bold = True
    repeat = OxmlElement('w:tblHeader')
    t.rows[0]._tr.get_or_add_trPr().append(repeat)
    for row in rows:
        for cell, text in zip(t.add_row().cells, row):
            cell.text = text
    for i, row in enumerate(t.rows):
        for col_index, cell in enumerate(row.cells):
            if widths:
                cell.width = Cm(widths[col_index])
            for para in cell.paragraphs:
                para.paragraph_format.space_after = Pt(2)
                para.paragraph_format.space_before = Pt(2)
                para.paragraph_format.line_spacing = 1.05
                for run in para.runs:
                    run.font.name = 'Arial'
                    run.font.size = Pt(10)
            props = cell._tc.get_or_add_tcPr()
            margins = OxmlElement('w:tcMar')
            for edge in ['top', 'left', 'bottom', 'right']:
                el = OxmlElement(f'w:{edge}')
                el.set(qn('w:w'), '70')
                el.set(qn('w:type'), 'dxa')
                margins.append(el)
            props.append(margins)
            if i == 0:
                shade = OxmlElement('w:shd')
                shade.set(qn('w:fill'), 'EEEEEE')
                props.append(shade)
    width_el = t._tbl.tblPr.find(qn('w:tblW'))
    width_el.set(qn('w:type'), 'dxa')
    width_el.set(qn('w:w'), str(round(sum(widths or [15/len(headers)]*len(headers))*1440/2.54)))
    return t

def image(name, width, caption):
    para = doc.add_paragraph()
    para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    para.paragraph_format.space_after = Pt(4)
    para.paragraph_format.keep_with_next = True
    shape = para.add_run().add_picture(str(ROOT / name), width=Inches(width))
    shape._inline.docPr.set('descr', caption)
    p(caption, 'Caption')

# Página 1 completamente vacía para que el autor complete la portada.
page()
p('Índice', 'Title')
toc = OxmlElement('w:fldSimple')
toc.set(qn('w:instr'), 'TOC \\o "1-1" \\h \\z \\u')
doc.add_paragraph()._p.append(toc)
page()
h('1 Resumen ejecutivo')
p('Encuéntralo es una aplicación web para registrar, buscar y recuperar objetos perdidos o encontrados en una comunidad universitaria. El proyecto reúne reportes, fotografías, solicitudes de recuperación y mensajes de entrega en un mismo entorno. Su propósito es ofrecer un proceso comprensible que permita identificar un objeto, acreditar su pertenencia y coordinar su devolución sin publicar datos personales en el catálogo.')
p('El desarrollo se realizó de forma individual para el curso de Interacción Humano Computador. La solución utiliza React y TypeScript para la interfaz, Vite para la ejecución y compilación, Tailwind CSS para los estilos y Supabase para autenticación, almacenamiento de archivos y persistencia en PostgreSQL. También dispone de un modo local con datos de demostración para revisar las pantallas sin modificar la información de producción.')
p('El resultado es una aplicación con catálogo público, formularios de publicación, seguimiento de solicitudes, panel administrativo, notificaciones y chat de coordinación. Se incorporaron opciones para modificar el tamaño del texto, elegir colores diferenciados o alto contraste y escuchar instrucciones de las guías. Las verificaciones de compilación, análisis de código y revisión de interfaz permiten documentar un prototipo funcional. La eficacia con usuarios reales y la conformidad integral con WCAG todavía requieren una evaluación específica.')
h('2 Introducción')
p('La pérdida de pertenencias puede interrumpir las actividades académicas y generar incertidumbre. La búsqueda mediante mensajes dispersos o avisos informales dificulta conocer qué objetos se han encontrado, quién administra el reporte y si el caso ya fue atendido. Una herramienta de consulta centralizada permite organizar esa información y mantener un seguimiento de las acciones realizadas.')
p('En este proyecto abordé el problema desde la interacción entre la persona y el sistema. Además de implementar funciones, revisé la organización de botones, el lenguaje de los formularios, la visibilidad de los estados y las barreras de acceso. El informe presenta el problema, los objetivos, el diseño, la implementación y las evidencias de Encuéntralo; también expone los límites de las verificaciones y las mejoras que conviene realizar antes de una adopción institucional.')

page()
h('3 Planteamiento del problema')
h('3.1 Situación problemática', 2)
p('En el contexto universitario de referencia, una persona puede extraviar llaves, documentos, útiles o dispositivos en distintos espacios del campus. Cuando el aviso de pérdida y el reporte de hallazgo se publican en canales separados, relacionarlos exige buscar repetidamente y depender de que otra persona comparta la información. Este escenario es la situación de diseño del proyecto; no corresponde a una estadística obtenida mediante encuesta.')
p('La publicación informal también puede exponer teléfonos, nombres o documentos. Por otra parte, reclamar un objeto únicamente por su fotografía no acredita que quien lo solicita sea su propietario. Por ello, el proceso necesita separar los datos públicos del reporte y los detalles privados empleados en la verificación.')
h('3.2 Necesidades identificadas', 2)
table(['Necesidad', 'Respuesta prevista en el sistema'], [
('Encontrar información pertinente', 'Búsqueda por texto y filtros de categoría, estado y tipo de reporte.'),
('Comprender el avance del caso', 'Estados con texto e iconos y seguimiento de solicitudes.'),
('Acreditar la pertenencia', 'Solicitud privada con señas particulares y evidencia opcional.'),
('Coordinar la devolución', 'Chat asociado a una solicitud aprobada.'),
('Usar la web con distintas capacidades', 'Teclado, ayudas de formulario, tamaño de texto y ajustes de lectura.')], [5,10])
h('3.3 Problema principal', 2)
p('¿Cómo diseñar e implementar una aplicación web que permita reportar y recuperar objetos de manera ordenada, comprensible y accesible, reduciendo la exposición pública de datos y facilitando el seguimiento de cada solicitud?')
h('4 Justificación')
p('Encuéntralo aporta un canal organizado para consultar reportes y registrar la gestión de una devolución. Su valor para IHC consiste en relacionar decisiones de interfaz con necesidades concretas: instrucciones claras para reducir errores, estados visibles para disminuir la incertidumbre y controles accesibles para ampliar las posibilidades de uso. Si el problema permanece sin atención, pueden repetirse búsquedas, quedar reportes desactualizados y aumentar la exposición de datos en canales informales.')

page()
h('5 Objetivos')
h('5.1 Objetivo general', 2)
p('Desarrollar una aplicación web para la gestión de objetos perdidos y encontrados en un entorno universitario, aplicando principios de interacción humano computador, usabilidad y accesibilidad para facilitar el registro, la búsqueda y la coordinación de la recuperación.')
h('5.2 Objetivos específicos', 2)
for text in [
'Identificar las tareas y los requisitos de visitantes, usuarios registrados y administradores.',
'Diseñar una navegación consistente y formularios que expliquen qué información se solicita y cómo corregir los errores.',
'Implementar el catálogo, la gestión de reportes, las solicitudes de recuperación y la comunicación de entrega.',
'Integrar autenticación, persistencia y almacenamiento de fotografías mediante Supabase, conservando un modo de demostración local.',
'Incorporar ajustes de lectura y recursos de apoyo para reducir barreras visuales, motoras y de comprensión.',
'Verificar la compilación, revisar el comportamiento de la interfaz y documentar las limitaciones pendientes de evaluación con usuarios.'
]: p('• '+text)
h('6 Alcance del proyecto')
table(['Incluido en esta versión', 'Fuera del alcance de esta versión'], [
('Inicio, catálogo y detalle público.', 'Reconocimiento automático de objetos en fotografías.'),
('Registro, inicio de sesión y perfil.', 'Aplicación móvil nativa para Android o iOS.'),
('Crear, editar y gestionar reportes.', 'Geolocalización continua de personas u objetos.'),
('Solicitudes, notificaciones y chat.', 'Mensajería mediante SMS o WhatsApp automatizado.'),
('Moderación y estadísticas administrativas.', 'Integración formal con la matrícula institucional.'),
('Opciones de accesibilidad y ayuda.', 'Certificación de accesibilidad o garantía de recuperación.')], [7.5,7.5])
p('La herramienta apoya la coordinación, pero no reemplaza la verificación presencial ni las normas de custodia de la institución. La devolución física y la confirmación de identidad siguen requiriendo intervención humana. El alcance técnico no implica que exista una adopción institucional formal.')

page()
h('7 Diseño de la aplicación')
h('7.1 Usuarios y mapa de navegación', 2)
p('La estructura organiza el acceso según el rol y la tarea. Un visitante puede explorar el catálogo; una persona autenticada puede publicar y solicitar; la administración dispone de supervisión adicional. Las rutas protegidas conservan el destino solicitado para facilitar el retorno después del inicio de sesión.')
table(['Perfil', 'Pantallas principales', 'Acciones disponibles'], [
('Visitante', 'Inicio, catálogo, detalle, ayuda, registro y sesión.', 'Buscar, filtrar y consultar reportes públicos.'),
('Usuario', 'Publicar objeto, mis publicaciones, mis solicitudes y perfil.', 'Gestionar reportes propios y solicitar recuperación.'),
('Participantes de una entrega', 'Mensajes vinculados a la solicitud aprobada.', 'Coordinar hora y lugar de devolución.'),
('Administrador', 'Panel de control, publicaciones, solicitudes y usuarios.', 'Revisar contenido y realizar moderación.')], [3,6,6])
table(['Destino', 'Ruta', 'Acceso'], [
('Inicio', '/', 'Público'),('Catálogo', '/objetos', 'Público'),('Detalle', '/objetos/:id', 'Público'),
('Publicación', '/objetos/nuevo', 'Con sesión'),('Mis publicaciones', '/mis-publicaciones', 'Con sesión'),
('Mis solicitudes', '/mis-solicitudes', 'Con sesión'),('Perfil', '/perfil', 'Con sesión'),('Administración', '/admin', 'Administrador')], [4,7,4])
h('Flujo principal de recuperación', 2)
p('Consultar el catálogo → abrir un reporte → iniciar sesión si corresponde → describir una prueba de pertenencia → esperar la revisión → consultar el resultado → coordinar la entrega en el chat si la solicitud fue aprobada.')
p('El formulario de publicación ofrece los tipos Perdido y Encontrado. El ciclo de vida del reporte distingue Perdido, Encontrado, En proceso y Recuperado. Esta separación evita confundir el tipo original del aviso con su situación actual.')

page()
h('7.2 Organización visual y esquemas de pantalla', 2)
p('La interfaz utiliza una cabecera con identidad, navegación y acciones. En escritorio, los destinos personales permanecen visibles y los mensajes se despliegan desde sus iconos. En móvil, la navegación se organiza en una fila desplazable y el apoyo de Ayuda y Accesibilidad ocupa una barra propia para evitar que tape acciones del contenido.')
table(['Pantalla', 'Esquema de organización'], [
('Inicio', 'Cabecera → título y explicación → búsqueda → Perdí algo y Encontré algo → categorías → reportes recientes → orientación de entrega.'),
('Catálogo', 'Título → búsqueda y filtros → cantidad de resultados → tarjetas con foto, nombre, ubicación y estado.'),
('Publicación', 'Orientación de privacidad → tipo de reporte → datos del objeto → fotografía → cancelar o guardar.'),
('Detalle y solicitud', 'Imagen y descripción → estado → acción de recuperación → prueba privada de pertenencia.'),
('Administración', 'Indicadores → secciones de supervisión → registros y acciones de moderación.')], [4,11])
p('Los esquemas relacionan cada tarea con los controles y el orden de presentación de la pantalla. La revisión se realizó sobre la interfaz funcional, ajustando la ubicación de las acciones y la distribución del contenido a partir de las dificultades observadas durante el desarrollo.')
h('7.3 Decisiones de experiencia de usuario', 2)
table(['Principio de IHC', 'Aplicación concreta'], [
('Visibilidad del estado', 'Carga, avisos de resultado y estados de objetos y solicitudes.'),
('Lenguaje comprensible', 'Acciones como Buscar, Publicar objeto y Solicitar recuperación.'),
('Control del usuario', 'Cancelar, editar y cerrar ventanas sin perder la orientación.'),
('Consistencia', 'Componentes reutilizables de campos, botones, modales e insignias.'),
('Prevención de errores', 'Validación de fechas, datos requeridos y mensajes de corrección.'),
('Reconocimiento', 'Etiquetas visibles, categorías y accesos personales identificables.'),
('Ayuda contextual', 'Centro de ayuda con instrucciones y preguntas frecuentes.')], [5,10])
p('La revisión tomó como orientación las heurísticas de Nielsen (1994), especialmente visibilidad, consistencia y recuperación ante errores. Las observaciones durante el desarrollo llevaron a reagrupar botones, retirar duplicaciones y diferenciar el comportamiento de escritorio y móvil.')

page()
h('7.4 Inclusión y accesibilidad', 2)
p('La accesibilidad se trabaja en las pantallas y en las preferencias de lectura. El panel permite elegir texto al 100 %, 115 %, 130 % o 150 %, cambiar entre colores originales, colores diferenciados y alto contraste, y habilitar la lectura de instrucciones. Las preferencias se conservan en el navegador y pueden restablecerse.')
table(['Barrera', 'Implementación', 'Finalidad'], [
('Baja visión', 'Tamaño de texto ajustable y alto contraste.', 'Facilitar la lectura según la necesidad de la persona.'),
('Dificultad para distinguir colores', 'Estados con texto, iconos y paleta alternativa.', 'Identificar el significado sin depender solo del color.'),
('Uso sin mouse', 'Foco visible, campos etiquetados y selección de foto con teclado.', 'Completar acciones mediante controles de teclado.'),
('Uso de lector de pantalla', 'Nombres accesibles, errores vinculados y anuncio de resultados.', 'Comunicar contenido y actualizaciones de la interfaz.'),
('Dificultades de comprensión', 'Guías por pasos, lenguaje breve y ejemplos de pertenencia.', 'Explicar el siguiente paso y evitar ambigüedad.'),
('Preferencia por apoyo auditivo', 'Escuchar paso, detener lectura y velocidad configurable.', 'Complementar las instrucciones escritas.'),
('Sensibilidad al movimiento', 'Respeto de prefers-reduced-motion.', 'Reducir animaciones cuando la persona lo solicita.')], [3.5,6.2,5.3])
p('La guía por voz usa la síntesis de voz disponible en el navegador. Su reproducción comienza por decisión de la persona y puede detenerse; los pasos permanecen escritos. No sustituye un lector de pantalla ni convierte los sonidos en la única forma de recibir información. Su disponibilidad depende del navegador y de las voces instaladas.')
p('Las pautas WCAG 2.2 sirven como referencia de diseño. La guía rápida del W3C reúne criterios sobre teclado, contraste, identificación de controles y ampliación del texto (W3C, s.f.). La implementación de estas mejoras no equivale por sí sola a una certificación: queda pendiente una auditoría completa y la participación de personas con distintas necesidades de acceso.')

page()
h('7.5 Modelo de datos y arquitectura', 2)
table(['Entidad', 'Datos principales', 'Relaciones'], [
('Perfil de usuario', 'Identificador, nombre, rol y datos de cuenta.', 'Publica objetos y envía solicitudes.'),
('Objeto', 'Tipo, estado, nombre, categoría, descripción, ubicación, fecha e imagen.', 'Pertenece a un publicador y recibe solicitudes.'),
('Solicitud', 'Objeto, solicitante, prueba de pertenencia, estado y motivo de rechazo.', 'Relaciona un usuario con un reporte.'),
('Notificación', 'Usuario destinatario, mensaje, lectura y enlace.', 'Comunica actualizaciones al destinatario.'),
('Mensaje de entrega', 'Solicitud, emisor, texto y fecha.', 'Forma parte del canal de coordinación.')], [3.5,7,4.5])
p('Relaciones principales: un perfil puede publicar varios objetos; cada objeto puede recibir varias solicitudes; una solicitud corresponde a un solicitante y puede agrupar varios mensajes de entrega; cada notificación tiene un destinatario. Las fotografías se guardan mediante el servicio de almacenamiento y los registros conservan su referencia.')
table(['Capa', 'Responsabilidad'], [
('Presentación', 'Páginas y componentes React para navegación, formularios, tarjetas y paneles.'),
('Estado y coordinación', 'Contextos para sesión, mensajes, avisos, ayuda y accesibilidad.'),
('Servicios', 'Contratos TypeScript y operaciones asíncronas, independientes de los componentes.'),
('Persistencia', 'Adaptador Supabase para el entorno conectado y adaptador local para demostración.')], [4,11])
p('La aplicación no requiere un servidor propio desarrollado en PHP, Java o Python. El cliente consulta los servicios de Supabase mediante la capa de datos. La separación por servicios permite probar la interfaz en modo local conservando las mismas operaciones de alto nivel.')
h('Privacidad y permisos', 2)
p('El catálogo evita publicar correos y teléfonos como parte del reporte. Las solicitudes y conversaciones corresponden a participantes autorizados y a la administración según los permisos definidos. El repositorio incluye scripts SQL de esquema y políticas. La presencia de estos scripts documenta la configuración prevista; una revisión de seguridad del entorno desplegado debe comprobar su aplicación efectiva.')

page()
h('8 Tecnologías y herramientas utilizadas')
table(['Tecnología', 'Uso real en el proyecto'], [
('React 18', 'Interfaz basada en componentes y actualización de las pantallas.'),
('TypeScript', 'Modelos, contratos de servicios y comprobación estática.'),
('Vite', 'Servidor de desarrollo y generación de archivos de producción.'),
('Tailwind CSS', 'Estilos adaptables, espaciado, colores y estados de interacción.'),
('React Router 6', 'Rutas públicas, navegación y protección por sesión o rol.'),
('React Hook Form y Zod', 'Gestión de formularios y validación de sus datos.'),
('Supabase y PostgreSQL', 'Autenticación, persistencia y servicios de datos.'),
('Supabase Storage', 'Almacenamiento de fotografías y archivos del proceso.'),
('Lucide React y Recharts', 'Iconos y visualización de estadísticas.'),
('Síntesis de voz del navegador', 'Lectura opcional de las instrucciones de las guías.'),
('Git y GitHub', 'Control de versiones e integración de cambios del repositorio.'),
('Vercel', 'Publicación de la aplicación web.'),
('npm y oxlint', 'Ejecución de scripts, dependencias y análisis de código.')], [5,10])
p('La documentación de React orienta el trabajo con componentes y representación de la interfaz (React, s.f.). Vite proporciona el entorno de desarrollo y la compilación de recursos estáticos (Vite, s.f.). Supabase integra servicios de datos, autenticación y almacenamiento utilizados por la aplicación (Supabase, s.f.).')
p('Las bibliotecas de interfaz, validación y navegación se integran mediante componentes reutilizables y contratos de servicio. Esta combinación permite mantener la presentación separada del acceso a datos y facilita revisar el sistema en el navegador durante cada iteración.')

page()
h('9 Desarrollo e implementación')
h('9.1 Construcción de la interfaz', 2)
p('La interfaz se organizó en páginas y componentes reutilizables. Los controles de entrada comparten etiquetas y presentación de errores; las tarjetas presentan los datos del objeto; los componentes de ayuda ofrecen orientación; y el diseño principal integra cabecera, contenido y pie. Esta organización permite aplicar una corrección a varios formularios sin reescribir cada pantalla.')
h('9.2 Funcionalidades e integración', 2)
p('La autenticación distingue visitantes y personas registradas. El catálogo combina búsqueda y filtros asociados a la URL. La publicación reúne datos del objeto y una fotografía opcional, que se procesa antes del almacenamiento. La recuperación solicita una explicación privada para que el responsable del reporte revise la pertenencia y apruebe o rechace la solicitud.')
p('Después de una aprobación, el canal de mensajes permite coordinar la devolución. Los avisos informan cambios del proceso. El panel administrativo agrupa métricas y acciones de supervisión; el control de suspensión restringe operaciones de cuentas que no pueden actuar temporalmente. La revisión de permisos de la interfaz se complementa con la configuración de acceso a datos.')
h('9.3 Validación de formularios', 2)
table(['Campo o proceso', 'Regla implementada'], [
('Registro', 'Nombre mínimo de 3 caracteres, correo válido y confirmación coincidente.'),
('Contraseña de registro', 'Al menos 8 caracteres, una mayúscula y un número.'),
('Nombre y descripción del objeto', 'Nombre de 3 a 80 caracteres; descripción de 10 a 500.'),
('Ubicación y fecha', 'Ubicación con información mínima y fecha no futura.'),
('Prueba de pertenencia', 'Explicación de 20 a 600 caracteres.'),
('Motivo de rechazo', 'Texto de 5 a 200 caracteres.')], [5,10])
p('Los mensajes explican qué corregir. El formulario de objetos presenta un resumen después de un envío inválido y la biblioteca de formularios permite enfocar el primer campo con error. Se conservan las instrucciones del campo para ayudar a completar la corrección.')

page()
h('9.4 Verificaciones y resultados', 2)
p('La revisión distingue las comprobaciones técnicas ejecutadas, las funciones inspeccionadas y las validaciones que todavía deben realizarse con usuarios. Las capturas de la sección siguiente se obtuvieron en el entorno local con registros de demostración; sus cantidades no representan actividad real de una institución.')
table(['Comprobación', 'Resultado documentado'], [
('Compilación de producción', 'npm run build finalizó sin errores de TypeScript ni de compilación.'),
('Análisis de código', 'npm run lint finalizó correctamente.'),
('Navegación de escritorio', 'Se revisaron accesos del catálogo, publicación y administración en navegador.'),
('Mensajes y notificaciones', 'Se comprobó apertura de desplegables de escritorio y cierre con Escape o clic exterior.'),
('Preferencias de accesibilidad', 'Se revisaron apertura, tamaño de texto, colores, persistencia y restablecimiento.'),
('Guía por voz', 'Se comprobó el cambio de estado al reproducir y detener instrucciones; la escucha real depende del dispositivo.'),
('Adaptación móvil', 'Se revisó a 390 px y con texto al 150 %, sin desbordamiento horizontal en las pantallas comprobadas.'),
('Servicio de preferencias', 'Se verificaron datos inválidos, valores fuera de rango y almacenamiento bloqueado.')], [5,10])
h('9.5 Limitaciones de la evaluación', 2)
p('No se dispone de una muestra de participantes, cuestionarios de satisfacción, tiempos de tarea ni una escala SUS aplicada. Por tanto, no se asignan porcentajes de aceptación ni se afirma una reducción medida del tiempo de recuperación. El resultado de esta etapa es evidencia técnica y una revisión iterativa de interfaz.')
p('La compilación mostró una advertencia sobre el tamaño del paquete JavaScript, superior al umbral recomendado por la herramienta. La aplicación compila, pero conviene evaluar división de código por rutas. Asimismo, se recomienda repetir las tareas con NVDA u otro lector de pantalla y realizar sesiones con personas que utilicen diferentes dispositivos y ayudas técnicas.')
p('La siguiente validación debe incluir el flujo completo con dos cuentas: publicación, solicitud, aprobación o rechazo y coordinación de entrega. También debe comprobar permisos sobre datos reales de prueba, fallos de conexión y recuperación después de un error, evitando utilizar información personal de terceros.')

page()
h('10 Evidencias del proyecto')
p('Las siguientes capturas corresponden al sistema ejecutado en el navegador con datos locales de demostración. Muestran pantallas reales de la aplicación, no representaciones generadas de la interfaz.')
image('inicio.jpg', 5.85, 'Figura 1. Página de inicio con búsqueda, acciones principales y navegación de usuario. Captura del entorno local.')
image('catalogo.jpg', 5.85, 'Figura 2. Catálogo con filtros, conteo de resultados y estados de los objetos. Los registros mostrados son de demostración.')

page()
h('10.1 Formularios y módulo administrativo', 2)
image('formulario.jpg', 4.95, 'Figura 3. Formulario de publicación con orientación de privacidad, tipo de reporte y campos del objeto.')
image('administracion.jpg', 4.95, 'Figura 4. Panel de control y moderación con indicadores de demostración y secciones de supervisión.')

page()
h('10.2 Inclusión y visualización móvil', 2)
p('La accesibilidad se ofrece mediante opciones explícitas de lectura. En móvil, los accesos de apoyo se ubican en una barra independiente del contenido para evitar superposición con las acciones principales.')
# Recortar únicamente el área de la ventana real para mantener legible la evidencia.
im = Image.open(ROOT/'accesibilidad.jpg')
w, hh = im.size
im.crop((int(w*.26), int(hh*.025), int(w*.74), int(hh*.975))).save(ROOT/'accesibilidad-detalle.jpg')
t=doc.add_table(rows=1, cols=2)
t.autofit=False
t.columns[0].width=Cm(8)
t.columns[1].width=Cm(7)
t.cell(0,0).width=Cm(8)
t.cell(0,1).width=Cm(7)
for cell, name, width in [(t.cell(0,0),'accesibilidad-detalle.jpg',2.85),(t.cell(0,1),'movil.jpg',2.35)]:
    para=cell.paragraphs[0]
    para.alignment=WD_ALIGN_PARAGRAPH.CENTER
    shape=para.add_run().add_picture(str(ROOT/name),width=Inches(width))
    shape._inline.docPr.set('descr', 'Panel de accesibilidad' if 'accesibilidad' in name else 'Inicio en pantalla móvil')
p('Figura 5. Izquierda: opciones de tamaño, colores y voz. Derecha: inicio en una vista móvil de 390 × 844 px. Capturas reales del entorno de demostración.', 'Caption')
p('Las capturas permiten observar la estructura de interacción. La comprobación en navegador confirma que las opciones pueden abrirse y que la interfaz se adapta al tamaño revisado; no reemplaza la evaluación con tecnologías de asistencia ni las pruebas en dispositivos físicos.')

page()
h('11 Conclusiones')
for text in [
'Se desarrolló una aplicación que integra registro y consulta de objetos, solicitudes de recuperación y coordinación de entrega. La relación entre estas funciones permite seguir un caso dentro de un mismo sistema en lugar de depender de avisos aislados.',
'Los principios de IHC guiaron cambios concretos: etiquetas más claras, accesos personales visibles, estados comprensibles y un comportamiento diferente para pantallas de escritorio y móvil. La revisión de la interfaz mostró que agrupar controles y evitar superposiciones es tan relevante como incorporar funciones.',
'Los ajustes de tamaño de texto, colores y lectura de guías amplían las opciones de uso. Estas medidas constituyen avances de accesibilidad; su eficacia debe comprobarse con usuarios y no permite afirmar por sí sola conformidad integral con WCAG.',
'La separación entre componentes, contextos y servicios facilitó integrar la persistencia y conservar una demostración local. El desarrollo individual permitió asumir el análisis, diseño, implementación y documentación del proyecto de manera integrada.',
'Las verificaciones técnicas respaldan que la versión revisada compila y que las pantallas principales pueden inspeccionarse. No se cuenta con mediciones de satisfacción o eficiencia; estas deben obtenerse antes de concluir que el sistema mejora resultados en una comunidad real.'
]: p(text)
h('12 Recomendaciones')
for text in [
'Realizar pruebas de tareas con estudiantes y personal, incluyendo participantes con baja visión, uso de teclado y lectores de pantalla; registrar errores, tiempos y comentarios sin atribuir resultados antes de medirlos.',
'Revisar contraste, ampliación al 200 %, orden del foco y permisos de acceso en cada pantalla. Probar la voz y la lectura asistida en dispositivos físicos.',
'Dividir el código por rutas para reducir la carga inicial y revisar las consultas y el sondeo de notificaciones en conexiones lentas.',
'Acordar con la institución el procedimiento de custodia y devolución, los plazos de conservación de reportes y los responsables de moderación.',
'Mantener los datos de demostración separados de producción y revisar periódicamente las políticas de Supabase y el tratamiento de fotografías con información personal.'
]: p('• '+text)

page()
h('13 Referencias bibliográficas')
refs=[
('Nielsen, J. (1994). 10 usability heuristics for user interface design. Nielsen Norman Group.', 'https://www.nngroup.com/articles/ten-usability-heuristics/'),
('React. (s.f.). Describing the UI. Recuperado el 27 de noviembre de 2026, de', 'https://react.dev/learn/describing-the-ui'),
('Supabase. (s.f.). Supabase documentation. Recuperado el 27 de noviembre de 2026, de', 'https://supabase.com/docs'),
('Vite. (s.f.). Getting started. Recuperado el 27 de noviembre de 2026, de', 'https://vite.dev/guide/'),
('World Wide Web Consortium. (s.f.). How to meet WCAG 2.2 Quick reference. Web Accessibility Initiative. Recuperado el 27 de noviembre de 2026, de', 'https://www.w3.org/WAI/WCAG22/quickref/'),
('Marco2005-eng. (2026). Encuentralo [Código fuente]. GitHub.', 'https://github.com/Marco2005-eng/Encuentralo')
]
for text,url in sorted(refs):
    para=p(text+' '+url)
    para.alignment = WD_ALIGN_PARAGRAPH.LEFT
    para.paragraph_format.left_indent=Cm(.7)
    para.paragraph_format.first_line_indent=Cm(-.7)
    para.paragraph_format.space_after=Pt(15)
p('Las referencias sustentan los criterios de diseño y las tecnologías descritas. La documentación técnica interna del repositorio, los modelos TypeScript, las validaciones y los scripts SQL complementan la evidencia de implementación.')

page()
h('14 Anexos')
h('Anexo A Manual breve de usuario', 2)
table(['Tarea', 'Procedimiento'], [
('Buscar un objeto', 'Abrir Catálogo, escribir un nombre o descripción y aplicar filtros. Revisar ubicación, fecha y estado antes de abrir el detalle.'),
('Crear una cuenta', 'Entrar a Crear cuenta o Registro, completar los datos y corregir los campos indicados. Iniciar sesión para realizar acciones personales.'),
('Publicar un reporte', 'Elegir Publicar objeto y el tipo Perdido o Encontrado. Completar la información, revisar la privacidad de la foto y guardar.'),
('Solicitar recuperación', 'Abrir el detalle y seleccionar Solicitar recuperación. Describir señas privadas suficientes y enviar la solicitud.'),
('Revisar una solicitud recibida', 'Abrir Mis publicaciones, revisar los detalles de pertenencia y aprobar o rechazar explicando el motivo.'),
('Coordinar una devolución', 'Abrir Mensajes después de una aprobación y acordar un lugar seguro. Verificar el objeto presencialmente.'),
('Cambiar la lectura', 'Abrir Accesibilidad, elegir tamaño o colores y, si se desea, habilitar voz. Restablecer ajustes devuelve los valores iniciales.'),
('Consultar instrucciones', 'Abrir Ayuda, elegir Perdí algo o Encontré algo y recorrer los pasos. Escuchar paso reproduce la instrucción cuando la voz está habilitada.')], [4.5,10.5])
p('Ante un error de conexión, conservar la información y volver a intentar la acción. No publicar contraseñas, documentos legibles o datos de contacto en la descripción pública. Los puntos de entrega deben confirmarse con la sede antes de dejar pertenencias en custodia.')
h('Anexo B Enlaces del proyecto', 2)
p('Repositorio: https://github.com/Marco2005-eng/Encuentralo')
p('Dirección de publicación registrada en el proyecto: https://encuentralo-eta.vercel.app/')
p('Las capturas de este informe corresponden a la versión local revisada; el despliegue puede actualizarse de forma independiente.')

page()
h('Anexo C Manual técnico resumido', 2)
table(['Elemento', 'Descripción'], [
('Instalación', 'Abrir el proyecto y ejecutar npm install con una versión de Node.js compatible con las dependencias.'),
('Desarrollo', 'Ejecutar npm run dev. El puerto y la dirección se muestran en la consola.'),
('Producción', 'Ejecutar npm run build; la salida estática se genera en dist.'),
('Revisión', 'Ejecutar npm run lint y revisar los avisos de compilación.'),
('Fuente de datos', 'VITE_DATA_SOURCE selecciona el adaptador local o Supabase según la configuración del proyecto.'),
('Supabase', 'Configurar las variables del cliente, revisar los scripts SQL y verificar permisos en un entorno de prueba.'),
('Despliegue', 'Publicar la compilación en Vercel con la reescritura SPA para permitir rutas internas.')], [4,11])
h('Organización del código', 2)
p('src/pages contiene pantallas; src/components reúne controles y elementos de interfaz; src/context coordina estados compartidos; src/services define contratos y adaptadores; src/types describe modelos; y src/lib centraliza validaciones, fechas e imágenes.')
h('Anexo D Fragmento de validación', 2)
p('El siguiente fragmento corresponde a la validación de pertenencia implementada en src/lib/validaciones.ts. La regla solicita información suficientemente descriptiva sin hacerla pública.')
code='''export const solicitudSchema = z.object({
  pruebaPertenencia: z.string().trim()
    .min(20, 'Cuéntanos un poco más (mínimo 20 caracteres): marcas,\n      contenido o algo que solo el dueño sabría.')
    .max(600, 'Máximo 600 caracteres.'),
});'''
# Usar líneas del código real y dividir la explicación fuera del literal.
code='''export const solicitudSchema = z.object({
  pruebaPertenencia: z
    .string()
    .trim()
    .min(20, 'Cuéntanos un poco más (mínimo 20 caracteres): '
      + 'marcas, contenido o algo que solo el dueño sabría.')
    .max(600, 'Máximo 600 caracteres.'),
});'''
p(code, 'Code')
p('La representación anterior separa el mensaje en dos líneas para facilitar su lectura en el informe; conserva la regla aplicada por el sistema.')
doc.save(OUT)
assert sha256(SOURCE.read_bytes()).hexdigest() in (ROOT/'artifact.md').read_text(encoding='utf-8')
print(OUT)
print('Párrafos:',len(doc.paragraphs),'Tablas:',len(doc.tables),'Imágenes:',len(doc.inline_shapes))
