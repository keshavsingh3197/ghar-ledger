import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BrandBarChartComponent, BrandBarChartPoint } from '@keshavsingh3197/web-ui';
import { finalize, forkJoin } from 'rxjs';
import { I18nService } from '../../core/i18n/i18n.service';
import { TranslationKey } from '../../core/i18n/translations';
import { downloadSpreadsheet, readSpreadsheet } from '../../core/spreadsheet';
import { cellValue, parsePeriod } from '../../core/spreadsheet-columns';
import { DailyEntry, DeliveryPeriod, MonthlyVendorTotal } from '../../core/models/daily-entry.models';
import { Household } from '../../core/models/household.models';
import { CreateHouseholdTransactionRequest, HouseholdCashflowSummary, HouseholdTransaction, HouseholdTransactionType } from '../../core/models/household-transaction.models';
import { VendorPayment } from '../../core/models/vendor-payment.models';
import { Vendor } from '../../core/models/vendor.models';
import { DailyEntriesService } from '../../core/services/daily-entries.service';
import { HouseholdsService } from '../../core/services/households.service';
import { HouseholdTransactionsService } from '../../core/services/household-transactions.service';
import { PreferencesService } from '../../core/services/preferences.service';
import { VendorPaymentsService } from '../../core/services/vendor-payments.service';
import { VendorsService } from '../../core/services/vendors.service';
import { LoadingStateComponent } from '../../shared/loading-state.component';
import { RecordImportComponent } from './record-import.component';

function localDateTime(date = new Date()): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

interface CashflowActivity {
  id: string;
  date: string;
  type: 'Income' | 'Expense' | 'Vendor payment';
  /** Stored category for transactions; the vendor id for vendor payments (labelled at render time). */
  category: string;
  amount: number;
  memberName?: string | null;
  note?: string | null;
  source: 'transaction' | 'vendorPayment';
}

@Component({
  selector: 'app-household',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BrandBarChartComponent, FormsModule, LoadingStateComponent, NgTemplateOutlet, RecordImportComponent, RouterLink],
  template: `
    <div class="household">
      <header>
        <div><a class="back" routerLink="/" [state]="{ stay: true }">← {{ i18n.t('hh.back') }}</a><h1>{{ household()?.name ?? i18n.t('hh.fallbackTitle') }}</h1></div>
        <div class="month" role="group" [attr.aria-label]="i18n.t('hh.month')"><button class="icon" type="button" [title]="i18n.t('hh.prevMonth')" [attr.aria-label]="i18n.t('hh.prevMonth')" (click)="changeMonth(-1)">‹</button><input class="input" type="month" [attr.aria-label]="i18n.t('hh.selectedMonth')" [attr.lang]="i18n.language()" [(ngModel)]="selectedMonth" (change)="loadMonth()" /><button class="icon" type="button" [title]="i18n.t('hh.nextMonth')" [attr.aria-label]="i18n.t('hh.nextMonth')" (click)="changeMonth(1)">›</button></div>
      </header>
      @if (message()) { <div [class]="'toast ' + messageKind()" [attr.role]="messageKind() === 'error' ? 'alert' : 'status'" [attr.aria-live]="messageKind() === 'error' ? 'assertive' : 'polite'"><span>{{ message() }}</span><button type="button" [title]="i18n.t('common.dismiss')" [attr.aria-label]="i18n.t('common.dismiss')" (click)="message.set('')">×</button></div> }

      @if (householdError()) {
        <div class="load-error" role="alert"><div><strong>{{ i18n.t('hh.loadError') }}</strong><p>{{ i18n.t('hh.loadErrorHint') }}</p></div><button type="button" class="secondary" (click)="loadHousehold()">{{ i18n.t('common.tryAgain') }}</button></div>
      }

      <div class="tabs" role="tablist" [attr.aria-label]="i18n.t('hh.sections')" (keydown)="onTabKeydown($event)">
        @for (tab of tabs; track tab.id) { <button type="button" role="tab" [id]="'tab-' + tab.id" [attr.aria-controls]="activeTab() === tab.id ? 'panel-' + tab.id : null" [attr.aria-selected]="activeTab() === tab.id" [attr.tabindex]="activeTab() === tab.id ? 0 : -1" [class.active]="activeTab() === tab.id" (click)="activeTab.set(tab.id)">{{ i18n.t(tab.label) }}</button> }
      </div>

      <div class="tab-panel" role="tabpanel" [id]="'panel-' + activeTab()" [attr.aria-labelledby]="'tab-' + activeTab()">
      @if (activeTab() === 'overview') {
        <section class="panel report-controls">
          <div class="heading"><div><h2>{{ i18n.t('report.period') }}</h2><p>{{ i18n.t('report.periodHint') }}</p></div></div>
          <div class="form-grid">
            <label>{{ i18n.t('report.periodLabel') }}<select class="input" [(ngModel)]="reportPreset" (change)="applyReportPreset()"><option value="month">{{ i18n.t('report.monthly') }}</option><option value="quarter">{{ i18n.t('report.quarterly') }}</option><option value="year">{{ i18n.t('report.yearly') }}</option><option value="custom">{{ i18n.t('report.custom') }}</option></select></label>
            <label>{{ i18n.t('field.from') }}<input class="input" type="date" [attr.lang]="i18n.language()" [max]="reportTo" [attr.aria-invalid]="rangeInvalid()" aria-describedby="report-range-error" [(ngModel)]="reportFrom" (change)="reportPreset = 'custom'; loadReport()" /></label>
            <label>{{ i18n.t('field.toIncluded') }}<input class="input" type="date" [attr.lang]="i18n.language()" [min]="reportFrom" [attr.aria-invalid]="rangeInvalid()" aria-describedby="report-range-error" [(ngModel)]="reportTo" (change)="reportPreset = 'custom'; loadReport()" /></label>
          </div>
          <p id="report-range-error" class="field-error" aria-live="polite">@if (rangeInvalid()) { {{ i18n.t('common.rangeInvalid') }} }</p>
        </section>
        @if (reportError()) { <div class="load-error" role="alert"><div><strong>{{ i18n.t('report.loadError') }}</strong><p>{{ i18n.t('report.staleHint') }}</p></div><button type="button" class="secondary" [disabled]="reportLoading()" (click)="loadReport()">{{ i18n.t('common.tryAgain') }}</button></div> }
        @if (reportLoading() && !monthlyTotals().length) { <app-loading-state mode="cards" [count]="4" [title]="i18n.t('report.loading')" [subtitle]="i18n.t('report.loadingSub')" /> }
        <section class="metrics" [attr.aria-label]="i18n.t('report.summary')" [class.stale]="reportLoading()" [attr.aria-busy]="reportLoading()">
          <article><span>{{ i18n.t('metric.vendorCharges') }}</span><strong>{{ money(grandTotal()) }}</strong></article>
          <article><span>{{ i18n.t('metric.familyIncome') }}</span><strong>{{ money(cashflowSummary().income) }}</strong></article>
          <article><span>{{ i18n.t('metric.otherExpenses') }}</span><strong>{{ money(cashflowSummary().expenses) }}</strong></article>
          <article class="metric-net" [class.negative]="netCashLeft() < 0" [class.positive]="netCashLeft() > 0"><span>{{ i18n.t('metric.netCash') }}</span><strong>{{ money(netCashLeft()) }}</strong></article>
        </section>
        <section class="panel">
          <div class="heading"><div><h2>{{ i18n.t('report.spendByVendor') }}</h2><p>{{ i18n.t('report.rangeInclusive', { from: i18n.date(reportFrom), to: i18n.date(reportTo) }) }}</p></div></div>
          @if (!reportLoading() && !reportError() && !monthlyTotals().length) { <p class="empty">{{ i18n.t('report.noVendorActivity') }}</p> }
          @if (monthlyTotals().length) { <brand-bar-chart [points]="vendorChartPoints()" /> }
          @if (monthlyTotals().length) {
            <div class="scroll"><table><thead><tr><th scope="col">{{ i18n.t('col.vendor') }}</th><th scope="col" class="num">{{ i18n.t('col.deliveries') }}</th><th scope="col" class="num">{{ i18n.t('col.quantity') }}</th><th scope="col" class="num">{{ i18n.t('col.charged') }}</th><th scope="col" class="num">{{ i18n.t('col.paid') }}</th><th scope="col" class="num">{{ i18n.t('col.balance') }}</th></tr></thead><tbody>
              @for (total of monthlyTotals(); track total.vendorId) { <tr><td>{{ total.vendorName }}</td><td class="num">{{ i18n.number(total.entryCount) }}</td><td class="num">{{ i18n.number(total.totalQuantity) }}</td><td class="num">{{ money(total.totalAmount) }}</td><td class="num">{{ money(total.totalPaid) }}</td><td class="num" [class.due]="total.balance > 0">{{ money(total.balance) }}</td></tr> }
            </tbody></table></div>
          }
        </section>
      }

      @if (activeTab() === 'cashflow') {
        <section class="panel">
          <div class="heading"><div><h2>{{ i18n.t('cash.title') }}</h2><p>{{ i18n.t('cash.hint', { from: i18n.date(reportFrom), to: i18n.date(reportTo) }) }}</p></div><button type="button" class="secondary" [class.btn-spin]="actionBusy() === 'export-all'" [disabled]="!cashflowActivity().length || actionBusy() === 'export-all'" (click)="exportAllRecords()">{{ actionBusy() === 'export-all' ? i18n.t('common.exporting') : i18n.t('cash.exportAll') }}</button></div>
          @if (reportError()) { <div class="load-error" role="alert"><div><strong>{{ i18n.t('cash.loadError') }}</strong><p>{{ i18n.t('cash.staleHint') }}</p></div><button type="button" class="secondary" [disabled]="reportLoading()" (click)="loadReport()">{{ i18n.t('common.tryAgain') }}</button></div> }
          @if (reportLoading() && !cashflowActivity().length) { <app-loading-state mode="table" [count]="4" [title]="i18n.t('cash.loadingDiary')" /> }
          <section class="metrics cashflow-metrics" [attr.aria-label]="i18n.t('cash.summary')" [class.stale]="reportLoading()" [attr.aria-busy]="reportLoading()"><article><span>{{ i18n.t('metric.income') }}</span><strong>{{ money(cashflowSummary().income) }}</strong></article><article><span>{{ i18n.t('metric.dailyExpenses') }}</span><strong>{{ money(cashflowSummary().expenses) }}</strong></article><article><span>{{ i18n.t('metric.paidToVendors') }}</span><strong>{{ money(vendorPaymentsTotal()) }}</strong></article><article class="metric-net" [class.negative]="netCashLeft() < 0" [class.positive]="netCashLeft() > 0"><span>{{ i18n.t('metric.netCash') }}</span><strong>{{ money(netCashLeft()) }}</strong></article></section>
          <section class="chart-panel"><h3>{{ i18n.t('cash.movement') }}</h3><brand-bar-chart [points]="cashflowChartPoints()" /></section>
          <p class="accrual">{{ i18n.t('cash.accrued') }} <strong>{{ money(accruedLeft()) }}</strong>. {{ i18n.t('cash.outstanding') }} <strong>{{ money(outstandingTotal()) }}</strong>.</p>
          @if (spendByCategory().length) { <section class="categories"><h3>{{ i18n.t('cash.byCategory') }}</h3><brand-bar-chart [points]="categoryChartPoints()" /><div class="category-grid">@for (category of spendByCategory(); track category.name) { <div><span>{{ i18n.label('category', category.name) }}</span><strong>{{ money(category.amount) }}</strong></div> }</div></section> }
          <form class="entry-form" aria-labelledby="add-record-title" (ngSubmit)="addTransaction()">
          <h3 id="add-record-title">{{ i18n.t('cash.addRecord') }}</h3>
          <div class="form-grid">
            <label>{{ i18n.t('field.type') }}<select class="input" name="transactionType" [(ngModel)]="transactionType"><option value="Expense">{{ i18n.t('type.Expense') }}</option><option value="Income">{{ i18n.t('type.Income') }}</option></select></label>
            <label>{{ i18n.t('field.dateTime') }} <span class="req" aria-hidden="true">*</span><input class="input" type="datetime-local" [attr.lang]="i18n.language()" name="transactionDate" required [(ngModel)]="transactionDate" /></label>
            <label>{{ i18n.t('field.category') }} <span class="req" aria-hidden="true">*</span><select class="input" name="transactionCategory" required [(ngModel)]="transactionCategory"><option value="">{{ i18n.t('field.selectCategory') }}</option>@for (group of categoryGroups; track group.label) { <optgroup [label]="i18n.t(group.label)">@for (category of group.values; track category) { <option [value]="category">{{ i18n.label('category', category) }}</option> }</optgroup> }</select></label>
            <label>{{ i18n.t('field.amount') }} <span class="req" aria-hidden="true">*</span><input class="input" type="number" inputmode="decimal" min="0.01" step="0.01" name="transactionAmount" required [attr.aria-invalid]="invalidAmount(transactionAmount)" aria-describedby="transaction-hint" [(ngModel)]="transactionAmount" /></label>
            <label>{{ i18n.t('field.member') }}<input class="input" name="transactionMember" autocomplete="off" [(ngModel)]="transactionMember" [placeholder]="i18n.t('common.optional')" /></label>
            <label>{{ i18n.t('field.note') }}<input class="input" name="transactionNote" autocomplete="off" maxlength="200" [(ngModel)]="transactionNote" [placeholder]="i18n.t('common.optional')" /></label>
          </div>
          <div class="form-actions"><button type="submit" class="primary" [class.btn-spin]="actionBusy() === 'transaction'" [disabled]="!transactionCategory.trim() || !(transactionAmount! > 0) || actionBusy() === 'transaction'">{{ actionBusy() === 'transaction' ? i18n.t('cash.adding') : i18n.t('cash.add') }}</button><p id="transaction-hint" class="form-hint" [class.field-error]="invalidAmount(transactionAmount)">{{ invalidAmount(transactionAmount) ? i18n.t('common.amountPositive') : i18n.t('common.requiredHint') }}</p></div>
          </form>
          <app-record-import [hasRecords]="cashflowActivity().length > 0" [loading]="reportLoading()" (recordsConfirmed)="importCashflowRecords($event)" (feedback)="notify($event.message, $event.kind)" />
          @if (savingImport()) { <app-loading-state mode="inline" [compact]="true" [title]="i18n.t('cash.savingImport')" /> }
        </section>
        <section class="panel">
          <div class="heading"><div><h2>{{ i18n.t('cash.diary') }}</h2><p>{{ i18n.plural('cash.diaryCount', cashflowActivity().length) }}</p></div></div>
          @if (!reportLoading() && !reportError() && !cashflowActivity().length) { <p class="empty">{{ i18n.t('cash.empty') }}</p> }
          @if (cashflowActivity().length) { <div class="scroll"><table><thead><tr><th scope="col">{{ i18n.t('col.date') }}</th><th scope="col">{{ i18n.t('col.type') }}</th><th scope="col">{{ i18n.t('col.category') }}</th><th scope="col">{{ i18n.t('col.member') }}</th><th scope="col" class="num">{{ i18n.t('col.amount') }}</th><th scope="col">{{ i18n.t('col.note') }}</th><th scope="col"><span class="visually-hidden">{{ i18n.t('common.actions') }}</span></th></tr></thead><tbody>@for (activity of pagedCashflowActivity(); track activity.source + activity.id) { <tr><td>{{ i18n.dateTime(activity.date) }}</td><td><span class="pill" [class.income]="activity.type === 'Income'" [class.expense]="activity.type !== 'Income'">{{ activityType(activity) }}</span></td><td>{{ activityCategory(activity) }}</td><td>{{ activity.memberName || i18n.t('cash.householdMember') }}</td><td class="num">{{ money(activity.amount) }}</td><td>{{ activity.note || '—' }}</td><td><button class="icon danger" type="button" [title]="i18n.t('cash.deleteRecord')" [attr.aria-label]="i18n.t('cash.deleteAria', { type: activityType(activity), category: activityCategory(activity), date: i18n.dateTime(activity.date) })" [disabled]="actionBusy() === 'row-' + activity.id" (click)="deleteCashflowActivity(activity)">×</button></td></tr> }</tbody></table></div> }
          @if (cashflowPageCount() > 1) { <ng-container *ngTemplateOutlet="pager; context: { page: cashflowPage(), count: cashflowPageCount(), busy: reportLoading(), target: 'cashflow' }" /> }
        </section>
      }

      @if (activeTab() === 'entries') {
        <section class="panel">
          <div class="heading"><div><h2>{{ i18n.t('delivery.addTitle') }}</h2><p>{{ i18n.t('delivery.addHint') }}</p></div></div>
          @if (vendorsLoading() && !vendors().length) { <app-loading-state mode="inline" [compact]="true" [title]="i18n.t('vendors.loading')" /> }
          @else if (vendorsError()) { <div class="load-error" role="alert"><div><strong>{{ i18n.t('vendors.loadError') }}</strong><p>{{ i18n.t('delivery.needVendorRetry') }}</p></div><button type="button" class="secondary" [disabled]="vendorsLoading()" (click)="loadVendors()">{{ i18n.t('common.tryAgain') }}</button></div> }
          @else if (!activeVendors().length) { <div class="empty empty-cta"><p>{{ i18n.t('delivery.needActiveVendor') }}</p><button type="button" class="secondary" (click)="activeTab.set('vendors')">{{ i18n.t('delivery.goToVendors') }}</button></div> } @else {
            <form (ngSubmit)="logEntry()" [attr.aria-label]="i18n.t('delivery.addTitle')">
            <div class="form-grid">
              <label>{{ i18n.t('field.vendor') }} <span class="req" aria-hidden="true">*</span><select class="input" name="logVendorId" required [(ngModel)]="logVendorId" (change)="useVendorRate()">@for (vendor of activeVendors(); track vendor.id) { <option [value]="vendor.id">{{ vendor.name }}</option> }</select></label>
              <label>{{ i18n.t('field.dateTime') }} <span class="req" aria-hidden="true">*</span><input class="input" type="datetime-local" [attr.lang]="i18n.language()" name="logDate" required [(ngModel)]="logDate" /></label>
              <label>{{ i18n.t('field.deliveryTime') }}<select class="input" name="logPeriod" [(ngModel)]="logPeriod">@for (period of periods; track period) { <option [value]="period">{{ i18n.label('period', period) }}</option> }</select></label>
              <label>{{ i18n.t('field.quantity') }} <span class="req" aria-hidden="true">*</span><input class="input" type="number" inputmode="decimal" min="0.01" step="0.01" name="logQuantity" required [attr.aria-invalid]="invalidAmount(logQuantity)" aria-describedby="delivery-hint" [(ngModel)]="logQuantity" /></label>
              <label>{{ i18n.t('field.note') }}<input class="input" name="logNote" autocomplete="off" maxlength="200" [(ngModel)]="logNote" [placeholder]="i18n.t('common.optional')" /></label>
            </div>
            <div class="form-actions"><button type="submit" class="primary" [class.btn-spin]="actionBusy() === 'delivery'" [disabled]="!canLog() || actionBusy() === 'delivery'">{{ actionBusy() === 'delivery' ? i18n.t('delivery.adding') : i18n.t('delivery.add') }}</button><p id="delivery-hint" class="form-hint" [class.field-error]="invalidAmount(logQuantity)">@if (invalidAmount(logQuantity)) { {{ i18n.t('delivery.qtyPositive') }} } @else if (logRate !== null) { {{ i18n.t('delivery.chargedAt', { rate: money(logRate) }) }} } @else { {{ i18n.t('common.requiredHint') }} }</p></div>
            </form>
          }
        </section>
        <section class="panel">
          <div class="heading"><div><h2>{{ i18n.t('delivery.monthEntries', { month: monthLabel() }) }}</h2><p>{{ i18n.plural('delivery.count', monthEntries().length) }}</p></div><div class="actions"><input #fileInput hidden type="file" [attr.aria-label]="i18n.t('delivery.importFile')" accept=".xlsx,.xls,.csv" (change)="importWorkbook($event)" /><button type="button" class="secondary" [class.btn-spin]="actionBusy() === 'delivery-template'" [disabled]="actionBusy() === 'delivery-template'" (click)="downloadDeliveryTemplate()">{{ actionBusy() === 'delivery-template' ? i18n.t('common.preparing') : i18n.t('delivery.downloadFormat') }}</button><button type="button" class="secondary" [class.btn-spin]="actionBusy() === 'delivery-import'" [disabled]="actionBusy() === 'delivery-import'" (click)="fileInput.click()">{{ actionBusy() === 'delivery-import' ? i18n.t('common.importing') : i18n.t('delivery.importExcel') }}</button><button type="button" class="secondary" [class.btn-spin]="actionBusy() === 'delivery-export'" [disabled]="!monthEntries().length || actionBusy() === 'delivery-export'" (click)="exportWorkbook()">{{ actionBusy() === 'delivery-export' ? i18n.t('common.exporting') : i18n.t('delivery.exportExcel') }}</button></div></div>
          @if (monthLoading() && !monthEntries().length) { <app-loading-state mode="table" [count]="5" [title]="i18n.t('delivery.loading')" /> }
          @if (monthError()) { <div class="load-error" role="alert"><div><strong>{{ i18n.t('delivery.monthLoadError', { month: monthLabel() }) }}</strong><p>{{ i18n.t('common.connectionRetry') }}</p></div><button type="button" class="secondary" [disabled]="monthLoading()" (click)="loadMonth()">{{ i18n.t('common.tryAgain') }}</button></div> }
          @if (!monthLoading() && !monthError() && !monthEntries().length) { <p class="empty">{{ i18n.t('delivery.empty') }}</p> }
          @if (monthEntries().length) { <div class="scroll"><table><thead><tr><th scope="col">{{ i18n.t('col.date') }}</th><th scope="col">{{ i18n.t('col.period') }}</th><th scope="col">{{ i18n.t('col.vendor') }}</th><th scope="col" class="num">{{ i18n.t('col.qty') }}</th><th scope="col" class="num">{{ i18n.t('col.capturedRate') }}</th><th scope="col" class="num">{{ i18n.t('col.charged') }}</th><th scope="col">{{ i18n.t('col.note') }}</th><th scope="col"><span class="visually-hidden">{{ i18n.t('common.actions') }}</span></th></tr></thead><tbody>
            @for (entry of pagedEntries(); track entry.id) {
              <tr [class.editing]="editingId() === entry.id" (keydown.escape)="editingId.set(null)">
                @if (editingId() === entry.id) {
                  <td><input class="cell-input" type="datetime-local" [attr.lang]="i18n.language()" [attr.aria-label]="i18n.t('field.dateTime')" [(ngModel)]="editEntry.date" /></td><td><select class="cell-input" [attr.aria-label]="i18n.t('delivery.periodAria')" [(ngModel)]="editEntry.period">@for (period of periods; track period) { <option [value]="period">{{ i18n.label('period', period) }}</option> }</select></td><td>{{ vendorName(entry.vendorId) }}</td><td class="num"><input class="cell-input number" type="number" min="0.01" step="0.01" [attr.aria-label]="i18n.t('field.quantity')" [attr.aria-invalid]="!(editEntry.quantity > 0)" [(ngModel)]="editEntry.quantity" /></td><td class="num">{{ money(entry.ratePerUnit) }}</td><td class="num">{{ money(editEntry.quantity * entry.ratePerUnit) }}</td><td><input class="cell-input" [attr.aria-label]="i18n.t('field.note')" [(ngModel)]="editEntry.note" /></td><td class="row-actions"><button class="icon" type="button" [title]="i18n.t('common.save')" [attr.aria-label]="i18n.t('delivery.save')" [class.btn-spin]="actionBusy() === 'row-' + entry.id" [disabled]="!(editEntry.quantity > 0) || actionBusy() === 'row-' + entry.id" (click)="saveEntry(entry)">@if (actionBusy() !== 'row-' + entry.id) {✓}</button><button class="icon" type="button" [title]="i18n.t('common.cancel')" [attr.aria-label]="i18n.t('common.cancelEditing')" (click)="editingId.set(null)">×</button></td>
                } @else {
                  <td>{{ i18n.dateTime(entry.date) }}</td><td>{{ i18n.label('period', entry.period) }}</td><td>{{ vendorName(entry.vendorId) }}</td><td class="num">{{ i18n.number(entry.quantity) }}</td><td class="num">{{ money(entry.ratePerUnit) }}</td><td class="num">{{ money(entry.amount) }}</td><td>{{ entry.note || '—' }}</td><td class="row-actions"><button class="icon" type="button" [title]="i18n.t('common.edit')" [attr.aria-label]="i18n.t('delivery.editAria', { date: i18n.dateTime(entry.date) })" [disabled]="!!editingId()" (click)="startEdit(entry)">✎</button><button class="icon danger" type="button" [title]="i18n.t('common.delete')" [attr.aria-label]="i18n.t('delivery.deleteAria', { date: i18n.dateTime(entry.date) })" [disabled]="actionBusy() === 'row-' + entry.id" (click)="deleteEntry(entry)">×</button></td>
                }
              </tr>
            }
          </tbody></table></div> }
          @if (pageCount() > 1) { <ng-container *ngTemplateOutlet="pager; context: { page: page(), count: pageCount(), busy: monthLoading(), target: 'entries' }" /> }
        </section>
      }

      @if (activeTab() === 'vendors') {
        <section class="panel">
          <div class="heading"><div><h2>{{ i18n.t('vendors.title') }}</h2><p>{{ i18n.t('vendors.hint') }}</p></div></div>
          @if (vendorsLoading() && !vendors().length) { <app-loading-state mode="list" [count]="3" [title]="i18n.t('vendors.loading')" /> }
          @if (vendorsError()) { <div class="load-error" role="alert"><div><strong>{{ i18n.t('vendors.loadError') }}</strong><p>{{ i18n.t('common.connectionRetry') }}</p></div><button type="button" class="secondary" [disabled]="vendorsLoading()" (click)="loadVendors()">{{ i18n.t('common.tryAgain') }}</button></div> }
          @if (!vendorsLoading() && !vendorsError() && !vendors().length) { <p class="empty">{{ i18n.t('vendors.empty') }}</p> }
          @for (vendor of vendors(); track vendor.id) {
            <div class="vendor" [class.inactive]="!vendor.isActive">
              @if (editingVendorId() === vendor.id) {
                <input class="input" [attr.aria-label]="i18n.t('field.vendorName')" [(ngModel)]="editVendor.name" /><input class="input" [attr.aria-label]="i18n.t('field.unit')" [(ngModel)]="editVendor.unit" /><input class="input" type="number" min="0" [attr.aria-label]="i18n.t('field.ratePerUnit')" [(ngModel)]="editVendor.ratePerUnit" /><label class="check"><input type="checkbox" [(ngModel)]="editVendor.isActive" /> {{ i18n.t('vendor.active') }}</label><button class="icon" type="button" [title]="i18n.t('common.save')" [attr.aria-label]="i18n.t('vendor.save')" (click)="saveVendor(vendor)">✓</button><button class="icon" type="button" [title]="i18n.t('common.cancel')" [attr.aria-label]="i18n.t('common.cancelEditing')" (click)="editingVendorId.set(null)">×</button>
              } @else {
                <strong>{{ vendor.name }}</strong><span>{{ i18n.t('vendor.perUnit', { amount: money(vendor.ratePerUnit), unit: vendor.unit }) }}</span><span class="status" [class.on]="vendor.isActive">{{ vendor.isActive ? i18n.t('vendor.active') : i18n.t('vendor.inactive') }}</span><button class="icon" type="button" [title]="i18n.t('common.edit')" [attr.aria-label]="i18n.t('vendor.editAria', { name: vendor.name })" (click)="startVendorEdit(vendor)">✎</button><button class="icon danger" type="button" [title]="i18n.t('common.delete')" [attr.aria-label]="i18n.t('vendor.deleteAria', { name: vendor.name })" (click)="deleteVendor(vendor)">×</button>
              }
            </div>
            @if (vendor.rates.length) { <div class="rate-list">@for (rate of vendor.rates; track rate.id) { <span>{{ i18n.t('vendor.rateRange', { amount: money(rate.amount), from: i18n.date(rate.effectiveFrom), to: rate.effectiveTo ? i18n.date(rate.effectiveTo) : i18n.t('vendor.ongoing') }) }}</span> }</div> }
          }
          <form class="add-vendor" aria-labelledby="add-vendor-title" (ngSubmit)="addVendor()">
          <h3 id="add-vendor-title">{{ i18n.t('vendor.addTitle') }}</h3>
          <div class="form-grid"><label>{{ i18n.t('field.name') }} <span class="req" aria-hidden="true">*</span><input class="input" name="newVendorName" required autocomplete="off" maxlength="80" [(ngModel)]="newVendor.name" [placeholder]="i18n.t('vendor.namePlaceholder')" /></label><label>{{ i18n.t('field.unit') }}<input class="input" name="newVendorUnit" autocomplete="off" [(ngModel)]="newVendor.unit" [placeholder]="i18n.t('vendor.defaultUnit')" /></label><label>{{ i18n.t('field.ratePerUnit') }}<input class="input" type="number" inputmode="decimal" min="0" step="0.01" name="newVendorRate" [attr.aria-invalid]="newVendor.ratePerUnit < 0" [(ngModel)]="newVendor.ratePerUnit" /></label></div>
          <button type="submit" class="primary" [class.btn-spin]="actionBusy() === 'vendor'" [disabled]="!newVendor.name.trim() || newVendor.ratePerUnit < 0 || actionBusy() === 'vendor'">{{ actionBusy() === 'vendor' ? i18n.t('vendor.adding') : i18n.t('vendor.add') }}</button>
          </form>
        </section>
        <section class="panel">
          <div class="heading"><div><h2>{{ i18n.t('price.title') }}</h2><p>{{ i18n.t('price.hint') }}</p></div></div>
          @if (!vendors().length) { @if (!vendorsLoading() && !vendorsError()) { <p class="empty">{{ i18n.t('price.needVendor') }}</p> } } @else {
          <form (ngSubmit)="addRate()" [attr.aria-label]="i18n.t('price.title')">
          <div class="form-grid"><label>{{ i18n.t('field.vendor') }} <span class="req" aria-hidden="true">*</span><select class="input" name="rateVendorId" required [(ngModel)]="rateVendorId">@for (vendor of vendors(); track vendor.id) { <option [value]="vendor.id">{{ vendor.name }}</option> }</select></label><label>{{ i18n.t('field.pricePerUnit') }} <span class="req" aria-hidden="true">*</span><input class="input" type="number" inputmode="decimal" min="0" step="0.01" name="rateAmount" required [attr.aria-invalid]="newRate.amount < 0" [(ngModel)]="newRate.amount" /></label><label>{{ i18n.t('field.from') }} <span class="req" aria-hidden="true">*</span><input class="input" type="date" [attr.lang]="i18n.language()" name="rateFrom" required [max]="newRate.effectiveTo" [(ngModel)]="newRate.effectiveFrom" /></label><label>{{ i18n.t('field.toIncluded') }}<input class="input" type="date" [attr.lang]="i18n.language()" name="rateTo" [min]="newRate.effectiveFrom" [attr.aria-invalid]="rateRangeInvalid()" aria-describedby="rate-hint" [(ngModel)]="newRate.effectiveTo" /></label></div>
          <div class="form-actions"><button type="submit" class="primary" [class.btn-spin]="actionBusy() === 'rate'" [disabled]="!rateVendorId || newRate.amount < 0 || !newRate.effectiveFrom || rateRangeInvalid() || actionBusy() === 'rate'">{{ actionBusy() === 'rate' ? i18n.t('price.adding') : i18n.t('price.add') }}</button><p id="rate-hint" class="form-hint" [class.field-error]="rateRangeInvalid()">{{ rateRangeInvalid() ? i18n.t('common.rangeInvalid') : i18n.t('price.toHint') }}</p></div>
          </form>
          }
        </section>
        <section class="panel">
          <div class="heading"><div><h2>{{ i18n.t('payment.title') }}</h2><p>{{ i18n.t('payment.hint') }}</p></div></div>
          @if (!vendors().length) { @if (!vendorsLoading() && !vendorsError()) { <p class="empty">{{ i18n.t('payment.needVendor') }}</p> } } @else {
          <form (ngSubmit)="addPayment()" [attr.aria-label]="i18n.t('payment.formLabel')">
          <div class="form-grid"><label>{{ i18n.t('field.vendor') }} <span class="req" aria-hidden="true">*</span><select class="input" name="paymentVendorId" required [(ngModel)]="paymentVendorId">@for (vendor of vendors(); track vendor.id) { <option [value]="vendor.id">{{ vendor.name }}</option> }</select></label><label>{{ i18n.t('field.dateTime') }} <span class="req" aria-hidden="true">*</span><input class="input" type="datetime-local" [attr.lang]="i18n.language()" name="paymentDate" required [(ngModel)]="paymentDate" /></label><label>{{ i18n.t('field.amount') }} <span class="req" aria-hidden="true">*</span><input class="input" type="number" inputmode="decimal" min="0.01" step="0.01" name="paymentAmount" required [attr.aria-invalid]="invalidAmount(paymentAmount)" aria-describedby="payment-hint" [(ngModel)]="paymentAmount" /></label><label>{{ i18n.t('field.note') }}<input class="input" name="paymentNote" autocomplete="off" maxlength="200" [(ngModel)]="paymentNote" [placeholder]="i18n.t('common.optional')" /></label></div>
          <div class="form-actions"><button type="submit" class="primary" [class.btn-spin]="actionBusy() === 'payment'" [disabled]="!paymentVendorId || !paymentDate || !(paymentAmount! > 0) || actionBusy() === 'payment'">{{ actionBusy() === 'payment' ? i18n.t('payment.recording') : i18n.t('payment.record') }}</button><p id="payment-hint" class="form-hint" [class.field-error]="invalidAmount(paymentAmount)">{{ invalidAmount(paymentAmount) ? i18n.t('common.amountPositive') : i18n.t('common.requiredHint') }}</p></div>
          </form>
          }
          @if (reportError()) {
            <div class="load-error" role="alert"><div><strong>{{ i18n.t('payment.loadError') }}</strong><p>{{ i18n.t('common.connectionRetry') }}</p></div><button type="button" class="secondary" [disabled]="reportLoading()" (click)="loadReport()">{{ i18n.t('common.tryAgain') }}</button></div>
          } @else if (reportLoading() && !vendorPayments().length) {
            <app-loading-state mode="table" [count]="3" [title]="i18n.t('payment.loading')" />
          } @else if (!vendorPayments().length) {
            <p class="empty">{{ i18n.t('payment.empty') }}</p>
          } @else {
            <div class="scroll payment-list"><table><thead><tr><th scope="col">{{ i18n.t('col.date') }}</th><th scope="col">{{ i18n.t('col.vendor') }}</th><th scope="col" class="num">{{ i18n.t('col.paid') }}</th><th scope="col">{{ i18n.t('col.note') }}</th><th scope="col"><span class="visually-hidden">{{ i18n.t('common.actions') }}</span></th></tr></thead><tbody>@for (payment of vendorPayments(); track payment.id) { <tr><td>{{ i18n.dateTime(payment.date) }}</td><td>{{ vendorName(payment.vendorId) }}</td><td class="num">{{ money(payment.amount) }}</td><td>{{ payment.note || '—' }}</td><td><button class="icon danger" type="button" [title]="i18n.t('payment.delete')" [attr.aria-label]="i18n.t('payment.deleteAria', { vendor: vendorName(payment.vendorId), date: i18n.dateTime(payment.date) })" [disabled]="actionBusy() === 'row-' + payment.id" (click)="deletePayment(payment)">×</button></td></tr> }</tbody></table></div>
          }
        </section>
      }
      </div>
    </div>

    <!-- Local pager: the shared brand-pagination has fixed English "Previous"/"Next" labels. -->
    <ng-template #pager let-page="page" let-count="count" let-busy="busy" let-target="target">
      <nav class="pager" [attr.aria-label]="i18n.t('common.pagination')">
        <span class="pager-status">{{ i18n.t('common.page', { page: i18n.number(page), count: i18n.number(count) }) }}</span>
        <button type="button" class="secondary" [disabled]="page <= 1 || busy" (click)="goToPage(target, page - 1)">{{ i18n.t('common.previous') }}</button>
        <button type="button" class="secondary" [disabled]="page >= count || busy" (click)="goToPage(target, page + 1)">{{ i18n.t('common.next') }}</button>
      </nav>
    </ng-template>
  `,
  styles: [`
    .household{max-width:1120px;margin:0 auto}header,.heading,.vendor,.actions,.pagination{display:flex;align-items:center;justify-content:space-between;gap:1rem}.back{color:var(--muted);text-decoration:none;font-size:.85rem}h1{margin:.35rem 0;font-size:1.65rem}h2{margin:0;font-size:1.05rem}.heading p{color:var(--muted);font-size:.84rem;margin:.25rem 0}.month{display:flex;align-items:center;gap:.4rem}.tabs{display:flex;gap:1.4rem;border-bottom:1px solid var(--border);margin:1.25rem 0 1rem}[role=tab]{border:0;border-bottom:2px solid transparent;background:transparent;color:var(--muted);padding:.7rem .1rem;cursor:pointer;font-weight:600}[role=tab].active{color:var(--text);border-color:var(--brand)}.panel,.metrics article{background:var(--surface);border:1px solid var(--border);border-radius:8px;box-shadow:var(--shadow-sm)}.panel{padding:1.25rem;margin-bottom:1rem}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:.75rem;margin-bottom:1rem}.metrics article{padding:1rem}.metrics span{display:block;color:var(--muted);font-size:.76rem;margin-bottom:.35rem}.metrics strong{font-size:1.2rem}.notice{padding:.7rem 1rem;border-left:3px solid var(--brand);background:color-mix(in srgb,var(--brand) 10%,var(--surface))}.form-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:.8rem;margin:1rem 0}label{color:var(--muted);font-size:.76rem;font-weight:600}.input,.cell-input{display:block;box-sizing:border-box;width:100%;padding:.52rem .65rem;border:1px solid var(--border);background:var(--surface);color:var(--text);border-radius:5px;margin-top:.3rem}.cell-input{min-width:120px;margin:0}.cell-input.number{min-width:72px;width:76px}.primary,.secondary,.icon{font:inherit;border-radius:5px;cursor:pointer}.primary{border:0;background:var(--brand);color:var(--brand-text);padding:.58rem 1rem;font-weight:600}.secondary{border:1px solid var(--border);background:transparent;color:var(--text);padding:.5rem .8rem}.icon{width:32px;height:32px;border:1px solid var(--border);background:var(--surface);color:var(--text)}button:disabled{opacity:.5;cursor:default}.bar-row{display:grid;grid-template-columns:minmax(100px,1fr) 4fr minmax(85px,auto);align-items:center;gap:.75rem;margin:.85rem 0;font-size:.84rem}.track{height:10px;background:var(--border);overflow:hidden}.bar{height:100%;background:var(--brand);min-width:2px}.scroll{overflow-x:auto;margin-top:1rem}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:.65rem;border-bottom:1px solid var(--border);font-size:.84rem;white-space:nowrap}th{color:var(--muted);font-size:.7rem;text-transform:uppercase}.row-actions{display:flex;gap:.25rem}.pagination{justify-content:flex-end;margin-top:1rem;color:var(--muted);font-size:.8rem}.vendor{justify-content:flex-start;padding:.65rem 0;border-bottom:1px solid var(--border)}.vendor strong{min-width:160px}.vendor .status{margin-left:auto;color:var(--muted);font-size:.76rem}.vendor.inactive{opacity:.6}.vendor>.input{margin:0}.check{display:flex;align-items:center;gap:.35rem;white-space:nowrap}.add-vendor{border-top:1px solid var(--border);padding-top:1rem}.empty{text-align:center;color:var(--muted);padding:1.5rem}.month .input{margin:0}@media(max-width:760px){header,.heading{align-items:flex-start;flex-direction:column}.metrics{grid-template-columns:repeat(2,1fr)}.form-grid{grid-template-columns:1fr}.vendor{flex-wrap:wrap}.vendor .status{margin-left:0}.bar-row{grid-template-columns:85px 1fr 75px}}
  `, `
    .toast{position:fixed;top:68px;color:var(--text);right:1rem;z-index:20;display:flex;align-items:center;gap:1rem;max-width:min(420px,calc(100vw - 2rem));padding:.75rem .85rem;border:1px solid var(--border);border-left:4px solid var(--brand);border-radius:6px;background:var(--surface);box-shadow:var(--shadow-md);font-size:.85rem}.toast.success{border-left-color:var(--success)}.toast.error{border-left-color:var(--danger)}.toast.info{border-left-color:var(--brand)}.toast button{margin-left:auto;border:0;background:transparent;color:var(--muted);font-size:1.15rem;cursor:pointer}.loading{display:flex;align-items:center;justify-content:center;gap:.65rem;min-height:72px;color:var(--muted);font-size:.85rem}.spinner{width:20px;height:20px;border:2px solid var(--border);border-top-color:var(--brand);border-radius:50%;animation:spin .8s linear infinite}.chart-panel{margin:1rem 0;padding:1rem;border:1px solid var(--border);border-radius:6px;background:var(--bg)}.chart-panel h3{font-size:.9rem;margin:0}.accrual{margin:.25rem 0 1rem;padding:.65rem .8rem;background:var(--bg);border-left:3px solid var(--brand);color:var(--muted);font-size:.82rem}.accrual strong{color:var(--text)}.categories{margin:1rem 0}.categories h3{font-size:.9rem;margin:0 0 .6rem}.category-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.5rem}.category-grid div{display:flex;justify-content:space-between;gap:.5rem;padding:.55rem .65rem;border:1px solid var(--border);border-radius:5px;background:var(--bg);font-size:.78rem}.category-grid span{color:var(--muted)}brand-pagination{margin-top:1rem}@keyframes spin{to{transform:rotate(360deg)}}
  `, `
    .tabs{overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}.tabs::-webkit-scrollbar{display:none}[role=tab]{white-space:nowrap;min-height:44px;font:inherit;font-weight:600;transition:color .15s,border-color .15s}[role=tab]:hover{color:var(--text)}
    .icon{display:inline-grid;place-items:center;transition:border-color .15s,color .15s,background .15s}.icon:hover{border-color:color-mix(in srgb,var(--brand) 50%,var(--border))}.danger:hover{border-color:var(--danger);color:var(--danger)}
    .primary,.secondary{min-height:2.4rem;transition:filter .15s,background .15s}.primary:hover:not(:disabled){filter:brightness(1.08)}.secondary:hover:not(:disabled){background:color-mix(in srgb,var(--brand) 8%,transparent)}
    .metrics article{border-radius:var(--radius-md);border-top:3px solid transparent}.metrics strong{font-variant-numeric:tabular-nums}.metric-net.positive{border-top-color:var(--success)}.metric-net.positive strong{color:var(--success)}.metric-net.negative{border-top-color:var(--danger)}.metric-net.negative strong{color:var(--danger)}
    .panel{border-radius:var(--radius-md)}.heading{flex-wrap:wrap}h1{overflow-wrap:anywhere}
    th.num,td.num{text-align:right;font-variant-numeric:tabular-nums}td.due{color:var(--danger);font-weight:600}tbody tr:hover{background:color-mix(in srgb,var(--brand) 5%,transparent)}
    .pill{display:inline-block;padding:.12rem .5rem;border-radius:999px;font-size:.74rem;font-weight:600;background:color-mix(in srgb,var(--muted) 14%,transparent)}.pill.income{color:var(--success);background:color-mix(in srgb,var(--success) 14%,transparent)}.pill.expense{color:var(--text)}
    .vendor .status.on{color:var(--success)}.vendor .status{font-weight:600}
    .empty{border:1px dashed var(--border);border-radius:var(--radius-md);background:var(--bg);margin:1rem 0 0}
    .actions{flex-wrap:wrap}
    @media(max-width:760px){header .month{width:100%}header .month .input{flex:1}.actions{justify-content:flex-start}.form-grid .input{min-height:2.6rem}}
    @media(max-width:420px){.metrics{grid-template-columns:1fr}}
    .metrics{transition:opacity .2s}.metrics.stale{opacity:.55}
    .entry-form,.add-vendor{margin-top:1.25rem}.entry-form h3,.add-vendor h3{font-size:.95rem;margin:0}.add-vendor{border-top:1px solid var(--border);padding-top:1rem}.add-vendor .form-grid{border:0;padding:0}
    .form-actions{display:flex;align-items:center;flex-wrap:wrap;gap:.75rem}.form-actions .form-hint{margin:0}
    .empty-cta{display:flex;flex-direction:column;align-items:center;gap:.75rem}.empty-cta p{margin:0}
    .pager{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:.5rem;margin-top:1rem}.pager-status{margin-right:auto;color:var(--muted);font-size:.8rem}
    .icon:disabled{opacity:.45;cursor:not-allowed}.icon.btn-spin::before{width:.8em;height:.8em}.icon.btn-spin{gap:0}
    .report-controls .form-grid{margin-bottom:.25rem}.report-controls .field-error:empty{display:none}
    .panel .load-error{margin:1rem 0 0}.panel>.heading+.load-error{margin-top:1rem}.input:hover:not(:disabled):not(:focus){border-color:color-mix(in srgb,var(--brand) 35%,var(--border))}
    @media(max-width:600px){.toast{top:auto;bottom:1rem;left:.75rem;right:.75rem;max-width:none}.form-actions .primary{width:100%}}
  `],
})
export class HouseholdComponent implements OnInit {
  protected readonly i18n = inject(I18nService);
  readonly tabs: { id: 'overview' | 'entries' | 'vendors' | 'cashflow'; label: TranslationKey }[] = [{ id: 'overview', label: 'tab.overview' }, { id: 'entries', label: 'tab.entries' }, { id: 'vendors', label: 'tab.vendors' }, { id: 'cashflow', label: 'tab.cashflow' }];
  readonly periods: DeliveryPeriod[] = ['Morning', 'Evening', 'Anytime'];
  readonly household = signal<Household | null>(null);
  readonly vendors = signal<Vendor[]>([]);
  readonly monthEntries = signal<DailyEntry[]>([]);
  readonly monthlyTotals = signal<MonthlyVendorTotal[]>([]);
  readonly previousTotals = signal<MonthlyVendorTotal[]>([]);
  readonly vendorPayments = signal<VendorPayment[]>([]);
  readonly transactions = signal<HouseholdTransaction[]>([]);
  readonly cashflowSummary = signal<HouseholdCashflowSummary>({ income: 0, expenses: 0, netIncome: 0 });
  readonly activeTab = signal<'overview' | 'entries' | 'vendors' | 'cashflow'>('overview');
  readonly page = signal(1);
  readonly cashflowPage = signal(1);
  readonly monthLoading = signal(true);
  readonly reportLoading = signal(true);
  readonly vendorsLoading = signal(true);
  readonly savingImport = signal(false);
  readonly householdError = signal(false);
  readonly monthError = signal(false);
  readonly vendorsError = signal(false);
  readonly reportError = signal(false);
  readonly actionBusy = signal('');
  readonly editingId = signal<string | null>(null);
  readonly editingVendorId = signal<string | null>(null);
  readonly message = signal('');
  readonly messageKind = signal<'success' | 'error' | 'info'>('info');
  readonly activeVendors = computed(() => this.vendors().filter((vendor) => vendor.isActive));
  readonly grandTotal = computed(() => this.monthlyTotals().reduce((sum, total) => sum + total.totalAmount, 0));
  readonly previousGrandTotal = computed(() => this.previousTotals().reduce((sum, total) => sum + total.totalAmount, 0));
  readonly entryCount = computed(() => this.monthlyTotals().reduce((sum, total) => sum + total.entryCount, 0));
  readonly outstandingTotal = computed(() => this.monthlyTotals().reduce((sum, total) => sum + total.balance, 0));
  readonly vendorPaymentsTotal = computed(() => this.vendorPayments().reduce((sum, payment) => sum + payment.amount, 0));
  readonly netCashLeft = computed(() => this.cashflowSummary().income - this.cashflowSummary().expenses - this.vendorPaymentsTotal());
  readonly accruedLeft = computed(() => this.cashflowSummary().income - this.cashflowSummary().expenses - this.grandTotal());
  readonly currencyCode = computed(() => this.preferences.value().currency);
  readonly monthChange = computed(() => this.previousGrandTotal() ? (this.grandTotal() - this.previousGrandTotal()) / this.previousGrandTotal() * 100 : this.grandTotal() ? 100 : 0);
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.monthEntries().length / 10)));
  readonly pagedEntries = computed(() => this.monthEntries().slice((this.page() - 1) * 10, this.page() * 10));
  readonly cashflowActivity = computed<CashflowActivity[]>(() => [
    ...this.transactions().map((transaction) => ({
      id: transaction.id, date: transaction.date, type: transaction.type, category: transaction.category,
      amount: transaction.amount, memberName: transaction.memberName, note: transaction.note, source: 'transaction' as const,
    })),
    ...this.vendorPayments().map((payment) => ({
      id: payment.id, date: payment.date, type: 'Vendor payment' as const, category: payment.vendorId,
      amount: payment.amount, memberName: null, note: payment.note, source: 'vendorPayment' as const,
    })),
  ].sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime()));
  readonly cashflowPageCount = computed(() => Math.max(1, Math.ceil(this.cashflowActivity().length / 10)));
  readonly pagedCashflowActivity = computed(() => this.cashflowActivity().slice((this.cashflowPage() - 1) * 10, this.cashflowPage() * 10));
  readonly spendByCategory = computed(() => {
    const totals = new Map<string, number>();
    for (const transaction of this.transactions().filter((item) => item.type === 'Expense')) {
      totals.set(transaction.category, (totals.get(transaction.category) ?? 0) + transaction.amount);
    }
    // 'Vendor payments' is a category key (translated at render time), not a stored category.
    if (this.vendorPaymentsTotal()) totals.set('Vendor payments', this.vendorPaymentsTotal());
    return [...totals].map(([name, amount]) => ({ name, amount })).sort((left, right) => right.amount - left.amount);
  });
  readonly vendorChartPoints = computed<BrandBarChartPoint[]>(() => this.monthlyTotals().map((total) => ({ label: total.vendorName, value: total.totalAmount })));
  readonly cashflowChartPoints = computed<BrandBarChartPoint[]>(() => [
    { label: this.i18n.t('metric.income'), value: this.cashflowSummary().income },
    { label: this.i18n.t('metric.dailyExpenses'), value: this.cashflowSummary().expenses },
    { label: this.i18n.t('metric.vendorPayments'), value: this.vendorPaymentsTotal() },
  ]);
  readonly categoryChartPoints = computed<BrandBarChartPoint[]>(() => this.spendByCategory().map((category) => ({ label: this.i18n.label('category', category.name), value: category.amount })));

  householdId = '';
  selectedMonth = new Date().toISOString().slice(0, 7);
  reportPreset: 'month' | 'quarter' | 'year' | 'custom' = 'month';
  reportFrom = `${this.selectedMonth}-01`;
  reportTo = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).toISOString().slice(0, 10);
  newVendor = { name: '', unit: this.i18n.t('vendor.defaultUnit'), ratePerUnit: 0 };
  editVendor = { name: '', unit: '', ratePerUnit: 0, isActive: true };
  logVendorId = '';
  logDate = localDateTime();
  logPeriod: DeliveryPeriod = new Date().getHours() < 15 ? 'Morning' : 'Evening';
  logQuantity: number | null = null;
  logRate: number | null = null;
  logNote = '';
  editEntry = { date: '', period: 'Anytime' as DeliveryPeriod, quantity: 0, ratePerUnit: 0, paidAmount: 0, note: '' };
  rateVendorId = '';
  newRate = { amount: 0, effectiveFrom: new Date().toISOString().slice(0, 10), effectiveTo: '' };
  paymentVendorId = '';
  paymentDate = localDateTime();
  paymentAmount: number | null = null;
  paymentNote = '';
  transactionType: HouseholdTransactionType = 'Expense';
  transactionDate = localDateTime();
  transactionCategory = '';
  transactionAmount: number | null = null;
  transactionMember = '';
  transactionNote = '';
  /** Category values are stored in English (a data contract); only their labels are translated. */
  readonly categoryGroups: { label: TranslationKey; values: string[] }[] = [
    { label: 'catGroup.Home', values: ['Groceries', 'Housing', 'Utilities', 'Household supplies'] },
    { label: 'catGroup.Family', values: ['Healthcare', 'Education', 'Childcare', 'Personal care', 'Gifts'] },
    { label: 'catGroup.Lifestyle', values: ['Dining', 'Transport', 'Shopping', 'Entertainment', 'Travel'] },
    { label: 'catGroup.Income', values: ['Salary', 'Business income', 'Interest', 'Refund', 'Other income'] },
    { label: 'catGroup.Other', values: ['Other expense'] },
  ];

  constructor(private route: ActivatedRoute, private householdsApi: HouseholdsService, private vendorsApi: VendorsService, private entriesApi: DailyEntriesService, private paymentsApi: VendorPaymentsService, private transactionsApi: HouseholdTransactionsService, private preferences: PreferencesService) {}

  ngOnInit() {
    this.householdId = this.route.snapshot.paramMap.get('id') ?? '';
    this.loadHousehold();
    this.loadVendors();
    this.loadMonth();
  }

  loadHousehold() {
    this.householdError.set(false);
    this.householdsApi.getById(this.householdId).subscribe({
      next: (household) => this.household.set(household),
      error: () => this.householdError.set(true),
    });
  }

  /** WAI-ARIA tabs pattern: arrow keys move between tabs, Home/End jump to the ends. */
  onTabKeydown(event: KeyboardEvent) {
    const index = this.tabs.findIndex((tab) => tab.id === this.activeTab());
    const last = this.tabs.length - 1;
    const next = event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : -1;
    if (next < 0) return;
    event.preventDefault();
    const tab = this.tabs[next];
    this.activeTab.set(tab.id);
    document.getElementById(`tab-${tab.id}`)?.focus();
  }

  loadVendors() {
    this.vendorsLoading.set(true);
    this.vendorsError.set(false);
    this.vendorsApi.list(this.householdId).pipe(finalize(() => this.vendorsLoading.set(false))).subscribe({ error: () => this.vendorsError.set(true), next: (vendors) => {
      this.vendors.set(vendors);
      if (!this.logVendorId && vendors.length) { this.logVendorId = vendors[0].id; this.useVendorRate(); }
      if (!this.rateVendorId && vendors.length) this.rateVendorId = vendors[0].id;
      if (!this.paymentVendorId && vendors.length) this.paymentVendorId = vendors[0].id;
    } });
  }

  loadMonth() {
    const [year, month] = this.selectedMonth.split('-').map(Number);
    const previous = new Date(year, month - 2, 1);
    this.page.set(1);
    this.monthLoading.set(true);
    this.monthError.set(false);
    forkJoin({
      entries: this.entriesApi.list(this.householdId, new Date(year, month - 1, 1), new Date(year, month, 1)),
      previous: this.entriesApi.monthlyTotals(this.householdId, previous.getFullYear(), previous.getMonth() + 1),
    }).pipe(finalize(() => this.monthLoading.set(false))).subscribe({ next: (result) => { this.monthEntries.set(result.entries); this.previousTotals.set(result.previous); }, error: () => this.monthError.set(true) });
    if (this.reportPreset === 'month') this.applyReportPreset();
  }

  changeMonth(offset: number) {
    const [year, month] = this.selectedMonth.split('-').map(Number);
    const next = new Date(year, month - 1 + offset, 1);
    this.selectedMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
    this.loadMonth();
  }

  monthLabel() { return this.i18n.monthYear(this.selectedMonth); }
  vendorName(id: string) { return this.vendors().find((vendor) => vendor.id === id)?.name ?? this.i18n.t('vendor.deleted'); }
  money(value: number | null | undefined) { return this.i18n.money(value, this.currencyCode()); }
  activityType(activity: CashflowActivity) { return activity.source === 'vendorPayment' ? this.i18n.t('type.VendorPayment') : this.i18n.label('type', activity.type); }
  activityCategory(activity: CashflowActivity) { return activity.source === 'vendorPayment' ? this.i18n.t('cash.vendorCategory', { name: this.vendorName(activity.category) }) : this.i18n.label('category', activity.category); }
  goToPage(target: 'entries' | 'cashflow', page: number) { (target === 'entries' ? this.page : this.cashflowPage).set(page); }
  barWidth(amount: number) { return amount / Math.max(...this.monthlyTotals().map((total) => total.totalAmount), 1) * 100; }
  rangeInvalid() { return !!this.reportFrom && !!this.reportTo && this.reportTo < this.reportFrom; }
  rateRangeInvalid() { return !!this.newRate.effectiveTo && !!this.newRate.effectiveFrom && this.newRate.effectiveTo < this.newRate.effectiveFrom; }
  /** True only once the user has typed a value that is not a positive number, so empty fields are not flagged early. */
  invalidAmount(value: number | null) { return value !== null && value !== undefined && !(value > 0); }
  canLog() { return !!this.logVendorId && !!this.logDate && this.logQuantity! > 0 && this.logRate !== null && this.logRate >= 0; }
  useVendorRate() { this.logRate = this.vendors().find((vendor) => vendor.id === this.logVendorId)?.ratePerUnit ?? null; }

  notify(message: string, kind: 'success' | 'error' | 'info' = 'success') {
    this.messageKind.set(kind);
    this.message.set(message);
    // Errors stay up longer so they can be read before they disappear.
    window.setTimeout(() => { if (this.message() === message) this.message.set(''); }, kind === 'error' ? 9000 : 4500);
  }

  applyReportPreset() {
    if (this.reportPreset === 'custom') return;
    const [year, month] = this.selectedMonth.split('-').map(Number);
    const startMonth = this.reportPreset === 'quarter' ? Math.floor((month - 1) / 3) * 3 : this.reportPreset === 'year' ? 0 : month - 1;
    const months = this.reportPreset === 'quarter' ? 3 : this.reportPreset === 'year' ? 12 : 1;
    const from = new Date(year, startMonth, 1);
    const to = new Date(year, startMonth + months, 0);
    this.reportFrom = localDateTime(from).slice(0, 10);
    this.reportTo = localDateTime(to).slice(0, 10);
    this.loadReport();
  }

  loadReport() {
    if (!this.reportFrom || !this.reportTo || this.rangeInvalid()) return;
    const from = new Date(`${this.reportFrom}T00:00:00`);
    const toExclusive = new Date(`${this.reportTo}T00:00:00`);
    toExclusive.setDate(toExclusive.getDate() + 1);
    this.reportLoading.set(true);
    this.reportError.set(false);
    this.cashflowPage.set(1);
    forkJoin({
      totals: this.entriesApi.rangeTotals(this.householdId, from, toExclusive),
      payments: this.paymentsApi.list(this.householdId, from, toExclusive),
      transactions: this.transactionsApi.list(this.householdId, from, toExclusive),
      cashflow: this.transactionsApi.summary(this.householdId, from, toExclusive),
    }).pipe(finalize(() => this.reportLoading.set(false))).subscribe({
      next: (result) => { this.monthlyTotals.set(result.totals); this.vendorPayments.set(result.payments); this.transactions.set(result.transactions); this.cashflowSummary.set(result.cashflow); },
      error: () => { this.reportError.set(true); this.notify(this.i18n.t('toast.reportFailed'), 'error'); },
    });
  }

  addVendor() {
    const name = this.newVendor.name.trim();
    if (!name || this.newVendor.ratePerUnit < 0 || this.actionBusy() === 'vendor') return;
    this.actionBusy.set('vendor');
    this.vendorsApi.create(this.householdId, { ...this.newVendor, name }).pipe(finalize(() => this.actionBusy.set(''))).subscribe({
      next: () => { this.newVendor = { name: '', unit: this.i18n.t('vendor.defaultUnit'), ratePerUnit: 0 }; this.notify(this.i18n.t('toast.vendorAdded')); this.loadVendors(); },
      error: () => this.notify(this.i18n.t('toast.vendorAddFailed'), 'error'),
    });
  }

  startVendorEdit(vendor: Vendor) { this.editingVendorId.set(vendor.id); this.editVendor = { name: vendor.name, unit: vendor.unit, ratePerUnit: vendor.ratePerUnit, isActive: vendor.isActive }; }
  saveVendor(vendor: Vendor) { this.actionBusy.set(`vendor-${vendor.id}`); this.vendorsApi.update(vendor.id, this.editVendor).pipe(finalize(() => this.actionBusy.set(''))).subscribe({ next: () => { this.editingVendorId.set(null); this.notify(this.i18n.t('toast.vendorUpdated')); this.loadVendors(); }, error: () => this.notify(this.i18n.t('toast.vendorUpdateFailed'), 'error') }); }
  deleteVendor(vendor: Vendor) { if (confirm(this.i18n.t('confirm.deleteVendor', { name: vendor.name }))) { this.actionBusy.set(`vendor-${vendor.id}`); this.vendorsApi.delete(vendor.id).pipe(finalize(() => this.actionBusy.set(''))).subscribe({ next: () => { this.notify(this.i18n.t('toast.vendorDeleted')); this.loadVendors(); }, error: () => this.notify(this.i18n.t('toast.vendorDeleteFailed'), 'error') }); } }

  addRate() {
    if (this.rateRangeInvalid() || this.actionBusy() === 'rate') return;
    this.actionBusy.set('rate');
    this.vendorsApi.addRate(this.rateVendorId, {
      amount: this.newRate.amount,
      effectiveFrom: new Date(`${this.newRate.effectiveFrom}T00:00:00`).toISOString(),
      effectiveTo: this.newRate.effectiveTo ? new Date(`${this.newRate.effectiveTo}T23:59:59.999`).toISOString() : null,
    }).pipe(finalize(() => this.actionBusy.set(''))).subscribe({
      next: () => { this.newRate = { amount: 0, effectiveFrom: new Date().toISOString().slice(0, 10), effectiveTo: '' }; this.notify(this.i18n.t('toast.priceAdded')); this.loadVendors(); },
      error: (error: { error?: unknown }) => this.notify(this.rateErrorMessage(error.error), 'error'),
    });
  }

  /** The API answers rate validation failures with fixed English text; show the translated equivalent instead. */
  private rateErrorMessage(body: unknown): string {
    const text = typeof body === 'string' ? body : '';
    if (/overlap/i.test(text)) return this.i18n.t('toast.priceOverlap');
    if (/negative/i.test(text)) return this.i18n.t('toast.priceNegative');
    if (/on or after/i.test(text)) return this.i18n.t('toast.priceRange');
    return this.i18n.t('toast.priceFailed');
  }

  addPayment() {
    const amount = this.paymentAmount;
    if (amount === null || !(amount > 0) || !this.paymentVendorId || this.actionBusy() === 'payment') return;
    this.actionBusy.set('payment');
    this.paymentsApi.create(this.householdId, {
      vendorId: this.paymentVendorId,
      date: new Date(this.paymentDate).toISOString(),
      amount,
      note: this.paymentNote.trim() || null,
    }).pipe(finalize(() => this.actionBusy.set(''))).subscribe({ next: () => { this.paymentAmount = null; this.paymentNote = ''; this.notify(this.i18n.t('toast.paymentRecorded')); this.loadReport(); }, error: () => this.notify(this.i18n.t('toast.paymentFailed'), 'error') });
  }

  deletePayment(payment: VendorPayment) {
    if (!confirm(this.i18n.t('confirm.deletePayment'))) return;
    this.actionBusy.set(`row-${payment.id}`);
    this.paymentsApi.delete(payment.id).pipe(finalize(() => this.actionBusy.set(''))).subscribe({ next: () => { this.notify(this.i18n.t('toast.paymentDeleted')); this.loadReport(); }, error: () => this.notify(this.i18n.t('toast.paymentDeleteFailed'), 'error') });
  }

  addTransaction() {
    const amount = this.transactionAmount;
    if (amount === null || !(amount > 0) || !this.transactionCategory.trim() || this.actionBusy() === 'transaction') return;
    this.actionBusy.set('transaction');
    this.transactionsApi.create(this.householdId, {
      date: new Date(this.transactionDate).toISOString(),
      type: this.transactionType,
      category: this.transactionCategory.trim(),
      amount,
      memberName: this.transactionMember.trim() || null,
      note: this.transactionNote.trim() || null,
    }).pipe(finalize(() => this.actionBusy.set(''))).subscribe({ next: () => { this.transactionAmount = null; this.transactionCategory = ''; this.transactionNote = ''; this.notify(this.i18n.t('toast.recordAdded')); this.loadReport(); }, error: () => this.notify(this.i18n.t('toast.recordAddFailed'), 'error') });
  }

  deleteTransaction(transaction: HouseholdTransaction) {
    if (!confirm(this.i18n.t('confirm.deleteRecord'))) return;
    this.actionBusy.set(`row-${transaction.id}`);
    this.transactionsApi.delete(transaction.id).pipe(finalize(() => this.actionBusy.set(''))).subscribe({ next: () => { this.notify(this.i18n.t('toast.recordDeleted')); this.loadReport(); }, error: () => this.notify(this.i18n.t('toast.recordDeleteFailed'), 'error') });
  }

  deleteCashflowActivity(activity: CashflowActivity) {
    if (activity.source === 'vendorPayment') {
      const payment = this.vendorPayments().find((item) => item.id === activity.id);
      if (payment) this.deletePayment(payment);
      return;
    }
    const transaction = this.transactions().find((item) => item.id === activity.id);
    if (transaction) this.deleteTransaction(transaction);
  }

  importCashflowRecords(records: CreateHouseholdTransactionRequest[]) {
    if (!records.length) return;
    this.savingImport.set(true);
    forkJoin(records.map((record) => this.transactionsApi.create(this.householdId, record)))
      .pipe(finalize(() => this.savingImport.set(false)))
      .subscribe({
        next: () => { this.notify(this.i18n.plural('toast.imported', records.length)); this.loadReport(); },
        error: () => this.notify(this.i18n.t('toast.importFailed'), 'error'),
      });
  }

  async exportAllRecords() {
    this.actionBusy.set('export-all');
    this.notify(this.i18n.t('toast.preparingWorkbook'), 'info');
    try {
      const t = (key: TranslationKey) => this.i18n.t(key);
      const yesNo = (value: boolean) => t(value ? 'common.yes' : 'common.no');
      const cashflow = this.cashflowActivity().map((item) => ({ [t('col.date')]: this.i18n.dateTime(item.date), [t('col.type')]: this.activityType(item), [t('col.category')]: this.activityCategory(item), [t('col.amount')]: item.amount, [t('col.member')]: item.memberName ?? '', [t('col.note')]: item.note ?? '' }));
      const deliveries = this.monthEntries().map((entry) => ({ [t('col.date')]: this.i18n.dateTime(entry.date), [t('col.period')]: this.i18n.label('period', entry.period), [t('col.vendor')]: this.vendorName(entry.vendorId), [t('col.quantity')]: entry.quantity, [t('col.rate')]: entry.ratePerUnit, [t('col.amount')]: entry.amount, [t('col.note')]: entry.note ?? '' }));
      const vendors = this.vendors().flatMap((vendor) => vendor.rates.length
        ? vendor.rates.map((rate) => ({ [t('col.vendor')]: vendor.name, [t('col.unit')]: vendor.unit, [t('col.rate')]: rate.amount, [t('col.from')]: this.i18n.date(rate.effectiveFrom), [t('col.to')]: rate.effectiveTo ? this.i18n.date(rate.effectiveTo) : t('vendor.ongoing'), [t('col.active')]: yesNo(vendor.isActive) }))
        : [{ [t('col.vendor')]: vendor.name, [t('col.unit')]: vendor.unit, [t('col.rate')]: vendor.ratePerUnit, [t('col.from')]: '', [t('col.to')]: '', [t('col.active')]: yesNo(vendor.isActive) }]);
      await downloadSpreadsheet([
        { name: t('sheet.cashflow'), rows: cashflow },
        { name: t('sheet.deliveries'), rows: deliveries },
        { name: t('sheet.vendors'), rows: vendors },
      ], `ghar-ledger-records-${this.reportFrom}-to-${this.reportTo}.xlsx`);
      this.notify(t('toast.workbookDownloaded'));
    } catch {
      this.notify(this.i18n.t('toast.workbookFailed'), 'error');
    } finally {
      this.actionBusy.set('');
    }
  }

  logEntry() {
    if (!this.canLog() || this.actionBusy() === 'delivery') return;
    this.actionBusy.set('delivery');
    this.entriesApi.create(this.householdId, { vendorId: this.logVendorId, date: new Date(this.logDate).toISOString(), period: this.logPeriod, quantity: this.logQuantity!, note: this.logNote.trim() || null }).pipe(finalize(() => this.actionBusy.set(''))).subscribe({ next: () => { this.logQuantity = null; this.logNote = ''; this.notify(this.i18n.t('toast.deliveryAdded')); this.loadMonth(); }, error: () => this.notify(this.i18n.t('toast.deliveryAddFailed'), 'error') });
  }

  startEdit(entry: DailyEntry) { this.editingId.set(entry.id); this.editEntry = { date: localDateTime(new Date(entry.date)), period: entry.period, quantity: entry.quantity, ratePerUnit: entry.ratePerUnit, paidAmount: entry.paidAmount ?? 0, note: entry.note ?? '' }; }
  saveEntry(entry: DailyEntry) { if (!(this.editEntry.quantity > 0)) return; this.actionBusy.set(`row-${entry.id}`); this.entriesApi.update(entry.id, { ...this.editEntry, ratePerUnit: entry.ratePerUnit, paidAmount: entry.paidAmount, date: new Date(this.editEntry.date).toISOString(), note: this.editEntry.note.trim() || null }).pipe(finalize(() => this.actionBusy.set(''))).subscribe({ next: () => { this.editingId.set(null); this.notify(this.i18n.t('toast.deliveryUpdated')); this.loadMonth(); }, error: () => this.notify(this.i18n.t('toast.deliveryUpdateFailed'), 'error') }); }
  deleteEntry(entry: DailyEntry) { if (!confirm(this.i18n.t('confirm.deleteDelivery'))) return; this.actionBusy.set(`row-${entry.id}`); this.entriesApi.delete(entry.id).pipe(finalize(() => this.actionBusy.set(''))).subscribe({ next: () => { this.notify(this.i18n.t('toast.deliveryDeleted')); this.loadMonth(); }, error: () => this.notify(this.i18n.t('toast.deliveryDeleteFailed'), 'error') }); }

  async exportWorkbook() {
    this.actionBusy.set('delivery-export');
    this.notify(this.i18n.t('toast.preparingDeliveryExport'), 'info');
    try {
      const t = (key: TranslationKey) => this.i18n.t(key);
      const rows = this.monthEntries().map((entry) => ({ [t('col.date')]: this.i18n.dateTime(entry.date), [t('col.period')]: this.i18n.label('period', entry.period), [t('col.vendor')]: this.vendorName(entry.vendorId), [t('col.quantity')]: entry.quantity, [t('col.rate')]: entry.ratePerUnit, [t('col.amount')]: entry.amount, [t('col.paid')]: entry.paidAmount, [t('col.balance')]: entry.amount - entry.paidAmount, [t('col.note')]: entry.note ?? '' }));
      await downloadSpreadsheet([{ name: t('sheet.entries'), rows }], `ghar-ledger-${this.selectedMonth}.xlsx`);
      this.notify(t('toast.deliveryExported'));
    } catch { this.notify(this.i18n.t('toast.deliveryExportFailed'), 'error'); }
    finally { this.actionBusy.set(''); }
  }

  async downloadDeliveryTemplate() {
    this.actionBusy.set('delivery-template');
    this.notify(this.i18n.t('toast.preparingDeliveryFormat'), 'info');
    try {
      const t = (key: TranslationKey) => this.i18n.t(key);
      const rows = [{ [t('col.vendor')]: t('vendor.namePlaceholder'), [t('col.date')]: '2026-08-09 07:30', [t('col.quantity')]: 1, [t('col.rate')]: 60, [t('col.period')]: t('period.Morning'), [t('col.note')]: t('sample.milkNote') }];
      await downloadSpreadsheet([{ name: t('sheet.deliveries'), rows, columnWidths: [22, 20, 12, 12, 12, 30] }], 'ghar-ledger-delivery-import-template.xlsx');
      this.notify(t('toast.deliveryFormatDownloaded'));
    } catch { this.notify(this.i18n.t('toast.deliveryFormatFailed'), 'error'); }
    finally { this.actionBusy.set(''); }
  }

  async importWorkbook(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.actionBusy.set('delivery-import');
    this.notify(this.i18n.t('toast.reading', { file: file.name }), 'info');
    let rows: Awaited<ReturnType<typeof readSpreadsheet>>;
    try {
      rows = await readSpreadsheet(file);
    } catch {
      this.notify(this.i18n.t('toast.fileUnreadable'), 'error');
      input.value = '';
      this.actionBusy.set('');
      return;
    }
    const requests = rows.map((row) => {
      // Headers may be English or Hindi (files exported/downloaded in either language).
      const vendor = this.vendors().find((item) => item.name.trim().toLowerCase() === String(cellValue(row, 'col.vendor') ?? '').trim().toLowerCase());
      const quantity = Number(cellValue(row, 'col.quantity'));
      const rate = Number(cellValue(row, 'col.rate'));
      const date = new Date(cellValue(row, 'col.date') as string | number | Date);
      if (!vendor || !quantity || Number.isNaN(rate) || Number.isNaN(date.getTime())) return null;
      const period: DeliveryPeriod = parsePeriod(cellValue(row, 'col.period'));
      return this.entriesApi.create(this.householdId, { vendorId: vendor.id, date: date.toISOString(), period, quantity, ratePerUnit: rate, paidAmount: Number(cellValue(row, 'col.paid')) || 0, note: String(cellValue(row, 'col.note') ?? '').trim() || null });
    }).filter((request) => request !== null);
    if (!requests.length) { this.notify(this.i18n.t('toast.noValidRows', { columns: (['col.vendor', 'col.date', 'col.quantity', 'col.rate', 'col.period', 'col.note'] as const).map((key) => this.i18n.t(key)).join(this.i18n.t('common.listSeparator')) }), 'error'); input.value = ''; this.actionBusy.set(''); return; }
    forkJoin(requests).pipe(finalize(() => this.actionBusy.set(''))).subscribe({ next: () => { this.notify(this.i18n.plural('toast.deliveriesImported', requests.length)); input.value = ''; this.loadMonth(); }, error: () => this.notify(this.i18n.t('toast.deliveryImportFailed'), 'error') });
  }
}