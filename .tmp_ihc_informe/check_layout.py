from docx import Document
from pathlib import Path
p=Path.cwd()/'.tmp_ihc_informe/Informe_final_Encuentralo_individual.docx'
d=Document(p)
print(d.tables[0]._tbl.xml[:2700])
