export interface NoteMetadata {
  title: string;
  tags: string[];
  created: string;
  modified: string;
  aliases: string[];
  folder: string;
}

export interface Note {
  path: string;
  name: string;
  content: string;
  metadata: NoteMetadata;
  links: string[];
  backlinks: string[];
}

export interface Folder {
  path: string;
  name: string;
  parent: string | null;
  subfolders: string[];
  notes: string[];
}

export interface Tag {
  name: string;
  count: number;
  notes: string[];
}

export interface SearchResult {
  note: Note;
  score: number;
  matches: SearchMatch[];
}

export interface SearchMatch {
  field: 'title' | 'content' | 'tags';
  value: string;
  indices: [number, number][];
}

export interface SearchOptions {
  query: string;
  type: 'title' | 'content' | 'tags' | 'all';
  limit?: number;
  folder?: string;
  tags?: string[];
}

export interface VaultConfig {
  path: string;
  noteExtensions: string[];
  ignoredFolders: string[];
}

export interface CreateNoteOptions {
  title: string;
  content?: string;
  folder?: string;
  tags?: string[];
  aliases?: string[];
}

export interface UpdateNoteOptions {
  content?: string;
  tags?: string[];
  aliases?: string[];
  title?: string;
}

export interface MoveNoteOptions {
  newFolder: string;
  newName?: string;
}

export interface CreateFolderOptions {
  parentFolder?: string;
}

export interface ListNotesOptions {
  folder?: string;
  recursive?: boolean;
  limit?: number;
  offset?: number;
}
