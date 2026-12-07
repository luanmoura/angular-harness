import { Component, signal } from '@angular/core';

@Component({
  selector: 'app-details-toggle',
  template: `
    <button type="button" [attr.aria-expanded]="open()" (click)="toggle()">Ver detalhes</button>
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
