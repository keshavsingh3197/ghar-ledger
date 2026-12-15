import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CreateHouseholdTransactionRequest, HouseholdTransactionType } from '../../core/models/household-transaction.models';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslationKey } from '../../core/i18n/translations';
import { downloadSpreadsheet, readSpreadsheet } from '../../core/spreadsheet';
import { canonicalCategory, cellValue, parseType } from '../../core/spreadsheet-columns';
import { LoadingStateComponent } from '../../shared/loading-state.component';

export interface PendingLedgerRecord extends CreateHouseholdTransactionRequest {
  selected: boolean;
  sourceFile: string;
}

const categoryKeywords: Record<string, string[]> = {
  Groceries: ['grocery', 'supermarket', 'mart', 'food'],
  Dining: ['restaurant', 'cafe', 'hotel', 'swiggy', 'zomato'],
  Transport: ['fuel', 'petrol', 'diesel', 'uber', 'ola', 'metro'],
  Utilities: ['electricity', 'water', 'gas', 'internet', 'mobile'],
  Healthcare: ['hospital', 'medical', 'pharmacy', 'clinic'],
  Shopping: ['store', 'shop', 'amazon', 'flipkart'],
  Salary: ['salary', 'payroll', 'income'],
};

@Component({
  selector: 'app-record-import',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, LoadingStateComponent],
  template: `
    <section class="importer">
      @if (!loading && !hasRecords) {
        <div class="starter">
          <strong>{{ i18n.t('import.starterTitle') }}</strong>
          <p>{{ i18n.t('import.starterHint') }}</p>
        </div>
      }
      <div class="heading">
        <div><h3>{{ i18n.t('import.title') }}</h3><p>{{ i18n.t('import.hint') }}</p></div>
        <div class="heading-actions"><button class="secondary" type="button" (click)="downloadCsvTemplate()">{{ i18n.t('import.csvFormat') }}</button><button class="secondary" type="button" (click)="downloadExcelTemplate()">{{ i18n.t('import.excelFormat') }}</button><label class="upload" role="button" tabindex="0" (keydown.enter)="fileInput.click()" (keydown.space)="$event.preventDefault(); fileInput.click()">{{ i18n.t('import.chooseFile') }}<input #fileInput type="file" accept="image/*,.csv,.xlsx,.xls" (change)="readFile($event)" /></label></div>
      </div>

      @if (reading()) {
        <app-loading-state mode="inline" [compact]="true" [title]="progress() || i18n.t('import.reading')" />
      }
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @if (previewUrl()) { <img class="preview" [src]="previewUrl()" [alt]="i18n.t('import.previewAlt')" loading="lazy" decoding="async" /> }

      @if (pending().length) {
        <div class="review" role="region" [attr.aria-label]="i18n.t('import.reviewRegion')">
          <h3>{{ i18n.t('import.confirmTitle') }}</h3>
          <p>{{ i18n.t('import.confirmHint') }}</p>
          @if (needsAttention()) { <p class="attention" role="status">{{ i18n.plural('import.attention', needsAttention()) }}</p> }
          <div class="scroll"><table><thead><tr><th scope="col"><label class="select-all"><input type="checkbox" [checked]="allSelected()" [indeterminate]="someSelected()" (change)="toggleAll($any($event.target).checked)" [attr.aria-label]="i18n.t('import.includeAll')" /> {{ i18n.t('import.use') }}</label></th><th scope="col">{{ i18n.t('col.date') }}</th><th scope="col">{{ i18n.t('col.type') }}</th><th scope="col">{{ i18n.t('col.category') }}</th><th scope="col">{{ i18n.t('col.amount') }}</th><th scope="col">{{ i18n.t('col.member') }}</th><th scope="col">{{ i18n.t('col.note') }}</th></tr></thead><tbody>
            @for (row of pending(); track $index) {
              <tr [class.invalid]="row.selected && !isValid(row)" [class.skipped]="!row.selected">
                <td><input type="checkbox" [(ngModel)]="row.selected" [attr.aria-label]="i18n.t('import.includeRecord')" /></td>
                <td><input type="datetime-local" [attr.lang]="i18n.language()" [attr.aria-label]="i18n.t('field.dateTime')" [attr.aria-invalid]="row.selected && !validDate(row)" [(ngModel)]="row.date" /></td>
                <td><select [attr.aria-label]="i18n.t('field.type')" [(ngModel)]="row.type"><option value="Expense">{{ i18n.t('type.Expense') }}</option><option value="Income">{{ i18n.t('type.Income') }}</option></select></td>
                <td><input [attr.aria-label]="i18n.t('field.category')" [attr.aria-invalid]="row.selected && !row.category.trim()" [(ngModel)]="row.category" list="import-categories" /></td>
                <td><input class="amount" [attr.aria-label]="i18n.t('field.amount')" type="number" inputmode="decimal" min="0.01" step="0.01" [attr.aria-invalid]="row.selected && !(row.amount > 0)" [(ngModel)]="row.amount" /></td>
                <td><input [attr.aria-label]="i18n.t('field.member')" [(ngModel)]="row.memberName" /></td>
                <td><input [attr.aria-label]="i18n.t('field.note')" [(ngModel)]="row.note" /></td>
              </tr>
            }
          </tbody></table></div>
          <datalist id="import-categories">@for (category of categories; track category) { <option [value]="i18n.label('category', category)"></option> }</datalist>
          <div class="actions"><button class="secondary" type="button" (click)="clear()">{{ i18n.t('common.cancel') }}</button><button class="primary" type="button" [disabled]="!validCount()" (click)="confirm()">{{ i18n.plural('import.confirm', validCount()) }}</button></div>
        </div>
      }
    </section>
  `,
  styles: [`
    .importer{border-top:1px solid var(--border);margin-top:1.2rem;padding-top:1.2rem}.starter{margin-bottom:1rem;padding:.8rem 1rem;border:1px solid var(--border);border-left:3px solid var(--brand);border-radius:5px;background:var(--bg)}.starter strong{font-size:.9rem}.starter p{margin:.3rem 0 0;color:var(--muted);font-size:.8rem}.heading,.heading-actions,.actions,.loading{display:flex;align-items:center;justify-content:space-between;gap:.6rem}.heading-actions{flex-wrap:wrap;justify-content:flex-end}.heading h3,.review h3{font-size:.95rem;margin:0}.heading p,.review p{color:var(--muted);font-size:.8rem;margin:.25rem 0}.upload,.primary,.secondary{border-radius:5px;padding:.55rem .8rem;cursor:pointer;font:inherit;white-space:nowrap}.upload{background:var(--brand);color:var(--brand-text);font-size:.82rem;font-weight:600}.upload input{display:none}.upload:focus-visible{outline:2px solid var(--brand);outline-offset:2px}.loading{justify-content:flex-start;color:var(--muted);font-size:.85rem;padding:1rem 0}.spinner{width:18px;height:18px;border:2px solid var(--border);border-top-color:var(--brand);border-radius:50%;animation:spin .8s linear infinite}.error{color:var(--danger)}.preview{display:block;max-width:260px;max-height:180px;object-fit:contain;margin:1rem 0;border:1px solid var(--border);border-radius:5px}.review{margin-top:1rem;padding:1rem;background:var(--bg);border:1px solid var(--border);border-radius:6px}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:.8rem}th,td{text-align:left;padding:.5rem;border-bottom:1px solid var(--border);white-space:nowrap}input,select{min-width:120px;padding:.4rem;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text)}input.amount{min-width:90px;width:100px}.actions{justify-content:flex-end;margin-top:1rem}.primary{border:0;background:var(--brand);color:var(--brand-text)}.secondary{border:1px solid var(--border);background:var(--surface);color:var(--text)}button:disabled{opacity:.55;cursor:default}@media(max-width:760px){.heading{align-items:flex-start;flex-direction:column}.heading-actions{justify-content:flex-start}.actions{flex-direction:column-reverse;align-items:stretch}}
    .upload,.primary,.secondary{min-height:2.4rem;display:inline-flex;align-items:center;justify-content:center;font-weight:600;transition:filter .15s,background .15s}.upload:hover,.primary:hover:not(:disabled){filter:brightness(1.08)}.secondary:hover:not(:disabled){background:color-mix(in srgb,var(--brand) 8%,var(--surface))}
    .starter,.review,.preview{border-radius:var(--radius-md)}.error{margin:.75rem 0 0;font-size:.85rem;font-weight:600}
    .attention{margin:.5rem 0 0;padding:.5rem .7rem;border-left:3px solid var(--danger);background:color-mix(in srgb,var(--danger) 8%,var(--surface));color:var(--text)!important;font-size:.8rem}
    tr.invalid td:first-child{box-shadow:inset 3px 0 0 var(--danger)}tr.skipped td:not(:first-child){opacity:.5}
    .select-all{display:inline-flex;align-items:center;gap:.35rem;font-weight:600}input[type=checkbox]{min-width:0;width:1rem;height:1rem;accent-color:var(--brand)}@keyframes spin{to{transform:rotate(360deg)}}
  `],
})
export class RecordImportComponent {
  @Input() hasRecords = false;
  @Input() loading = false;
  @Output() recordsConfirmed = new EventEmitter<CreateHouseholdTransactionRequest[]>();
  @Output() feedback = new EventEmitter<{ message: string; kind: 'success' | 'error' | 'info' }>();

  protected readonly i18n = inject(I18nService);
  readonly pending = signal<PendingLedgerRecord[]>([]);
  readonly reading = signal(false);
  /** Already-translated progress text; empty shows the generic "reading" message. */
  readonly progress = signal('');
  readonly error = signal('');
  readonly previewUrl = signal('');
  readonly categories = Object.keys(categoryKeywords).concat(['Housing', 'Education', 'Entertainment', 'Personal care', 'Gifts', 'Other income', 'Other expense']);

  validCount(): number {
    return this.pending().filter((row) => row.selected && this.isValid(row)).length;
  }

  needsAttention(): number {
    return this.pending().filter((row) => row.selected && !this.isValid(row)).length;
  }

  validDate(row: PendingLedgerRecord): boolean {
    return !!row.date && !Number.isNaN(new Date(row.date).getTime());
  }

  isValid(row: PendingLedgerRecord): boolean {
    return row.amount > 0 && !!row.category.trim() && this.validDate(row);
  }

  allSelected(): boolean {
    return this.pending().length > 0 && this.pending().every((row) => row.selected);
  }

  someSelected(): boolean {
    return this.pending().some((row) => row.selected) && !this.allSelected();
  }

  toggleAll(selected: boolean): void {
    this.pending.update((rows) => rows.map((row) => ({ ...row, selected })));
  }

  downloadCsvTemplate(): void {
    const rows = this.templateRows();
    const headers = Object.keys(rows[0]);
    const csv = [headers, ...rows.map((row) => headers.map((header) => String(row[header as keyof typeof row]))) ]
      .map((row) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    this.downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'ghar-ledger-import-template.csv');
    this.feedback.emit({ message: this.i18n.t('toast.csvDownloaded'), kind: 'success' });
  }

  async downloadExcelTemplate(): Promise<void> {
    this.feedback.emit({ message: this.i18n.t('toast.preparingExcel'), kind: 'info' });
    try {
      await downloadSpreadsheet([{
        name: this.i18n.t('sheet.records'),
        rows: this.templateRows(),
        columnWidths: [20, 12, 20, 12, 18, 36],
      }], 'ghar-ledger-import-template.xlsx');
      this.feedback.emit({ message: this.i18n.t('toast.excelDownloaded'), kind: 'success' });
    } catch {
      this.feedback.emit({ message: this.i18n.t('toast.excelFailed'), kind: 'error' });
    }
  }

  async readFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.feedback.emit({ message: this.i18n.t('toast.reading', { file: file.name }), kind: 'info' });
    this.clear();
    this.progress.set('');
    this.reading.set(true);
    try {
      if (file.type.startsWith('image/')) await this.readImage(file);
      else await this.readWorkbook(file);
    } catch {
      this.error.set(this.i18n.t('import.unreadable', { columns: this.columnList() }));
      this.feedback.emit({ message: this.i18n.t('toast.selectedUnreadable'), kind: 'error' });
    } finally {
      this.reading.set(false);
    }
  }

  confirm(): void {
    const records = this.pending()
      .filter((row) => row.selected && this.isValid(row))
      // Categories are shown/edited as labels in the active language but stored as the English value.
      .map(({ selected: _selected, sourceFile: _sourceFile, ...row }) => ({ ...row, category: canonicalCategory(row.category), date: new Date(row.date).toISOString() }));
    if (!records.length) return;
    this.recordsConfirmed.emit(records);
    this.feedback.emit({ message: this.i18n.plural('toast.confirmed', records.length), kind: 'info' });
    this.clear();
  }

  clear(): void {
    const url = this.previewUrl();
    if (url) URL.revokeObjectURL(url);
    this.previewUrl.set('');
    this.pending.set([]);
    this.error.set('');
  }

  private async readImage(file: File): Promise<void> {
    this.previewUrl.set(URL.createObjectURL(file));
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng', undefined, {
      logger: (status) => {
        // Tesseract's own status strings are English-only, so show a translated generic message instead.
        this.progress.set(this.i18n.t('import.readingImage', { percent: this.i18n.number(Math.round((status.progress ?? 0) * 100)) }));
      },
    });
    try {
      const result = await worker.recognize(file);
      const text = result.data.text.trim();
      if (!text) throw new Error('No text found');
      this.pending.set([this.recordFromText(text, file.name)]);
    } finally {
      await worker.terminate();
    }
  }

  private async readWorkbook(file: File): Promise<void> {
    this.progress.set(this.i18n.t('import.readingSheet'));
    const rows = await readSpreadsheet(file);
    const pending = rows.map((row) => {
      // Headers and the type value may be English or Hindi (the template follows the visitor's language).
      const date = new Date(cellValue(row, 'col.date') as string | number | Date);
      const amount = Number(cellValue(row, 'col.amount'));
      const type: HouseholdTransactionType = parseType(cellValue(row, 'col.type'));
      const category = canonicalCategory(String(cellValue(row, 'col.category') ?? '') || (type === 'Income' ? 'Other income' : 'Other expense'));
      return {
        selected: !Number.isNaN(date.getTime()) && amount > 0,
        sourceFile: file.name,
        date: this.localDateTime(Number.isNaN(date.getTime()) ? new Date() : date),
        type,
        category: this.i18n.label('category', category),
        amount: Number.isFinite(amount) ? amount : 0,
        memberName: String(cellValue(row, 'col.member') ?? '') || null,
        note: String(cellValue(row, 'col.note') ?? '') || this.i18n.t('import.noteImported', { file: file.name }),
      } satisfies PendingLedgerRecord;
    });
    if (!pending.length) throw new Error('No rows');
    this.pending.set(pending);
  }

  private recordFromText(text: string, fileName: string): PendingLedgerRecord {
    const normalized = text.toLowerCase();
    const category = Object.entries(categoryKeywords).find(([, words]) => words.some((word) => normalized.includes(word)))?.[0] ?? 'Other expense';
    const labeledAmount = text.match(/(?:grand\s*total|total|amount|payable|paid)\D{0,12}(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1];
    const numbers = [...text.matchAll(/(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{2}))/gi)].map((match) => Number(match[1].replace(/,/g, ''))).filter(Number.isFinite);
    const amount = labeledAmount ? Number(labeledAmount.replace(/,/g, '')) : Math.max(0, ...numbers);
    const dateMatch = text.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})\b/);
    let date = new Date();
    if (dateMatch) {
      const year = Number(dateMatch[3]) < 100 ? 2000 + Number(dateMatch[3]) : Number(dateMatch[3]);
      const parsed = new Date(year, Number(dateMatch[2]) - 1, Number(dateMatch[1]), date.getHours(), date.getMinutes());
      if (!Number.isNaN(parsed.getTime())) date = parsed;
    }
    return {
      selected: amount > 0,
      sourceFile: fileName,
      date: this.localDateTime(date),
      type: 'Expense',
      category: this.i18n.label('category', category),
      amount,
      memberName: null,
      note: this.i18n.t('import.noteOcr', { file: fileName }),
    };
  }

  private localDateTime(date: Date): string {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }

  private columnList(): string {
    return (['col.date', 'col.type', 'col.category', 'col.amount', 'col.member', 'col.note'] as const).map((key) => this.i18n.t(key)).join(this.i18n.t('common.listSeparator'));
  }

  /** Sample rows with headers and values in the active language; imports accept either language. */
  private templateRows(): Record<string, string | number>[] {
    const t = (key: TranslationKey) => this.i18n.t(key);
    return [
      { [t('col.date')]: '2026-08-09 09:30', [t('col.type')]: t('type.Expense'), [t('col.category')]: t('category.Groceries'), [t('col.amount')]: 1250, [t('col.member')]: t('cash.householdMember'), [t('col.note')]: t('sample.groceriesNote') },
      { [t('col.date')]: '2026-08-09 10:00', [t('col.type')]: t('type.Income'), [t('col.category')]: t('category.Salary'), [t('col.amount')]: 50000, [t('col.member')]: t('sample.memberName'), [t('col.note')]: t('sample.salaryNote') },
    ];
  }

  private downloadBlob(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}
