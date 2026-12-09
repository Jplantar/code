'use strict';

const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');
const { all } = require('../db');
const {
  listCertificates,
  getCategory,
  normaliseCertificateFilters
} = require('./queries');
const { formatDate } = require('./format');

const REPORT_TYPES = {
  all_trainers: {
    label: 'All Registered Trainers',
    description: 'Complete directory of trainers registered in the system.'
  },
  all_certificates: {
    label: 'All Certificates',
    description: 'Every certificate on record with its computed status.'
  },
  active: {
    label: 'Active Certificates',
    description: 'Certificates that are currently valid.'
  },
  expiring: {
    label: 'Expiring Soon Certificates',
    description: 'Certificates expiring within the next three months.'
  },
  expired: {
    label: 'Expired Certificates',
    description: 'Certificates that have already passed their expiration date.'
  }
};

function normaliseReportFilters(query = {}) {
  const filters = normaliseCertificateFilters(query);
  delete filters.status;
  return filters;
}

function filterSummary(filters, isTrainerReport = false) {
  const parts = [];
  if (filters.category_id) {
    const category = getCategory(filters.category_id);
    if (category) parts.push(`Category: ${category.name}`);
  }
  if (filters.date_from || filters.date_to) {
    const label = isTrainerReport ? 'Registered' : 'Expiration';
    parts.push(`${label}: ${filters.date_from ? formatDate(filters.date_from) : 'any'} to ${filters.date_to ? formatDate(filters.date_to) : 'any'}`);
  }
  if (filters.search) parts.push(`Search: "${filters.search}"`);
  return parts.length ? parts.join('  •  ') : 'All records';
}

function trainerRows(filters) {
  const conditions = [];
  const params = {};

  if (filters.date_from) {
    conditions.push('date(t.created_at) >= date(:date_from)');
    params.date_from = filters.date_from;
  }
  if (filters.date_to) {
    conditions.push('date(t.created_at) <= date(:date_to)');
    params.date_to = filters.date_to;
  }
  if (filters.category_id) {
    conditions.push('EXISTS (SELECT 1 FROM certificates c WHERE c.trainer_id = t.id AND c.category_id = :category_id)');
    params.category_id = filters.category_id;
  }
  if (filters.search) {
    conditions.push('(t.full_name LIKE :search OR t.trainer_code LIKE :search OR t.email LIKE :search)');
    params.search = `%${filters.search}%`;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  return all(
    `SELECT t.*,
       (SELECT COUNT(*) FROM certificates c WHERE c.trainer_id = t.id) AS certificate_count,
       (SELECT MIN(c.expiration_date) FROM certificates c
         WHERE c.trainer_id = t.id AND date(c.expiration_date) >= date('now','localtime')) AS next_expiration
     FROM trainers t
     ${where}
     ORDER BY t.full_name ASC`,
    params
  );
}

/**
 * Build a tabular report dataset.
 * @returns {{type:string,title:string,description:string,filters:string,columns:Array,rows:Array,isTrainerReport:boolean}}
 */
function buildReport(type, filters = {}) {
  const meta = REPORT_TYPES[type] || REPORT_TYPES.all_certificates;
  const isTrainerReport = type === 'all_trainers';

  if (isTrainerReport) {
    const rows = trainerRows(filters).map((trainer) => ({
      trainer_code: trainer.trainer_code,
      full_name: trainer.full_name,
      contact_number: trainer.contact_number,
      email: trainer.email,
      address: trainer.address || '',
      certificate_count: trainer.certificate_count,
      next_expiration: trainer.next_expiration ? formatDate(trainer.next_expiration) : '—',
      created_at: formatDate(trainer.created_at)
    }));

    return {
      type,
      title: meta.label,
      description: meta.description,
      filters: filterSummary(filters, true),
      isTrainerReport,
      columns: [
        { key: 'trainer_code', header: 'Trainer ID', width: 14 },
        { key: 'full_name', header: 'Full Name', width: 24 },
        { key: 'contact_number', header: 'Contact Number', width: 16 },
        { key: 'email', header: 'Email Address', width: 26 },
        { key: 'address', header: 'Address', width: 30 },
        { key: 'certificate_count', header: 'Certificates', width: 11, align: 'center' },
        { key: 'next_expiration', header: 'Next Expiration', width: 14 },
        { key: 'created_at', header: 'Registered', width: 13 }
      ],
      rows
    };
  }

  const statusFilter = type === 'all_certificates' ? null : type;
  const { rows: certificates } = listCertificates(
    { ...filters, status: statusFilter || undefined },
    { sort: 'expiration_asc', limit: null }
  );

  return {
    type,
    title: meta.label,
    description: meta.description,
    filters: filterSummary(filters),
    isTrainerReport: false,
    columns: [
      { key: 'certificate_number', header: 'Certificate No.', width: 18 },
      { key: 'trainer_code', header: 'Trainer ID', width: 13 },
      { key: 'full_name', header: 'Trainer Name', width: 24 },
      { key: 'category_name', header: 'Category', width: 22 },
      { key: 'issue_date', header: 'Issue Date', width: 13 },
      { key: 'expiration_date', header: 'Expiration', width: 13 },
      { key: 'days_left', header: 'Days Left', width: 10, align: 'center' },
      { key: 'status', header: 'Status', width: 13 }
    ],
    rows: certificates.map((certificate) => ({
      certificate_number: certificate.certificate_number,
      trainer_code: certificate.trainer_code,
      full_name: certificate.full_name,
      category_name: certificate.category_name,
      issue_date: formatDate(certificate.issue_date),
      expiration_date: formatDate(certificate.expiration_date),
      days_left: certificate.days_left,
      status: certificate.status === 'expiring' ? 'Expiring Soon' : certificate.status.charAt(0).toUpperCase() + certificate.status.slice(1)
    }))
  };
}

const STATUS_COLORS = {
  Active: '#0f9d76',
  'Expiring Soon': '#b45309',
  Expired: '#c02637'
};

/** Stream a PDF report to the response. */
function renderPdf(dataset, res) {
  const fileName = `${dataset.type}-report-${new Date().toISOString().slice(0, 10)}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);

  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margins: { top: 40, bottom: 46, left: 36, right: 36 },
    bufferPages: true,
    info: {
      Title: dataset.title,
      Author: 'TVET Trainer Certification Monitoring System',
      Subject: dataset.filters
    }
  });

  doc.pipe(res);

  const pageWidth = doc.page.width;
  const pageHeight = doc.page.height;
  const left = doc.page.margins.left;
  const right = doc.page.margins.right;
  const contentWidth = pageWidth - left - right;
  const bottomLimit = pageHeight - doc.page.margins.bottom;

  const totalWeight = dataset.columns.reduce((sum, column) => sum + (column.width || 12), 0);
  const columns = dataset.columns.map((column) => ({
    ...column,
    pxWidth: Math.floor((column.width / totalWeight) * contentWidth)
  }));

  function drawHeader() {
    doc.rect(0, 0, pageWidth, 6).fill('#fdc800');
    doc.fillColor('#0038a8').font('Helvetica-Bold').fontSize(8)
      .text('TVET TRAINER CERTIFICATION MONITORING SYSTEM', left, 26, { characterSpacing: 1 });
    doc.fillColor('#002147').font('Helvetica-Bold').fontSize(18)
      .text(dataset.title, left, 40, { width: contentWidth });
    doc.fillColor('#64748b').font('Helvetica').fontSize(9)
      .text(dataset.description, left, 64, { width: contentWidth });
    doc.fillColor('#475569').font('Helvetica').fontSize(8.5)
      .text(`Filters: ${dataset.filters}`, left, 78, { width: contentWidth });
    doc.text(`Generated: ${new Date().toLocaleString('en-GB')}  •  Total records: ${dataset.rows.length}`, left, 90, {
      width: contentWidth
    });
  }

  function drawTableHeader(y) {
    const height = 26;
    doc.rect(left, y, contentWidth, height).fill('#002147');
    let x = left;
    for (const column of columns) {
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.3)
        .text(column.header, x + 5, y + 8, {
          width: column.pxWidth - 10,
          align: column.align || 'left',
          lineBreak: false,
          ellipsis: true
        });
      x += column.pxWidth;
    }
    return y + height;
  }

  drawHeader();
  let y = 112;
  y = drawTableHeader(y);

  const padding = 5;
  const fontSize = 8.3;

  dataset.rows.forEach((row, rowIndex) => {
    const heights = columns.map((column) => {
      const value = row[column.key] == null ? '' : String(row[column.key]);
      return doc.font('Helvetica').fontSize(fontSize)
        .heightOfString(value, { width: column.pxWidth - padding * 2 }) + padding * 2;
    });
    const rowHeight = Math.max(19, Math.min(Math.max(...heights), 52));

    if (y + rowHeight > bottomLimit) {
      doc.addPage();
      y = 36;
      y = drawTableHeader(y);
    }

    if (rowIndex % 2 === 0) {
      doc.rect(left, y, contentWidth, rowHeight).fill('#f1f5f9');
    }

    let x = left;
    for (const column of columns) {
      const raw = row[column.key];
      const value = raw == null ? '' : String(raw);
      const color = column.key === 'status' ? (STATUS_COLORS[value] || '#1e293b') : '#1e293b';
      doc.fillColor(color)
        .font(column.key === 'status' ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(fontSize)
        .text(value, x + padding, y + padding, {
          width: column.pxWidth - padding * 2,
          height: rowHeight - padding * 2,
          align: column.align || 'left',
          ellipsis: true
        });
      x += column.pxWidth;
    }

    doc.strokeColor('#e2e8f0').lineWidth(0.5)
      .moveTo(left, y + rowHeight).lineTo(left + contentWidth, y + rowHeight).stroke();
    y += rowHeight;
  });

  if (dataset.rows.length === 0) {
    doc.fillColor('#64748b').font('Helvetica-Oblique').fontSize(10)
      .text('No records matched the selected filters.', left, y + 20, { width: contentWidth, align: 'center' });
  }

  const range = doc.bufferedPageRange();
  for (let page = 0; page < range.count; page += 1) {
    doc.switchToPage(range.start + page);
    doc.page.margins.bottom = 0;
    doc.fillColor('#94a3b8').font('Helvetica').fontSize(8)
      .text(
        `TVET Certification Monitoring System  •  Page ${page + 1} of ${range.count}`,
        left,
        pageHeight - 26,
        { width: contentWidth, align: 'center', lineBreak: false }
      );
  }

  doc.end();
}

/** Stream an Excel report to the response. */
async function renderExcel(dataset, res) {
  const fileName = `${dataset.type}-report-${new Date().toISOString().slice(0, 10)}.xlsx`;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'TVET Trainer Certification Monitoring System';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Report', {
    views: [{ state: 'frozen', ySplit: 1 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
  });

  sheet.columns = dataset.columns.map((column) => ({
    header: column.header,
    key: column.key,
    width: Math.max(12, Math.round((column.width || 12) * 1.15)),
    style: { alignment: { vertical: 'middle', horizontal: column.align || 'left', wrapText: true } }
  }));

  const header = sheet.getRow(1);
  header.height = 26;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002147' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFFDC800' } } };
  });

  dataset.rows.forEach((row, index) => {
    const added = sheet.addRow(row);
    added.height = 20;
    if (index % 2 === 0) {
      added.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      });
    }
    added.eachCell((cell) => {
      cell.font = { size: 9.5, color: { argb: 'FF1E293B' } };
      cell.border = { bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } } };
    });
  });

  if (dataset.rows.length > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: dataset.columns.length }
    };
  }

  const info = workbook.addWorksheet('Report Info');
  info.columns = [{ width: 24 }, { width: 80 }];
  info.addRows([
    ['Report', dataset.title],
    ['Description', dataset.description],
    ['Filters', dataset.filters],
    ['Generated', new Date().toLocaleString('en-GB')],
    ['Total records', dataset.rows.length],
    ['System', 'TVET Trainer Certification Monitoring System']
  ]);
  info.getColumn(1).font = { bold: true, color: { argb: 'FF0038A8' } };

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  await workbook.xlsx.write(res);
  res.end();
}

module.exports = {
  REPORT_TYPES,
  buildReport,
  normaliseReportFilters,
  filterSummary,
  renderPdf,
  renderExcel
};
