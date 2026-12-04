import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import Papa from 'papaparse';
import { save } from '@tauri-apps/plugin-dialog';
import { api, RaceEvent, Runner } from './api';
import { categoriesOf, fmtClock, fmtElapsed, fmtPace, Results, ResultRow, slug } from './results';

export type PdfScope = 'overall' | 'gender' | 'full';

/** jsPDF's built-in fonts only cover Latin-1. */
export function hasNonLatin(rows: ResultRow[]): boolean {
  return rows.some((r) => /[^\u0000-ÿ]/.test(r.name + r.category + r.club));
}

async function saveBytes(defaultName: string, ext: string, label: string, bytes: Uint8Array): Promise<string | null> {
  const path = await save({ defaultPath: defaultName, filters: [{ name: label, extensions: [ext] }] });
  if (!path) return null;
  await api.writeFile(path, bytes);
  return path;
}

export async function exportCsv(ev: RaceEvent, res: Results): Promise<string | null> {
  const data = [
    ['Position', 'Gender Position', 'Category Position', 'BIB', 'Name', 'Gender', 'Category', 'Club', 'Finish Time', 'Pace (min/km)', 'Recorded At', 'Registered'],
    ...res.rows.map((r) => [
      r.pos,
      r.genderPos ?? '',
      r.catPos ?? '',
      r.bib,
      r.name,
      r.gender,
      r.category,
      r.club,
      fmtElapsed(r.elapsed),
      fmtPace(r.elapsed, ev.distanceKm),
      new Date(r.record.tsMs).toLocaleString('en-GB', { hour12: false }) + '.' + Math.floor((r.record.tsMs % 1000) / 100),
      r.registered ? 'Yes' : 'No',
    ]),
    ...res.disqualified.map((r) => ['DQ', '', '', r.bib, r.name, r.gender, r.category, r.club, fmtElapsed(r.elapsed), '', '', 'Yes']),
    ...res.notFinished.filter((r) => r.status).map((r) => [r.status, '', '', r.bib, r.name, r.gender, r.category, r.club, '', '', '', 'Yes']),
  ];
  const csv = '﻿' + Papa.unparse(data);
  return saveBytes(`${slug(ev.name)}-results.csv`, 'csv', 'CSV', new TextEncoder().encode(csv));
}

const INDIGO: [number, number, number] = [79, 70, 229];

export async function exportPdf(ev: RaceEvent, res: Results, runners: Runner[], scope: PdfScope): Promise<string | null> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const generated = new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const meta = [ev.eventDate, ev.location, `${ev.distanceKm} km`].filter(Boolean).join('  ·  ');

  const header = (section: string) => {
    doc.setFillColor(...INDIGO);
    doc.rect(0, 0, W, 3, 'F');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.text(ev.name, 14, 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text(meta, 14, 21);
    if (ev.organizer) doc.text(`Organized by ${ev.organizer}`, 14, 26);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...INDIGO);
    doc.text(section.toUpperCase(), W - 14, 15, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Official results', W - 14, 21, { align: 'right' });
    if (ev.startMs) doc.text(`Start ${fmtClock(ev.startMs, false)}`, W - 14, 26, { align: 'right' });
    doc.setDrawColor(226, 232, 240);
    doc.line(14, 30, W - 14, 30);
  };

  const table = (section: string, rows: ResultRow[], posOf: (r: ResultRow) => number | null, first: boolean) => {
    if (!first) doc.addPage();
    header(section);
    autoTable(doc, {
      startY: 34,
      margin: { left: 14, right: 14, top: 34, bottom: 16 },
      head: [['Pos', 'BIB', 'Name', 'Gender', 'G.Pos', 'Category', 'Time', 'Pace', 'Recorded at']],
      body: rows.length
        ? rows.map((r) => [posOf(r) ?? '', r.bib, r.name + (r.club ? `\n${r.club}` : ''), r.gender, r.genderPos ?? '', r.category || '', fmtElapsed(r.elapsed), fmtPace(r.elapsed, ev.distanceKm), fmtClock(r.record.tsMs)])
        : [[{ content: 'No finishers', colSpan: 9, styles: { halign: 'center', textColor: [148, 163, 184] } }]],
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8.8, cellPadding: { top: 2.2, bottom: 2.2, left: 2, right: 2 }, lineColor: [226, 232, 240], lineWidth: 0.2, textColor: [30, 41, 59], valign: 'middle' },
      headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontStyle: 'bold', fontSize: 8 },
      alternateRowStyles: { fillColor: [250, 251, 253] },
      columnStyles: {
        0: { halign: 'center', fontStyle: 'bold', cellWidth: 11 },
        1: { fontStyle: 'bold', cellWidth: 14 },
        2: { cellWidth: 'auto' },
        3: { cellWidth: 16 },
        4: { halign: 'center', cellWidth: 12 },
        5: { cellWidth: 22 },
        6: { fontStyle: 'bold', cellWidth: 21 },
        7: { cellWidth: 17 },
        8: { cellWidth: 21, textColor: [100, 116, 139] },
      },
      didParseCell: (d) => {
        if (d.section === 'body' && d.column.index === 0 && rows.length) {
          const p = Number(d.cell.raw);
          if (p === 1) d.cell.styles.fillColor = [254, 243, 199];
          else if (p === 2) d.cell.styles.fillColor = [241, 245, 249];
          else if (p === 3) d.cell.styles.fillColor = [255, 237, 213];
        }
      },
      didDrawPage: () => header(section),
    });
  };

  const rows = res.rows;
  let first = true;
  if (scope === 'overall' || scope === 'full') {
    table('Overall', rows, (r) => r.pos, first);
    first = false;
  }
  if (scope === 'gender' || scope === 'full') {
    for (const g of ['Male', 'Female', 'Other']) {
      const gr = rows.filter((r) => r.gender === g);
      if (!gr.length && g === 'Other') continue;
      table(g, gr, (r) => r.genderPos, first);
      first = false;
    }
  }
  if (scope === 'full') {
    for (const c of categoriesOf(runners)) {
      for (const g of ['Male', 'Female', 'Other']) {
        const cr = rows.filter((r) => r.category === c && r.gender === g);
        if (!cr.length) continue;
        table(`${c} · ${g}`, cr, (r) => r.catPos, first);
      }
    }
    const out = [
      ...res.disqualified.map((r) => ['DQ', r.bib, r.name, r.gender, r.category]),
      ...res.notFinished.filter((r) => r.status).map((r) => [r.status, r.bib, r.name, r.gender, r.category]),
    ];
    if (out.length) {
      doc.addPage();
      header('DNF / DNS / DQ');
      autoTable(doc, {
        startY: 34,
        margin: { left: 14, right: 14, top: 34, bottom: 16 },
        head: [['Status', 'BIB', 'Name', 'Gender', 'Category']],
        body: out,
        theme: 'grid',
        styles: { fontSize: 9, lineColor: [226, 232, 240], lineWidth: 0.2 },
        headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105] },
        didDrawPage: () => header('DNF / DNS / DQ'),
      });
    }
  }

  // footer with page numbers
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(`Generated ${generated} · RaceTime`, 14, H - 8);
    doc.text(`Page ${i} of ${n}`, W - 14, H - 8, { align: 'right' });
  }
  const bytes = new Uint8Array(doc.output('arraybuffer'));
  const suffix = scope === 'overall' ? 'overall' : scope === 'gender' ? 'by-gender' : 'full';
  return saveBytes(`${slug(ev.name)}-results-${suffix}.pdf`, 'pdf', 'PDF', bytes);
}
