import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reportWorkbook,reportPdf,type ReportExport} from '../src/features/reports/domain/export-report';

const report:ReportExport={title:'Solicitudes de materiales',organization:'Organización de prueba',project:'Proyecto de redes',filters:'Desde: 2026-01-01 · Estado: Todos',description:'Los importes solicitados no representan gastos ejecutados.',generatedAt:new Date('2026-12-12T15:00:00Z'),rows:Array.from({length:95},(_,i)=>({id:String(i),projectId:'project',day:'2026-12-12',cells:{Solicitud:'SOL-'+i,Material:i===0?'=HYPERLINK("https://example.invalid")':'Cable categoría 7a y accesorios de conexión para el laboratorio',Cantidad:i+1,'Costo unitario':25.5,Estado:'Pendiente',...(i===94?{Observación:'Última fila fuera de la primera página'}:{})}}))};

test('exportación Excel: todas las filas, metadatos, columnas variables y números sin fórmulas',async()=>{
 const book=await reportWorkbook(report);
 const {default:ExcelJS}=await import('exceljs');
 const read=new ExcelJS.Workbook();await read.xlsx.load(await book.xlsx.writeBuffer());
 const sheet=read.getWorksheet('Datos')!;
 assert.equal(sheet.rowCount,96);
 assert.equal(sheet.getCell('B2').value,report.rows[0].cells.Material);
 assert.equal(sheet.getCell('B2').type,ExcelJS.ValueType.String,'Un valor que comienza con = no se convierte en fórmula');
 assert.equal(sheet.getCell('C96').value,95);
 assert.equal(sheet.getCell('D96').value,25.5);
 assert.equal(sheet.getCell('F96').value,'Última fila fuera de la primera página');
 assert.equal(read.getWorksheet('Información')!.getCell('B3').value,'Proyecto de redes');
 assert.ok(sheet.autoFilter);
});

test('exportación PDF: archivo real multipágina con título y última fila',async()=>{
 const doc=await reportPdf(report);
 assert.ok(doc.getNumberOfPages()>1);
 const output=doc.output();
 assert.ok(output.startsWith('%PDF-'));
 assert.ok(output.includes('SOL-94'));
 assert.ok(output.includes('Proyecto de redes'));
 assert.ok(output.includes('Solicitudes de materiales'));
});
