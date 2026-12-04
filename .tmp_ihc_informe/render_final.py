from pathlib import Path
from pdf2image import convert_from_path
from pypdf import PdfReader
from PIL import Image, ImageDraw
r=Path.cwd()/'.tmp_ihc_informe'
pdf=PdfReader(r/'informe.pdf')
for i,page in enumerate(pdf.pages):
 text=page.extract_text() or ''
 print(i+1,len(text),text[:95].replace('\n',' | '))
(r/'page-text.txt').write_text('\n\n'.join(f'PAGE {i+1}\n'+(p.extract_text() or '') for i,p in enumerate(pdf.pages)),encoding='utf-8')
imgs=convert_from_path(r/'informe.pdf',dpi=110,poppler_path=r'C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt\dependencies\native\poppler\Library\bin')
for i,img in enumerate(imgs): img.save(r/f'page-{i+1}.png')
for start in range(0,len(imgs),6):
 sheet=Image.new('RGB',(1200,1150),'#ddd')
 for j,img in enumerate(imgs[start:start+6]):
  thumb=img.copy();thumb.thumbnail((380,520));x=(j%3)*400;y=(j//3)*575
  sheet.paste(thumb,(x,y+25));ImageDraw.Draw(sheet).text((x+8,y+5),f'Pagina {start+j+1}',fill='black')
 sheet.save(r/f'sheet-{start//6+1}.png')
