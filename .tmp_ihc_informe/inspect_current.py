from docx import Document
p=r'C:\Users\lenovo\Desktop\1110\2026-II\Interaccion Humano computador\IHC\docs\Informe_final_Encuentralo_individual.docx'
d=Document(p)
for i,t in enumerate(d.tables):
 print(i,len(t.rows),len(t.columns),[c.text[:45] for c in t.rows[0].cells])
 for j,row in enumerate(t.rows[1:],1):
  if row.cells[0].text in ['Destino','Capa','Principio de IHC']:print(' SPLIT',j,[c.text for c in row.cells])
