import { Component, inject } from '@angular/core';
import { RouterOutlet, RouterLink, RouterLinkActive } from '@angular/router';
import { I18nService } from './core/i18n/i18n.service';
import { AuthService } from './core/services/auth.service';
import { CONFIG_KEYS, RuntimeConfigService } from './core/services/runtime-config.service';
import { GlobalLoaderComponent } from './shared/global-loader.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, GlobalLoaderComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly config = inject(RuntimeConfigService);
  protected readonly keys = CONFIG_KEYS;
  /** Injected at the root so the document title/description and <html lang> follow the language from the first render. */
  protected readonly i18n = inject(I18nService);

  constructor() {
    this.config.load().subscribe();
  }

  /** The brand icon/name are configured centrally; the literal here is only the pre-load fallback. */
  icon(key: string, fallback: string): string {
    return this.config.icon(key, fallback);
  }

  /**
   * With `<base href="/">` a bare `#main-content` href resolves to `/#main-content` and would
   * navigate away from the current route, so move focus to the main landmark in place instead.
   */
  skipToMain(event: Event): void {
    event.preventDefault();
    const main = document.getElementById('main-content');
    main?.focus();
    main?.scrollIntoView();
  }

  logout(): void {
    this.auth.logout().subscribe({ next: () => this.auth.loginRedirect(location.origin) });
  }
}
