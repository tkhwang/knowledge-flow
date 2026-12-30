export interface ExistingNotes {
  itemIds: Set<string>;
  urlKeys: Set<string>;
}

/** Where notes go. */
export interface NoteSink {
  /** Item IDs, read from the given property, and links of the notes already there, wherever they were moved to. */
  findExisting(idProperty: string): Promise<ExistingNotes>;
  readTemplate(): Promise<string>;
  /** Creates a new note and never overwrites one. */
  createNote(fileName: string, content: string): Promise<void>;
}

export interface Paper {
  url: string;
  title: string;
  author: string;
}

/** An app that gets the saved PDF of each paper. */
export interface PaperSink {
  /** Recorded in the saved queue, so it must not change. */
  id: string;
  /** What a delivery is called in messages, as in "1 added to Calibre". */
  done: string;
  /** Rejects when the app cannot take the paper now; it is tried again at the next run. */
  deliver(paper: Paper, pdfPath: string): Promise<void>;
}
