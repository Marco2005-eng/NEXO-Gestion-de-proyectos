from pathlib import Path
from pdf2image import convert_from_path
p=Path.cwd()/'.tmp_ihc_informe'
imgs=convert_from_path(p/'modelo.pdf',dpi=85,poppler_path=r'C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt\dependencies\native\poppler\Library\bin')
print('PAGES',len(imgs))
for i,img in enumerate(imgs): img.save(p/f'modelo-{i+1}.png')
