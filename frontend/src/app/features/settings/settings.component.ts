import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { AppCurrency, AppLanguage, AppTheme, PreferencesService } from '../../core/services/preferences.service';

@Component({
  selector: 'app-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormsModule, RouterLink],
  template: `
    <div class="settings">
      <a class="back" routerLink="/" [state]="{ stay: true }">← {{ text('Back to households', 'परिवारों पर वापस जाएं') }}</a>
      <header><div class="avatar" aria-hidden="true">{{ initial }}</div><div><h1>{{ text('Profile & settings', 'प्रोफ़ाइल और सेटिंग्स') }}</h1><p>{{ user?.displayName }}</p></div></header>
      <section aria-labelledby="profile-heading">
        <h2 id="profile-heading">{{ text('Profile', 'प्रोफ़ाइल') }}</h2>
        <dl><div><dt>{{ text('Name', 'नाम') }}</dt><dd>{{ user?.displayName }}</dd></div><div><dt>{{ text('Email', 'ईमेल') }}</dt><dd class="wrap">{{ user?.email }}</dd></div><div><dt>{{ text('Roles', 'भूमिकाएं') }}</dt><dd>{{ user?.roles?.join(', ') }}</dd></div></dl>
        <p class="hint">{{ text('Identity details are managed by the central SSO account.', 'पहचान विवरण केंद्रीय SSO खाते द्वारा प्रबंधित किए जाते हैं।') }}</p>
      </section>
      <form (ngSubmit)="save()" aria-labelledby="localization-heading">
        <h2 id="localization-heading">{{ text('Localization', 'भाषा और मुद्रा') }}</h2>
        <div class="grid"><label>{{ text('Language', 'भाषा') }}<select name="language" [(ngModel)]="language" (ngModelChange)="saved = false"><option value="en">English</option><option value="hi">हिन्दी</option></select></label><label>{{ text('Currency', 'मुद्रा') }}<select name="currency" [(ngModel)]="currency" (ngModelChange)="saved = false"><option value="INR">INR (₹)</option><option value="USD">USD ($)</option><option value="EUR">EUR (€)</option><option value="GBP">GBP (£)</option></select></label><label>{{ text('Appearance', 'दिखावट') }}<select name="theme" [(ngModel)]="theme" (ngModelChange)="saved = false"><option value="system">{{ text('System', 'सिस्टम') }}</option><option value="light">{{ text('Light', 'हल्का') }}</option><option value="dark">{{ text('Dark', 'गहरा') }}</option></select></label></div>
        <div class="form-actions"><button type="submit" [disabled]="!dirty()">{{ text('Save preferences', 'सेटिंग्स सहेजें') }}</button>@if (dirty()) {<button type="button" class="secondary" (click)="reset()">{{ text('Discard changes', 'बदलाव रद्द करें') }}</button>}<span class="saved" [class.pending]="dirty()" role="status" aria-live="polite">@if (saved) {<span aria-hidden="true">✓</span> {{ text('Saved', 'सहेजा गया') }}} @else if (dirty()) { {{ text('Unsaved changes', 'बदलाव सहेजे नहीं गए') }} }</span></div>
      </form>
      <section aria-labelledby="session-heading">
        <h2 id="session-heading">{{ text('Session', 'सत्र') }}</h2>
        <dl><div><dt>{{ text('Status', 'स्थिति') }}</dt><dd>{{ auth.isAuthenticated() ? text('Active', 'सक्रिय') : text('Signed out', 'साइन आउट') }}</dd></div><div><dt>{{ text('Access expires', 'एक्सेस समाप्ति') }}</dt><dd>{{ auth.sessionExpiresAt() ? (auth.sessionExpiresAt() | date:'medium') : '—' }}</dd></div></dl>
        <button type="button" class="secondary" (click)="logout()">{{ text('Sign out', 'साइन आउट') }}</button>
      </section>
    </div>
  `,
  styles: [`
    .settings{max-width:760px;margin:0 auto}.settings>a{color:var(--muted);text-decoration:none;font-size:.85rem}header{display:flex;align-items:center;gap:1rem;margin:1rem 0}h1{font-size:1.6rem;margin:0}header p{margin:.25rem 0;color:var(--muted)}.avatar{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;background:var(--brand);color:var(--brand-text);font-size:1.3rem;font-weight:700}section,form{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-md);padding:1.2rem;margin-bottom:1rem;box-shadow:var(--shadow-sm)}h2{font-size:1rem;margin:0 0 1rem}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:.8rem}label,dt{color:var(--muted);font-size:.78rem;font-weight:600}select{display:block;width:100%;margin-top:.35rem;padding:.55rem;border:1px solid var(--border);border-radius:5px;background:var(--surface);color:var(--text)}dl{margin:0}dl div{display:grid;grid-template-columns:140px 1fr;padding:.45rem 0;border-bottom:1px solid var(--border)}dd{margin:0}.hint{color:var(--muted);font-size:.8rem}button{margin-top:1rem;border:0;border-radius:5px;background:var(--brand);color:var(--brand-text);padding:.55rem .9rem;cursor:pointer}.secondary{background:transparent;color:var(--text);border:1px solid var(--border)}.saved{color:var(--success);font-size:.85rem;font-weight:600}.form-actions{display:flex;align-items:center;gap:.75rem;margin-top:1rem}.form-actions button{margin-top:0}.wrap{overflow-wrap:anywhere}.back{display:inline-block;padding:.25rem 0;border-radius:4px}.back:hover{color:var(--text)}button{font:inherit;font-weight:600;min-height:2.4rem}select{font:inherit;min-height:2.4rem}select:hover:not(:focus){border-color:color-mix(in srgb,var(--brand) 35%,var(--border))}button:disabled{opacity:.55;cursor:not-allowed}button:not(:disabled):not(.secondary):hover{filter:brightness(1.08)}.secondary:hover{background:color-mix(in srgb,var(--brand) 8%,transparent)}.saved.pending{color:var(--muted);font-weight:500}.form-actions{flex-wrap:wrap}dl div:last-child{border-bottom:0}section>.secondary{margin-top:1rem}@media(max-width:650px){.avatar{width:44px;height:44px;font-size:1.1rem}h1{font-size:1.35rem}.grid{grid-template-columns:1fr}dl div{grid-template-columns:1fr;gap:.2rem}}
  `],
})
export class SettingsComponent {
  readonly auth = inject(AuthService);
  private readonly preferences = inject(PreferencesService);
  readonly user = this.auth.user();
  readonly initial = (this.user?.displayName || this.user?.email || '?').charAt(0).toUpperCase();
  language: AppLanguage = this.preferences.value().language;
  currency: AppCurrency = this.preferences.value().currency;
  theme: AppTheme = this.preferences.value().theme;
  saved = false;

  text(english: string, hindi: string): string { return this.language === 'hi' ? hindi : english; }
  /** True when the form differs from the stored preferences, so Save is only offered when it would do something. */
  dirty(): boolean {
    const current = this.preferences.value();
    return current.language !== this.language || current.currency !== this.currency || current.theme !== this.theme;
  }
  reset(): void {
    const current = this.preferences.value();
    this.language = current.language;
    this.currency = current.currency;
    this.theme = current.theme;
    this.saved = false;
  }
  save(): void {
    if (!this.dirty()) return;
    this.preferences.save({ language: this.language, currency: this.currency, theme: this.theme });
    this.saved = true;
  }
  logout(): void { this.auth.logout().subscribe({ next: () => this.auth.loginRedirect(location.origin) }); }
}