from pathlib import Path
from copy import deepcopy
from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt
r=Path.cwd()/'.tmp_ihc_informe'
src=Path(r'C:\Users\lenovo\Desktop\1110\2026-II\Interaccion Humano computador\IHC\docs\Informe_final_Encuentralo_individual.docx')
d=Document(src)
def gap():
 p=OxmlElement('w:p');pr=OxmlElement('w:pPr');sp=OxmlElement('w:spacing')
 sp.set(qn('w:line'),'160');sp.set(qn('w:lineRule'),'exact');sp.set(qn('w:after'),'80');pr.append(sp);p.append(pr)
 return p
splits=0
for t in list(d.tables):
 rows=list(t._tbl.tr_lst)
 for j,row in enumerate(rows[1:],1):
  texts=[''.join(c.itertext()) for c in row.tc_lst]
  first=''.join(row.tc_lst[0].itertext())
  if first.startswith('Destino'):
   second=deepcopy(t._tbl)
   for tr in list(second.tr_lst)[:j]: second.remove(tr)
   for tr in rows[j:]:t._tbl.remove(tr)
   t._tbl.addnext(second);t._tbl.addnext(gap())
   for tbl,widths in [(t._tbl,[3,6,6]),(second,[4,7,4])]:
    grid=tbl.find(qn('w:tblGrid'));grid.clear()
    for width in widths:
     col=OxmlElement('w:gridCol');col.set(qn('w:w'),str(round(width*1440/2.54)));grid.append(col)
    for tr in tbl.tr_lst:
     for tc,width in zip(tr.tc_lst,widths):
      pr=tc.get_or_add_tcPr()
      for el in list(pr):
       if el.tag==qn('w:gridSpan'):pr.remove(el)
      w=pr.find(qn('w:tcW'))
      if w is None:w=OxmlElement('w:tcW');pr.append(w)
      w.set(qn('w:w'),str(round(width*1440/2.54)));w.set(qn('w:type'),'dxa')
   splits+=1
   break
for t in d.tables:
 props=t._tbl.tblPr
 borders=props.find(qn('w:tblBorders'))
 if borders is not None:props.remove(borders)
 borders=OxmlElement('w:tblBorders')
 for edge in ['top','left','bottom','right','insideH','insideV']:
  el=OxmlElement(f'w:{edge}');el.set(qn('w:val'),'single');el.set(qn('w:sz'),'6');el.set(qn('w:color'),'333333');borders.append(el)
 props.append(borders)
 # Las tablas de datos repiten su encabezado al pasar de página.
 if t.rows and any(c.text.strip() for c in t.rows[0].cells):
  trpr=t.rows[0]._tr.get_or_add_trPr()
  if trpr.find(qn('w:tblHeader')) is None:trpr.append(OxmlElement('w:tblHeader'))
 nxt=t._tbl.getnext()
 if nxt is not None and nxt.tag==qn('w:tbl'):t._tbl.addnext(gap())
 elif nxt is not None and nxt.tag==qn('w:p'):
  from docx.text.paragraph import Paragraph
  para=Paragraph(nxt,t._parent)
  # Conservar el espaciado original de los párrafos para no crear páginas sueltas.
out=r/'Informe_final_Encuentralo_individual.docx'
d.save(out)
print('Tablas separadas:',splits,'Total de tablas con bordes:',len(d.tables))
