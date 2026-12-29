import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PdfService } from './pdf.service';

const LABELS = ['Employee ID', 'Full name', 'Work email', 'Reporting manager'];
const VALUES = ['QW-001', 'Asha Venkataraman Rao', 'asha.venkataraman@quickwage.example', 'Mohan'];
const table = (columns: number, rows: number, extra = '') =>
  Array.from({ length: rows }, () =>
    Object.fromEntries(
      Array.from({ length: columns }, (_, i) => [`${LABELS[i % 4]} ${i}`, VALUES[i % 4] + extra]),
    ),
  );
const pages = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)?.length;

describe('PdfService', () => {
  const service = new PdfService();

  it('keeps long text inside its row instead of spilling onto new pages', async () => {
    for (const columns of [4, 12, 20, 41]) {
      const pdf = await service.buildTable('Team list', table(columns, 45));
      if (process.env.PDF_SAMPLES) fs.writeFileSync(`tmp-${columns}.pdf`, pdf);
      expect(pages(pdf), `${columns} columns`).toBeLessThanOrEqual(5);
    }
    const long = await service.buildTable('Notes', table(12, 10, ' word'.repeat(500)));
    expect(pages(long)).toBeLessThanOrEqual(3);
  });

  it('writes a page for a report without rows', async () => {
    expect(pages(await service.buildTable('Empty', []))).toBe(1);
  });
});
