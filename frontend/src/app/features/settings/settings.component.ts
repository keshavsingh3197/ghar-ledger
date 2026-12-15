import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { I18nService } from '../../core/i18n/i18n.service';
import { AuthService } from '../../core/services/auth.service';
import { AppCurrency, AppLanguage, AppTheme, PreferencesService } from '../../core/services/preferences.service';

@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink],
  template: `
    <div class="settings">
      <a class="back" routerLink="/" [state]="{ stay: true }">← {{ i18n.t('settings.back') }}</a>
      <header><div class="avatar" aria-hidden="true">{{ initial }}</div><div><h1>{{ i18n.t('settings.title') }}</h1><p>{{ user?.displayName }}</p></div></header>
      <section aria-labelledby="profile-heading">
        <h2 id="profile-heading">{{ i18n.t('settings.profile') }}</h2>
        <dl><div><dt>{{ i18n.t('settings.name') }}</dt><dd>{{ user?.displayName }}</dd></div><div><dt>{{ i18n.t('settings.email') }}</dt><dd class="wrap">{{ user?.email }}</dd></div><div><dt>{{ i18n.t('settings.roles') }}</dt><dd>{{ roles() }}</dd></div></dl>
        <p class="hint">{{ i18n.t('settings.identityHint') }}</p>
      </section>
      <form (ngSubmit)="save()" aria-labelledby="localization-heading">
        <h2 id="localization-heading">{{ i18n.t('settings.localization') }}</h2>
        <div class="grid"><label>{{ i18n.t('settings.language') }}<select name="language" aria-describedby="language-hint" [ngModel]="i18n.language()" (ngModelChange)="changeLanguage($event)"><option value="en" lang="en">English</option><option value="hi" lang="hi">हिन्दी</option></select><span class="hint" id="language-hint">{{ i18n.t('settings.languageHint') }}</span></label><label>{{ i18n.t('settings.currency') }}<select name="currency" [(ngModel)]="currency" (ngModelChange)="saved = false"><option value="INR">INR (₹)</option><option value="USD">USD ($)</option><option value="EUR">EUR (€)</option><option value="GBP">GBP (£)</option></select></label><label>{{ i18n.t('settings.appearance') }}<select name="theme" [(ngModel)]="theme" (ngModelChange)="saved = false"><option value="system">{{ i18n.t('settings.themeSystem') }}</option><option value="light">{{ i18n.t('settings.themeLight') }}</option><option value="dark">{{ i18n.t('settings.themeDark') }}</option></select></label></div>
        <div class="form-actions"><button type="submit" [disabled]="!dirty()">{{ i18n.t('settings.savePrefs') }}</button>@if (dirty()) {<button type="button" class="secondary" (click)="reset()">{{ i18n.t('settings.discard') }}</button>}<span class="saved" [class.pending]="dirty()" role="status" aria-live="polite">@if (saved) {<span aria-hidden="true">✓</span> {{ i18n.t('settings.saved') }}} @else if (dirty()) { {{ i18n.t('settings.unsaved') }} }</span></div>
      </form>
      <section aria-labelledby="session-heading">
        <h2 id="session-heading">{{ i18n.t('settings.session') }}</h2>
        <dl><div><dt>{{ i18n.t('settings.status') }}</dt><dd>{{ auth.isAuthenticated() ? i18n.t('settings.active') : i18n.t('settings.signedOut') }}</dd></div><div><dt>{{ i18n.t('settings.accessExpires') }}</dt><dd>{{ auth.sessionExpiresAt() ? i18n.dateTime(auth.sessionExpiresAt()) : '—' }}</dd></div></dl>
        <button type="button" class="secondary" (click)="logout()">{{ i18n.t('settings.signOut') }}</button>
      </section>
    </div>
  `,
  styles: [`
    .settings{max-width:760px;margin:0 auto}.settings>a{color:var(--muted);text-decoration:none;font-size:.85rem}header{display:flex;align-items:center;gap:1rem;margin:1rem 0}h1{font-size:1.6rem;margin:0}header p{margin:.25rem 0;color:var(--muted)}.avatar{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;background:var(--brand);color:var(--brand-text);font-size:1.3rem;font-weight:700}section,form{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-md);padding:1.2rem;margin-bottom:1rem;box-shadow:var(--shadow-sm)}h2{font-size:1rem;margin:0 0 1rem}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:.8rem}label,dt{color:var(--muted);font-size:.78rem;font-weight:600}select{display:block;width:100%;margin-top:.35rem;padding:.55rem;border:1px solid var(--border);border-radius:5px;background:var(--surface);color:var(--text)}dl{margin:0}dl div{display:grid;grid-template-columns:140px 1fr;padding:.45rem 0;border-bottom:1px solid var(--border)}dd{margin:0}.hint{color:var(--muted);font-size:.8rem}button{margin-top:1rem;border:0;border-radius:5px;background:var(--brand);color:var(--brand-text);padding:.55rem .9rem;cursor:pointer}.secondary{background:transparent;color:var(--text);border:1px solid var(--border)}.saved{color:var(--success);font-size:.85rem;font-weight:600}.form-actions{display:flex;align-items:center;gap:.75rem;margin-top:1rem}.form-actions button{margin-top:0}.wrap{overflow-wrap:anywhere}.back{display:inline-block;padding:.25rem 0;border-radius:4px}.back:hover{color:var(--text)}button{font:inherit;font-weight:600;min-height:2.4rem}select{font:inherit;min-height:2.4rem}select:hover:not(:focus){border-color:color-mix(in srgb,var(--brand) 35%,var(--border))}button:disabled{opacity:.55;cursor:not-allowed}button:not(:disabled):not(.secondary):hover{filter:brightness(1.08)}.secondary:hover{background:color-mix(in srgb,var(--brand) 8%,transparent)}.saved.pending{color:var(--muted);font-weight:500}.form-actions{flex-wrap:wrap}dl div:last-child{border-bottom:0}section>.secondary{margin-top:1rem}.grid .hint{display:block;margin:.35rem 0 0;font-weight:400}@media(max-width:650px){.avatar{width:44px;height:44px;font-size:1.1rem}h1{font-size:1.35rem}.grid{grid-template-columns:1fr}dl div{grid-template-columns:1fr;gap:.2rem}}
  `],
})
export class SettingsComponent {
  readonly auth = inject(AuthService);
  private readonly preferences = inject(PreferencesService);
  protected readonly i18n = inject(I18nService);
  readonly user = this.auth.user();
  readonly initial = (this.user?.displayName || this.user?.email || '?').charAt(0).toUpperCase();
  currency: AppCurrency = this.preferences.value().currency;
  theme: AppTheme = this.preferences.value().theme;
  saved = false;

  /** Role names are shared contracts (Admin/Editor/Viewer); only their display label is translated. */
  roles(): string { return (this.user?.roles ?? []).map((role) => this.i18n.label('role', role)).join(this.i18n.t('common.listSeparator')); }
  /** The language picker applies at once (cookie + legacy key), unlike currency/theme which wait for Save. */
  changeLanguage(language: AppLanguage): void { this.preferences.setLanguage(language); }
  /** True when the form differs from the stored preferences, so Save is only offered when it would do something. */
  dirty(): boolean {
    const current = this.preferences.value();
    return current.currency !== this.currency || current.theme !== this.theme;
  }
  reset(): void {
    const current = this.preferences.value();
    this.currency = current.currency;
    this.theme = current.theme;
    this.saved = false;
  }
  save(): void {
    if (!this.dirty()) return;
    this.preferences.save({ language: this.preferences.value().language, currency: this.currency, theme: this.theme });
    this.saved = true;
  }
  logout(): void { this.auth.logout().subscribe({ next: () => this.auth.loginRedirect(location.origin) }); }
}