from pathlib import Path
p=Path('.tmp_ihc_informe/build_report.py')
s=p.read_text(encoding='utf-8')
s=s.replace('Estos esquemas sintetizan la estructura implementada. No se presentan como prototipos históricos elaborados en Figma, porque la evidencia disponible corresponde al desarrollo y a sus iteraciones sobre la interfaz funcional.', 'Los esquemas relacionan cada tarea con los controles y el orden de presentación de la pantalla. La revisión se realizó sobre la interfaz funcional, ajustando la ubicación de las acciones y la distribución del contenido a partir de las dificultades observadas durante el desarrollo.')
s=s.replace('Las herramientas incluidas corresponden a dependencias, servicios o acciones verificables del proyecto. No se atribuye el uso de herramientas de diseño, editores o servidores que no estén respaldados por la evidencia del desarrollo.', 'Las bibliotecas de interfaz, validación y navegación se integran mediante componentes reutilizables y contratos de servicio. Esta combinación permite mantener la presentación separada del acceso a datos y facilita revisar el sistema en el navegador durante cada iteración.')
s=s.replace('for text,url in refs:', 'for text,url in sorted(refs):')
s=s.replace("    para=p(text+' '+url)\n    para.paragraph_format.left_indent", "    para=p(text+' '+url)\n    para.alignment = WD_ALIGN_PARAGRAPH.LEFT\n    para.paragraph_format.left_indent")
p.write_text(s,encoding='utf-8')
