import { LabelWriter } from './application/labels';
import { labelCatalogProviders } from './catalog-providers';
import { HttpLabelWriter } from './infrastructure/http-label-writer';
import { LabelStore } from './state/label-store';

export const labelProviders = [
  ...labelCatalogProviders,
  LabelStore,
  { provide: LabelWriter, useClass: HttpLabelWriter },
];
