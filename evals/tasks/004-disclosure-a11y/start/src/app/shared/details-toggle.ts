import { Component, signal } from '@angular/core';

@Component({
  selector: 'app-details-toggle',
  template: `
    <div role="button" tabindex="0" (click)="toggle()" (keydown.enter)="toggle()">Ver detalhes</div>
    @if (open()) {
      <section aria-label="Detalhes">
        <ng-content />
      </section>
    }
  `,
})
export class DetailsToggle {
  protected readonly open = signal(false);

  protected toggle(): void {
    this.open.update((open) => !open);
  }
}
