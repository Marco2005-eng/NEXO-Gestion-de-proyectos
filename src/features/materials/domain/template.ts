import type ExcelJS from 'exceljs';

export async function generateMaterialExcelWorkbook(
  ExcelModule: typeof ExcelJS,
  withExamples = true
): Promise<ExcelJS.Workbook> {
  const book = new ExcelModule.Workbook();
  book.creator = 'Nexo - Gestión Empresarial';
  book.created = new Date();

  const ws = book.addWorksheet('Materiales', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'Código', key: 'sku', width: 18 },
    { header: 'Material', key: 'name', width: 34 },
    { header: 'Unidad', key: 'unit', width: 16 },
    { header: 'Cantidad', key: 'quantity', width: 14 },
    { header: 'Precio', key: 'price', width: 16 },
    { header: 'Stock mínimo', key: 'minimum', width: 16 },
    { header: 'Tipo', key: 'kind', width: 18 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF1D4ED8' } },
      bottom: { style: 'thin', color: { argb: 'FF1D4ED8' } },
      left: { style: 'thin', color: { argb: 'FF1D4ED8' } },
      right: { style: 'thin', color: { argb: 'FF1D4ED8' } },
    };
  });

  if (withExamples) {
    const sampleRows = [
      ['MAT-CAT6', 'Cable de red CAT6', 'metro', 100, 2.5, 20, 'consumible'],
      ['MAT-RJ45', 'Conector RJ45', 'unidad', 50, 0.8, 10, 'consumible'],
      ['EQ-TEST', 'Probador de red', 'unidad', 2, 85, 1, 'retornable'],
    ];
    for (const r of sampleRows) {
      const added = ws.addRow(r);
      added.height = 21;
      added.getCell(4).numFmt = '0.##';
      added.getCell(5).numFmt = '0.00';
      added.getCell(6).numFmt = '0.##';
    }
  }

  const guide = book.addWorksheet('Instrucciones');
  guide.columns = [
    { header: 'Columna', key: 'col', width: 22 },
    { header: 'Obligatorio', key: 'req', width: 14 },
    { header: 'Descripción y formato permitido', key: 'desc', width: 58 },
    { header: 'Ejemplo válido', key: 'ex', width: 24 },
  ];
  const gHeader = guide.getRow(1);
  gHeader.height = 25;
  gHeader.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });
  const rules = [
    [
      'Código',
      'Sí (*)',
      'Código único o SKU del material (máx. 40 caracteres, sin duplicados en la misma hoja).',
      'MAT-CAT6',
    ],
    [
      'Material',
      'Sí (*)',
      'Nombre o descripción clara del material o equipo (máx. 200 caracteres).',
      'Cable de red CAT6',
    ],
    [
      'Unidad',
      'Sí (*)',
      'Unidad de medida (unidad, metro, caja, rollo, litro, kg, par, etc.).',
      'metro',
    ],
    [
      'Cantidad',
      'Sí (*)',
      'Cantidad numérica entre 0 y 1 000 000 (hasta 4 decimales, sin fórmulas ni separador de miles).',
      '100',
    ],
    [
      'Precio',
      'Sí (*)',
      'Costo o precio unitario en soles (S/), numérico con hasta 4 decimales.',
      '2.50',
    ],
    [
      'Stock mínimo',
      'Opcional',
      'Cantidad mínima para activar alerta de reposición (por defecto 0).',
      '20',
    ],
    [
      'Tipo',
      'Opcional',
      'Escribe "consumible" (se agota en obra) o "retornable" (herramienta/equipo que se devuelve).',
      'consumible',
    ],
  ];
  for (const r of rules) {
    const row = guide.addRow(r);
    row.height = 22;
  }

  return book;
}
