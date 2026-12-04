from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile
from docx import Document
r=Path.cwd()/'.tmp_ihc_informe'
p=Path(r'C:\Users\lenovo\Desktop\1110\2026-II\Interaccion Humano computador\Modelo de informe de proyecto final.docx')
d=Document(p)
parts=[]
with ZipFile(p) as z:
 for n in z.namelist(): parts.append(f'{n}\t{len(z.read(n))}\t{sha256(z.read(n)).hexdigest()}')
(r/'template-parts.tsv').write_text('\n'.join(parts),encoding='utf-8')
(r/'artifact.md').write_text(f'''# Contrato del informe
Referencia: {p}
SHA256: {sha256(p.read_bytes()).hexdigest()}
Tres páginas de guía, una sección A4 vertical, márgenes superior e inferior 2.5 cm y laterales 3 cm. Sin imágenes ni encabezado visible. Render de referencia: modelo.pdf y modelo-1.png a modelo-3.png. Inventario de partes: template-parts.tsv.
El archivo es un modelo de estructura, no una portada ni un informe completado. Sus párrafos de instrucciones son ranuras reescribibles. Se conserva el archivo fuente sin cambios y se edita una copia. Se conservan la sección, el tema y el sistema de márgenes. Se amplía el contenido usando el patrón de títulos negros en negrita, texto normal sans serif y tablas sencillas de la fuente.
Ranuras: portada vacía solicitada; índice con páginas reales; resumen; introducción; problema; justificación; objetivos; alcance; diseño con navegación, esquemas, UI, UX, datos y arquitectura; herramientas realmente empleadas; desarrollo; evidencias reales; conclusiones; recomendaciones; referencias; anexos con manuales y enlaces.
Se reemplaza el cuerpo explicativo de la guía, incluidas la tabla de tecnologías de ejemplo y las listas de instrucciones. No hay texto de usuario, gráficos ni objetos que deban permanecer en el cuerpo. Las secciones de portada e índice se materializan como páginas del informe. No se inventan datos personales, encuestas, métricas ni pruebas de usuarios. Se registra un solo integrante por redacción individual; portada totalmente vacía.
Fuente tipográfica visual: sans serif 12 pt; títulos de sección en negrita 12 a 14 pt; títulos de documento 18 pt negros. Se agregan estilos Word Title y Heading 1 porque la guía carece de ellos. Numeración de páginas y tablas de contenido son extensiones necesarias por su exigencia de índice paginado. Sin adornos ni líneas debajo del título.
Renderizador empaquetado intentado: falta LibreOffice en Windows. Alternativa: Word COM oculto para exportar PDF y actualizar índice, Poppler empaquetado para PNG. Se inspeccionan todas las páginas finales. Se permiten nuevas relaciones solo para las capturas añadidas, navegación y pies de página. No hay controles, comentarios ni imágenes originales preservables.
''',encoding='utf-8')
print('Contrato y huella de la referencia guardados')
