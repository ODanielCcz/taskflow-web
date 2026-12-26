export interface LabelDraft {
  name: string;
  color: string;
}

export interface CatalogLabel extends LabelDraft {
  id: string;
  ownerId: string;
}

export interface Label extends CatalogLabel {
  mine: boolean;
}

/** The same tag name can have a different color in each owner's catalog. */
export class LabelIndex {
  private readonly owners = new Map<string, Map<string, Label>>();
  private readonly empty = new Map<string, Label>();
  private personal?: string;

  constructor(labels: readonly Label[]) {
    for (const label of labels) {
      let catalog = this.owners.get(label.ownerId);
      if (!catalog) {
        catalog = new Map();
        this.owners.set(label.ownerId, catalog);
      }
      catalog.set(label.name, label);
      if (label.mine) this.personal = label.ownerId;
    }
  }

  forOwner(ownerId?: string | null): ReadonlyMap<string, Label> {
    const key = ownerId ?? this.personal;
    return key ? (this.owners.get(key) ?? this.empty) : this.empty;
  }
}
