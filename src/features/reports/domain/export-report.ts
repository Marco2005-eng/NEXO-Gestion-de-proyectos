import type {ReportRow} from './report-rows';

export type ReportExport = {
  title: string;
  organization: string;
  project: string;
  filters: string;
  description: string;
  generatedAt: Date;
  rows: ReportRow[];
};

export function exportHeaders(rows: ReportRow[]) {
  return Array.from(new Set(rows.flatMap(row => Object.keys(row.cells))));
}

export async function reportWorkbook(report: ReportExport) {
  const {default: ExcelJS} = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = 'Nexo';
  book.created = report.generatedAt;
  const context = book.addWorksheet('Información');
  context.columns = [{width:22}, {width:100}];
  [['Reporte',report.title],['Organización',report.organization],['Proyecto',report.project],
    ['Filtros',report.filters],['Generado',report.generatedAt.toLocaleString('es-PE',{timeZone:'America/Lima'})],
    ['Registros',report.rows.length],['Descripción',report.description]].forEach(values => context.addRow(values));
  context.getColumn(1).font = {bold:true};
  context.getColumn(2).alignment = {wrapText:true,vertical:'top'};
  context.getRow(7).height = 55;
  const sheet = book.addWorksheet('Datos',{views:[{state:'frozen',ySplit:1}]});
  const headers = exportHeaders(report.rows);
  sheet.addRow(headers);
  for (const row of report.rows) sheet.addRow(headers.map(header => row.cells[header] ?? ''));
  sheet.getRow(1).font = {bold:true,color:{argb:'FFFFFFFF'}};
  sheet.getRow(1).fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF3155D9'}};
  sheet.getRow(1).height = 30;
  headers.forEach((header,index) => {
    const column = sheet.getColumn(index+1);
    column.width = Math.min(48, Math.max(18, header.length+3));
    column.alignment = {vertical:'top',wrapText:true};
  });
  if(headers.length) sheet.autoFilter = {from:{row:1,column:1},to:{row:1,column:headers.length}};
  sheet.pageSetup = {orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0};
  return book;
}

export async function reportPdf(report: ReportExport) {
  const [{jsPDF},{autoTable}] = await Promise.all([import('jspdf'),import('jspdf-autotable')]);
  const doc = new jsPDF({orientation:'landscape',unit:'mm',format:'a4'});
  doc.setProperties({title:report.title,author:'Nexo',subject:report.project});
  const width = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica','bold');doc.setFontSize(16);
  const titleLines=doc.splitTextToSize('Nexo · '+report.title,width-28);
  doc.text(titleLines,14,16);
  let y=18+titleLines.length*6;
  doc.setFont('helvetica','normal');doc.setFontSize(9);
  const metadata=[report.organization+' · '+report.project,report.filters,
    report.generatedAt.toLocaleString('es-PE',{timeZone:'America/Lima'})+' (Lima) · '+report.rows.length+' registros',report.description];
  for(const text of metadata){const lines=doc.splitTextToSize(text,width-28);doc.text(lines,14,y);y+=lines.length*4+2;}
  const headers=exportHeaders(report.rows);
  autoTable(doc,{
    startY:y+2,head:[headers],body:report.rows.map(row=>headers.map(header=>row.cells[header]??'')),
    theme:'striped',styles:{font:'helvetica',fontSize:8,cellPadding:2,overflow:'linebreak'},
    headStyles:{fillColor:[49,85,217]},margin:{top:16,right:14,bottom:16,left:14},
    horizontalPageBreak:true,horizontalPageBreakRepeat:0,rowPageBreak:'avoid',showHead:'everyPage'
  });
  const pages=doc.getNumberOfPages();
  for(let page=1;page<=pages;page++){
    doc.setPage(page);doc.setFontSize(8);doc.setTextColor(90);
    doc.text('Nexo · '+report.title,14,doc.internal.pageSize.getHeight()-8);
    doc.text(page+' / '+pages,width-14,doc.internal.pageSize.getHeight()-8,{align:'right'});
  }
  return doc;
}
