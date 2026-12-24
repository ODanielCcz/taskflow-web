import { LabelReader } from './application/labels';
import { HttpLabelReader } from './infrastructure/http-label-reader';
import { LabelCatalog } from './state/label-catalog';

export const labelCatalogProviders = [
  LabelCatalog,
  { provide: LabelReader, useClass: HttpLabelReader },
];
