import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import reportFont from './report-font.js';
const cash = (c) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    c / 100,
  );
const usd = (c) => ({ value: c / 100, display: cash(c) });
const label = (v) => (v && typeof v === 'object' ? v.display : String(v ?? ''));
function sections(r, f) {
  const names = (rows, key) =>
    rows.map((v) => [
      v[key],
      usd(v.cents),
      v.worked,
      v.completed,
      usd(v.average),
    ]);
  const head = [
    'Name',
    'Approved (USD)',
    'Shifts worked',
    'Completed',
    'Average (USD)',
  ];
  return [
    [
      'Report details',
      ['Filter', 'Selection'],
      [
        ['Reporting period', r.period],
        ['From', r.from],
        ['Through', r.to],
        ['Employee', f.employee || 'All employees'],
        ['Model', f.model || 'All models'],
        ['Approval status', r.status],
        [
          'Reporting basis',
          'Approved revenue by shift start date in Europe/Sarajevo. Includes approved sample-account submissions.',
        ],
      ],
    ],
    [
      'Period summary',
      ['Measure', 'Value'],
      [
        ['Approved revenue (USD)', usd(r.totals.cents)],
        ['Pending approval (USD)', usd(r.totals.pending)],
        ['Rejected (USD)', usd(r.totals.rejected)],
        ['Revenue submissions', r.totals.count],
        ['Shifts worked', r.totals.worked],
        ['Shifts completed', r.totals.completed],
        ['Average per worked shift (USD)', usd(r.totals.average)],
        ['Previous period', r.previous.from + ' – ' + r.previous.to],
        ['Previous approved revenue (USD)', usd(r.previous.cents)],
        ...(r.change != null
          ? [['Change from previous period', r.change + '%']]
          : []),
      ],
    ],
    ['Employees', head, names(r.people, 'name')],
    ['Models', head, names(r.models, 'name')],
    ...[
      ['Daily revenue', r.days],
      ['Weekly revenue', r.weeks],
      ['Monthly revenue', r.months],
    ].map(([s, rows]) => [
      s,
      ['Period starting', ...head.slice(1)],
      names(rows, 'date'),
    ]),
    [
      'Shift detail',
      [
        'Date',
        'Employee',
        'Model',
        'Status',
        'Reported (USD)',
        'Approved (USD)',
      ],
      r.shifts.map((s) => [
        s.date,
        s.employee,
        s.model_name,
        s.status || 'Unreported',
        s.submission ? usd(s.cents) : '',
        usd(s.official),
      ]),
    ],
  ];
}
function spreadsheet(data, format) {
  if (format === 'csv') {
    const grid = [['Ravelle Workforce · Revenue report (USD)']];
    for (const [title, heads, rows] of data)
      grid.push([], [title], heads, ...rows);
    const quote = (v) => {
      let s = label(v);
      if (/^[\s]*[=+@-]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    return new Blob(
      ['\uFEFF' + grid.map((r) => r.map(quote).join(',')).join('\r\n')],
      { type: 'text/csv;charset=utf-8' },
    );
  }
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ravelle Workforce';
  for (const [title, heads, rows] of data) {
    const sh = wb.addWorksheet(title, {
      views: [{ state: 'frozen', ySplit: 2 }],
    });
    sh.addRow(['Ravelle Workforce · ' + title + ' · USD']);
    sh.mergeCells(1, 1, 1, heads.length);
    sh.getRow(1).height = 29;
    sh.addRow(heads);
    for (const i of [1, 2])
      sh.getRow(i).eachCell((c) => {
        c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: i === 1 ? 'FF493563' : 'FF6B5181' },
        };
      });
    for (const row of rows) {
      const excel = sh.addRow(
        row.map((v) => (v && typeof v === 'object' ? v.value : v)),
      );
      row.forEach((v, i) => {
        if (v && typeof v === 'object')
          excel.getCell(i + 1).numFmt = '"$"#,##0.00';
      });
    }
    sh.columns.forEach((col, i) => {
      col.width =
        title === 'Report details' && i === 1 ? 80 : i === 0 ? 34 : 23;
    });
  }
  return wb.xlsx
    .writeBuffer()
    .then(
      (b) =>
        new Blob([b], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
    );
}
function pdf(data, r) {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  doc.addFileToVFS('RavelleReport.ttf', reportFont);
  doc.addFont('RavelleReport.ttf', 'Ravelle', 'normal');
  doc.setFont('Ravelle');
  let y = 0,
    page = 0;
  function pageTop() {
    if (page++) doc.addPage();
    doc.setFillColor(41, 29, 57);
    doc.rect(0, 0, 297, 25, 'F');
    doc.setTextColor(255);
    doc.setFontSize(16);
    doc.text('Ravelle Workforce', 13, 12);
    doc.setFontSize(9);
    doc.text('Revenue report  /  USD', 13, 19);
    doc.text(r.from + ' – ' + r.to, 284, 15, { align: 'right' });
    doc.setTextColor(70);
    doc.text(String(page), 284, 204, { align: 'right' });
    y = 34;
  }
  pageTop();
  for (const [title, heads, rows] of data) {
    const widths =
      heads.length === 2
        ? [86, 185]
        : heads.length === 6
          ? [32, 58, 58, 35, 44, 44]
          : [77, 54, 47, 40, 53];
    function header() {
      doc.setFontSize(13);
      doc.setTextColor(59, 37, 80);
      doc.text(title, 13, y);
      y += 4;
      doc.setFillColor(233, 226, 242);
      doc.rect(13, y, 271, 9, 'F');
      let x = 15;
      doc.setFontSize(9);
      heads.forEach((s, i) => {
        doc.text(s, x, y + 6);
        x += widths[i];
      });
      y += 10;
    }
    if (y > 165) pageTop();
    header();
    for (const row of rows) {
      doc.setFontSize(9);
      const cells = row.map((v, i) =>
        doc.splitTextToSize(label(v), widths[i] - 5),
      );
      const height = Math.max(...cells.map((v) => v.length), 1) * 4 + 4;
      if (y + height > 195) {
        pageTop();
        header();
      }
      let x = 15;
      doc.setTextColor(46);
      cells.forEach((v, i) => {
        doc.text(v, x, y + 4);
        x += widths[i];
      });
      y += height;
      doc.setDrawColor(232);
      doc.line(13, y - 1, 284, y - 1);
    }
    y += 9;
  }
  return doc.output('blob');
}
export async function makeRevenueExport(report, format, filters = {}) {
  const data = sections(report, filters);
  if (format === 'pdf') return pdf(data, report);
  if (['csv', 'xlsx'].includes(format)) return spreadsheet(data, format);
  throw Error('Choose CSV, Excel or PDF.');
}
