import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { Writable } from 'node:stream';

type Row = Record<string, unknown>;

const A4_LANDSCAPE = { width: 841.89, height: 595.28 };
const MARGIN = 40;
/** Many columns widen the page instead of squeezing the text. */
const MIN_COLUMN_WIDTH = 72;
const CELL = { x: 4, y: 6 };
const MIN_ROW_HEIGHT = 20;
/** Room for about eight lines; longer text ends in "…". */
const MAX_ROW_HEIGHT = 96;
const HEADER_FONT = { name: 'Helvetica-Bold', size: 10 };
const BODY_FONT = { name: 'Helvetica', size: 9 };

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value as string | number | bigint | boolean | symbol);
}

@Injectable()
export class PdfService {
  async buildTable(title: string, rows: Row[]): Promise<Buffer> {
    const chunks: Buffer[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        chunks.push(chunk);
        callback();
      },
    });
    await this.streamTable(title, rows, sink, { maxRows: Infinity });
    return Buffer.concat(chunks);
  }

  /**
   * Streams a PDF directly to the given Writable. Columns are inferred from
   * the first row. Supports async iterables (e.g. a DB cursor).
   *
   * PDF is not suitable for very large datasets — 1M rows is ~25k pages.
   * `maxRows` protects callers from accidentally generating multi-GB files.
   */
  async streamTable(
    title: string,
    rows: AsyncIterable<Row> | Iterable<Row>,
    out: Writable,
    opts: { maxRows?: number } = {},
  ): Promise<void> {
    const maxRows = opts.maxRows ?? 50_000;
    let doc: PDFKit.PDFDocument | null = null;
    let columns: string[] = [];
    let colWidth = 0;
    let y = 0;

    /** Opens the document once the number of columns, and so the page width, is known. */
    const open = (width: number) => {
      const opened = new PDFDocument({ size: [width, A4_LANDSCAPE.height], margin: MARGIN });
      opened.pipe(out);
      opened.fontSize(18).text(title, { align: 'center' }).moveDown(0.5);
      opened
        .fontSize(9)
        .fillColor('#666')
        .text(new Date().toISOString(), { align: 'right' })
        .fillColor('#000')
        .moveDown();
      y = opened.y;
      return opened;
    };

    /** Draws one line of cells, as tall as its longest text. */
    const drawRow = (pdf: PDFKit.PDFDocument, cells: string[], isHeader = false) => {
      const font = isHeader ? HEADER_FONT : BODY_FONT;
      pdf.font(font.name).fontSize(font.size);
      const width = colWidth - CELL.x * 2;
      const textHeight = Math.max(...cells.map((text) => pdf.heightOfString(text, { width })));
      const height = Math.min(Math.max(MIN_ROW_HEIGHT, textHeight + CELL.y * 2), MAX_ROW_HEIGHT);
      if (!isHeader && y + height > pdf.page.height - MARGIN) {
        pdf.addPage();
        y = MARGIN;
        drawRow(pdf, columns, true);
        pdf.font(font.name).fontSize(font.size);
      }
      cells.forEach((text, i) => {
        const x = MARGIN + i * colWidth;
        if (isHeader) pdf.rect(x, y, colWidth, height).fill('#f0f0f0');
        else pdf.rect(x, y, colWidth, height).stroke('#ddd');
        pdf.fillColor('#000').text(text, x + CELL.x, y + CELL.y, {
          width,
          // A height keeps long text inside its cell; without one it runs onto new pages.
          height: height - CELL.y,
          ellipsis: true,
        });
      });
      y += height;
    };

    let count = 0;
    let truncated = false;
    let aborted = false;
    const onClose = () => {
      aborted = true;
    };
    out.on('close', onClose);

    for await (const row of rows) {
      if (aborted) break;
      if (count >= maxRows) {
        truncated = true;
        break;
      }
      count += 1;
      if (!doc) {
        columns = Object.keys(row);
        const usable = Math.max(A4_LANDSCAPE.width - MARGIN * 2, columns.length * MIN_COLUMN_WIDTH);
        colWidth = usable / columns.length;
        doc = open(usable + MARGIN * 2);
        drawRow(doc, columns, true);
      }
      drawRow(
        doc,
        columns.map((column) => cellText(row[column])),
      );
    }

    doc ??= open(A4_LANDSCAPE.width);
    if (!count) doc.fontSize(12).text('No data.', { align: 'center' });
    if (truncated) {
      doc
        .fillColor('#b00')
        .fontSize(10)
        .text(
          `Truncated to first ${maxRows.toLocaleString()} rows — use XLSX for the full dataset.`,
          MARGIN,
          y + CELL.y,
          { align: 'center' },
        )
        .fillColor('#000');
    }

    doc.end();
    try {
      await new Promise<void>((resolve, reject) => {
        out.on('finish', resolve);
        out.on('error', reject);
        if (aborted) resolve();
      });
    } finally {
      out.off('close', onClose);
    }
  }
}
