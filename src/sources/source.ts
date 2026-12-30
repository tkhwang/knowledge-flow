/** Something the user saved: text that may hold links. */
export interface SourceItem {
  /** Stays the same across runs, and is unique within the source. */
  id: string;
  content: string;
  description: string;
}

/** Where links come from. Sources are only ever read. */
export interface Source {
  /** Shown in notes, as in "## Todoist memo". */
  name: string;
  /** The note property that holds an item's ID. */
  idProperty: string;
  fetchItems(): Promise<SourceItem[]>;
}
