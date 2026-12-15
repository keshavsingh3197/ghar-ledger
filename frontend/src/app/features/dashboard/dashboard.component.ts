import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { I18nService } from '../../core/i18n/i18n.service';
import { HouseholdsService } from '../../core/services/households.service';
import { Household } from '../../core/models/household.models';
import { LoadingStateComponent } from '../../shared/loading-state.component';

@Component({
  selector: 'app-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, LoadingStateComponent],
  template: `
    <div class="dashboard">
      <header class="head">
        <div>
          <h1>{{ i18n.t('dashboard.title') }}</h1>
          <p class="subtitle">{{ i18n.t('dashboard.subtitle') }}</p>
        </div>
      </header>

      @if (loading()) {
        <app-loading-state mode="cards" [count]="3" [title]="i18n.t('dashboard.loading')" [subtitle]="i18n.t('dashboard.loadingSub')" />
      } @else if (loadError()) {
        <div class="state error-state" role="alert">
          <div>
            <strong>{{ i18n.t('dashboard.loadError') }}</strong>
            <p>{{ i18n.t('common.connectionRetry') }}</p>
          </div>
          <button class="btn-secondary" type="button" (click)="load()">{{ i18n.t('common.tryAgain') }}</button>
        </div>
      } @else if (households().length === 0) {
        <div class="state empty">
          <span class="empty-icon" aria-hidden="true">🏠</span>
          <div>
            <strong>{{ i18n.t('dashboard.empty') }}</strong>
            <p>{{ i18n.t('dashboard.emptyHint') }}</p>
          </div>
        </div>
      } @else {
        <ul class="grid" [attr.aria-label]="i18n.t('dashboard.listLabel')">
          @for (h of households(); track h.id) {
            <li>
              <button class="card household-card" type="button" (click)="open(h)">
                <span class="card-copy">
                  <span class="card-title">{{ h.name }}</span>
                  <span class="muted">{{ i18n.plural('dashboard.members', h.memberUserIds.length) }}</span>
                </span>
                <span class="chevron" aria-hidden="true">›</span>
              </button>
            </li>
          }
        </ul>
      }

      <form class="create-card" (ngSubmit)="create()" aria-labelledby="create-household-title">
        <h2 id="create-household-title">{{ i18n.t('dashboard.createTitle') }}</h2>
        <label class="field" for="new-household-name"><span>{{ i18n.t('dashboard.nameLabel') }}</span></label>
        <div class="create-row">
          <input id="new-household-name" name="newName" class="input" [placeholder]="i18n.t('dashboard.namePlaceholder')" autocomplete="off" maxlength="80" [(ngModel)]="newName" />
          <button class="btn-primary" [class.btn-spin]="creating()" type="submit" [disabled]="!newName.trim() || creating()">
            {{ creating() ? i18n.t('dashboard.creating') : i18n.t('dashboard.create') }}
          </button>
        </div>
        @if (createError()) { <p class="form-error" role="alert">{{ i18n.t('dashboard.createError') }}</p> }
      </form>
    </div>
  `,
  styles: [`
    .dashboard { max-width: 720px; margin: 0 auto; }
    .head { margin-bottom: 1.5rem; }
    .head h1 { margin: 0; font-size: 1.5rem; letter-spacing: -0.01em; }
    .subtitle { margin: 0.25rem 0 0; color: var(--muted); font-size: 0.92rem; }

    .grid {
      list-style: none; margin: 0 0 1.5rem; padding: 0;
      display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 1rem;
    }
    .card {
      width: 100%; display: flex; align-items: center; justify-content: space-between; gap: .75rem;
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg);
      padding: 1.1rem; box-shadow: var(--shadow-sm); cursor: pointer; text-align: left;
      font: inherit; color: inherit; transition: transform .15s, box-shadow .15s, border-color .15s;
    }
    .card:hover { transform: translateY(-2px); box-shadow: var(--shadow-md); border-color: color-mix(in srgb, var(--brand) 45%, var(--border)); }
    .card-copy { display: flex; flex-direction: column; gap: .3rem; min-width: 0; }
    .card-title { font-size: 1.05rem; font-weight: 700; overflow-wrap: anywhere; }
    .chevron { color: var(--muted); font-size: 1.5rem; line-height: 1; transition: transform .15s, color .15s; }
    .card:hover .chevron { color: var(--brand); transform: translateX(2px); }
    .muted { color: var(--muted); font-size: 0.85rem; margin: 0; }

    .state {
      display: flex; align-items: center; gap: 1rem; margin-bottom: 1.5rem; padding: 1.1rem 1.25rem;
      background: var(--surface); border: 1px dashed var(--border); border-radius: var(--radius-lg);
    }
    .state strong { display: block; font-size: .95rem; }
    .state p { margin: .2rem 0 0; color: var(--muted); font-size: .85rem; }
    .empty-icon { font-size: 1.75rem; }
    .error-state { justify-content: space-between; border-style: solid; border-left: 4px solid var(--danger); }

    .create-card {
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg);
      padding: 1.25rem; box-shadow: var(--shadow-sm);
    }
    .create-card h2 { margin: 0 0 .85rem; font-size: 1rem; }
    .field { display: block; margin-bottom: 0.3rem; }
    .field span { font-size: 0.85rem; color: var(--muted); font-weight: 600; }
    .create-row { display: flex; gap: .6rem; flex-wrap: wrap; }
    .create-row .input { flex: 1 1 220px; }
    .input {
      display: block; width: 100%; padding: 0.55rem 0.75rem; min-height: 2.5rem;
      border: 1px solid var(--border); background: var(--surface); color: var(--text);
      border-radius: var(--radius-sm); font: inherit; font-size: 1rem; box-sizing: border-box;
    }
    .btn-primary, .btn-secondary { font: inherit; font-weight: 600; min-height: 2.5rem; padding: 0.55rem 1.1rem; border-radius: var(--radius-sm); cursor: pointer; white-space: nowrap; }
    .btn-primary { background: var(--brand); color: var(--brand-text); border: none; }
    .btn-secondary { background: transparent; color: var(--text); border: 1px solid var(--border); }
    .btn-primary:disabled { opacity: 0.6; cursor: default; }
    .form-error { margin: .6rem 0 0; color: var(--danger); font-size: .85rem; }
    @media (max-width: 600px) {
      .create-row .btn-primary { width: 100%; }
      .error-state { flex-direction: column; align-items: flex-start; }
    }
  `]
})
export class DashboardComponent implements OnInit {
  protected readonly i18n = inject(I18nService);
  households = signal<Household[]>([]);
  loading = signal(false);
  loadError = signal(false);
  creating = signal(false);
  createError = signal(false);
  newName = '';

  private readonly stayOnList = !!(history.state as { stay?: boolean } | null)?.stay;

  constructor(private householdsApi: HouseholdsService, private router: Router) {}

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.loadError.set(false);
    this.householdsApi.getMine().subscribe({
      next: (data) => {
        this.households.set(data);
        this.loading.set(false);
        // Jump straight into a lone household, except when the user deliberately came back here
        // via an "All households" link: otherwise that link would bounce them right back.
        if (data.length === 1 && !this.stayOnList) this.open(data[0]);
      },
      error: () => { this.loading.set(false); this.loadError.set(true); },
    });
  }

  open(h: Household) {
    this.router.navigate(['/h', h.id]);
  }

  create() {
    const name = this.newName.trim();
    if (!name || this.creating()) return;
    this.creating.set(true);
    this.createError.set(false);
    this.householdsApi.create(name).subscribe({
      next: (created) => { this.creating.set(false); this.open(created); },
      error: () => { this.creating.set(false); this.createError.set(true); },
    });
  }
}
