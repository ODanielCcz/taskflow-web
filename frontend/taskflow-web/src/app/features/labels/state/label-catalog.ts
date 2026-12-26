import { computed, inject, Injectable } from '@angular/core';
import { Session } from '@core/session';
import { LatestQuery } from '@core/state/requests';
import { LabelReader } from '../application/labels';
import { Label, LabelIndex } from '../domain/label';

@Injectable()
export class LabelCatalog {
  private readonly api = inject(LabelReader);
  private readonly profile = inject(Session).profile;
  private readonly labelList = new LatestQuery<Label[]>();
  readonly catalogError = this.labelList.error;
  readonly loading = this.labelList.loading;
  readonly labels = computed(() => this.labelList.data() ?? []);
  readonly index = computed(() => new LabelIndex(this.labels()));
  readonly labelsForFilter = computed(() =>
    [...new Set(this.labels().map((label) => label.name))].sort((a, b) => a.localeCompare(b, 'es')),
  );

  loadLabels(keepPrevious = false) {
    return this.labelList.load(async () => {
      const labels = await this.api.labels();
      const owner = this.profile()?.id;
      return labels.map((label) => ({ ...label, mine: label.ownerId === owner }));
    }, keepPrevious);
  }
}
