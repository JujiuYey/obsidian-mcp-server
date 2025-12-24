import Fuse from 'fuse.js';
import { Note, SearchResult, SearchOptions, SearchMatch } from '../types/obsidian.js';

interface FuseSearchResult {
  item: Note;
  score?: number;
  matches?: Array<{ value: string; key: string; indices: number[][] }>;
}

export class SearchEngine {
  private notes: Map<string, Note> = new Map();
  private titleIndex: Fuse<Note> | null = null;
  private contentIndex: Fuse<Note> | null = null;
  private tagIndex: Map<string, Set<string>> = new Map();

  addNote(note: Note): void {
    this.notes.set(note.path, note);
    this.rebuildIndex();
  }

  removeNote(notePath: string): void {
    this.notes.delete(notePath);
    this.rebuildIndex();
  }

  updateNote(note: Note): void {
    this.notes.set(note.path, note);
    this.rebuildIndex();
  }

  bulkAddNotes(notes: Note[]): void {
    for (const note of notes) {
      this.notes.set(note.path, note);
    }
    this.rebuildIndex();
  }

  clear(): void {
    this.notes.clear();
    this.titleIndex = null;
    this.contentIndex = null;
    this.tagIndex.clear();
  }

  private rebuildIndex(): void {
    const notesArray = Array.from(this.notes.values());

    this.titleIndex = new Fuse(notesArray, {
      keys: [{ name: 'metadata.title', weight: 2 }, { name: 'name', weight: 1 }],
      threshold: 0.4,
      includeScore: true,
      includeMatches: true
    });

    this.contentIndex = new Fuse(notesArray, {
      keys: [{ name: 'content', weight: 1 }, { name: 'metadata.title', weight: 0.5 }],
      threshold: 0.3,
      includeScore: true,
      includeMatches: true,
      minMatchCharLength: 2
    });

    this.tagIndex.clear();
    for (const note of notesArray) {
      const allTags = [
        ...note.metadata.tags,
        ...this.extractTagsFromContent(note.content)
      ];
      for (const tag of allTags) {
        const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
        if (!this.tagIndex.has(cleanTag)) {
          this.tagIndex.set(cleanTag, new Set());
        }
        this.tagIndex.get(cleanTag)!.add(note.path);
      }
    }
  }

  private extractTagsFromContent(content: string): string[] {
    const tagPattern = /#[\w\u4e00-\u9fa5]+/g;
    const tags: string[] = [];
    let match;
    while ((match = tagPattern.exec(content)) !== null) {
      tags.push(match[0]);
    }
    return tags;
  }

  search(options: SearchOptions): SearchResult[] {
    const { query, type, limit = 20, folder, tags } = options;
    let results: SearchResult[] = [];

    switch (type) {
      case 'title':
        results = this.searchByTitle(query, folder);
        break;
      case 'content':
        results = this.searchByContent(query, folder);
        break;
      case 'tags':
        results = this.searchByTags(query, folder);
        break;
      case 'all':
      default:
        results = this.searchAll(query, folder);
        break;
    }

    if (tags && tags.length > 0) {
      results = this.filterByTags(results, tags);
    }

    const limitedResults = results.slice(0, limit);
    return this.deduplicateResults(limitedResults);
  }

  searchByTitle(query: string, folder?: string): SearchResult[] {
    if (!this.titleIndex) return [];

    const results = this.titleIndex.search(query) as unknown as FuseSearchResult[];
    return this.processFuseResults(results, 'title', folder);
  }

  searchByContent(query: string, folder?: string): SearchResult[] {
    if (!this.contentIndex) return [];

    const results = this.contentIndex.search(query) as unknown as FuseSearchResult[];
    return this.processFuseResults(results, 'content', folder);
  }

  searchByTags(tag: string, folder?: string): SearchResult[] {
    const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
    const notePaths = this.tagIndex.get(cleanTag);

    if (!notePaths) return [];

    const results: SearchResult[] = [];
    for (const path of notePaths) {
      const note = this.notes.get(path);
      if (note && this.matchFolder(note, folder)) {
        results.push({
          note,
          score: 1,
          matches: [{ field: 'tags', value: cleanTag, indices: [] }]
        });
      }
    }

    return results;
  }

  searchAll(query: string, folder?: string): SearchResult[] {
    const titleResults = this.searchByTitle(query, folder);
    const contentResults = this.searchByContent(query, folder);

    const combined = new Map<string, SearchResult>();
    
    for (const result of titleResults) {
      const existing = combined.get(result.note.path);
      if (!existing || result.score < existing.score) {
        combined.set(result.note.path, result);
      }
    }

    for (const result of contentResults) {
      const existing = combined.get(result.note.path);
      if (!existing || result.score < existing.score) {
        combined.set(result.note.path, result);
      }
    }

    return Array.from(combined.values()).sort((a, b) => a.score - b.score);
  }

  private processFuseResults(
    fuseResults: FuseSearchResult[],
    field: 'title' | 'content',
    folder?: string
  ): SearchResult[] {
    const results: SearchResult[] = [];

    for (const result of fuseResults) {
      const note = result.item;
      if (this.matchFolder(note, folder)) {
        const matches: SearchMatch[] = result.matches
          ? result.matches.map(m => ({
              field,
              value: m.value || '',
              indices: m.indices as [number, number][]
            }))
          : [];

        results.push({
          note,
          score: result.score ?? 1,
          matches
        });
      }
    }

    return results;
  }

  private matchFolder(note: Note, folder?: string): boolean {
    if (!folder) return true;
    return note.metadata.folder === folder || note.metadata.folder.startsWith(folder + '/');
  }

  private filterByTags(results: SearchResult[], tags: string[]): SearchResult[] {
    return results.filter(result => {
      const noteTags = result.note.metadata.tags;
      const contentTags = this.extractTagsFromContent(result.note.content);
      const allTags = [...noteTags, ...contentTags];

      return tags.every(tag => {
        const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
        return allTags.some(t => t.toLowerCase() === cleanTag.toLowerCase());
      });
    });
  }

  private deduplicateResults(results: SearchResult[]): SearchResult[] {
    const seen = new Map<string, SearchResult>();
    
    for (const result of results) {
      const existing = seen.get(result.note.path);
      if (!existing || result.score < existing.score) {
        seen.set(result.note.path, result);
      }
    }

    return Array.from(seen.values()).sort((a, b) => a.score - b.score);
  }

  getAllTags(): string[] {
    return Array.from(this.tagIndex.keys()).sort();
  }

  getNotesByTag(tag: string): Note[] {
    const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
    const notePaths = this.tagIndex.get(cleanTag);
    
    if (!notePaths) return [];

    return Array.from(notePaths)
      .map(path => this.notes.get(path))
      .filter((note): note is Note => note !== undefined);
  }

  getNoteCount(): number {
    return this.notes.size;
  }

  getNotesInFolder(folder: string): Note[] {
    return Array.from(this.notes.values()).filter(
      note => note.metadata.folder === folder || 
              note.metadata.folder.startsWith(folder + '/')
    );
  }
}
