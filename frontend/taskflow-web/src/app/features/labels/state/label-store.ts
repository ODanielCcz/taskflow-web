import { inject, Injectable } from '@angular/core';
import { MutationState } from '@core/state/requests';
import { LabelWriter } from '../application/labels';
import type { LabelDraft } from '../domain/label';
import { LabelCatalog } from './label-catalog';

@Injectable()
export class LabelStore extends MutationState {
  private readonly api = inject(LabelWriter);
  private readonly catalog = inject(LabelCatalog);

  saveLabel({ name, color }: LabelDraft, id?: string) {
    return this.save(
      () =>
        id ? this.api.updateLabel(id, { name, color }) : this.api.createLabel({ name, color }),
      id ? 'Etiqueta actualizada' : 'Etiqueta creada',
      () => this.catalog.loadLabels(),
    );
  }
}
