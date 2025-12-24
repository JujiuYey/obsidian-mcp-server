import { Note, Tag } from '../types/obsidian.js';

export class TagManager {
  private notes: Map<string, Note> = new Map();
  private tagIndex: Map<string, Set<string>> = new Map();

  setNotes(notes: Note[]): void {
    this.notes.clear();
    this.tagIndex.clear();
    for (const note of notes) {
      this.notes.set(note.path, note);
      this.indexNoteTags(note);
    }
  }

  addNote(note: Note): void {
    this.notes.set(note.path, note);
    this.indexNoteTags(note);
  }

  removeNote(notePath: string): void {
    const note = this.notes.get(notePath);
    if (note) {
      for (const tag of note.metadata.tags) {
        const tagSet = this.tagIndex.get(tag);
        if (tagSet) {
          tagSet.delete(notePath);
          if (tagSet.size === 0) {
            this.tagIndex.delete(tag);
          }
        }
      }
      const contentTags = this.extractTagsFromContent(note.content);
      for (const tag of contentTags) {
        const tagSet = this.tagIndex.get(tag);
        if (tagSet) {
          tagSet.delete(notePath);
          if (tagSet.size === 0) {
            this.tagIndex.delete(tag);
          }
        }
      }
    }
    this.notes.delete(notePath);
  }

  updateNote(note: Note): void {
    this.removeNote(note.path);
    this.addNote(note);
  }

  private indexNoteTags(note: Note): void {
    const tags = new Set([
      ...note.metadata.tags,
      ...this.extractTagsFromContent(note.content)
    ]);

    for (const tag of tags) {
      if (!this.tagIndex.has(tag)) {
        this.tagIndex.set(tag, new Set());
      }
      this.tagIndex.get(tag)!.add(note.path);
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

  getAllTags(): Tag[] {
    const tags: Tag[] = [];
    for (const [name, notePaths] of this.tagIndex) {
      tags.push({
        name,
        count: notePaths.size,
        notes: Array.from(notePaths)
      });
    }
    return tags.sort((a, b) => b.count - a.count);
  }

  getTag(name: string): Tag | null {
    const tagSet = this.tagIndex.get(name);
    if (!tagSet) return null;

    return {
      name,
      count: tagSet.size,
      notes: Array.from(tagSet)
    };
  }

  getNotesByTag(tagName: string): Note[] {
    const cleanTag = tagName.startsWith('#') ? tagName : `#${tagName}`;
    const tagSet = this.tagIndex.get(cleanTag);
    
    if (!tagSet) return [];

    return Array.from(tagSet)
      .map(path => this.notes.get(path))
      .filter((note): note is Note => note !== undefined);
  }

  addTagToNote(notePath: string, tag: string): boolean {
    const note = this.notes.get(notePath);
    if (!note) return false;

    const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
    
    if (note.metadata.tags.includes(cleanTag)) {
      return false;
    }

    note.metadata.tags.push(cleanTag);
    
    if (!this.tagIndex.has(cleanTag)) {
      this.tagIndex.set(cleanTag, new Set());
    }
    this.tagIndex.get(cleanTag)!.add(notePath);
    
    return true;
  }

  removeTagFromNote(notePath: string, tag: string): boolean {
    const note = this.notes.get(notePath);
    if (!note) return false;

    const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
    const index = note.metadata.tags.indexOf(cleanTag);
    
    if (index === -1) {
      return false;
    }

    note.metadata.tags.splice(index, 1);
    
    const tagSet = this.tagIndex.get(cleanTag);
    if (tagSet) {
      tagSet.delete(notePath);
      if (tagSet.size === 0) {
        this.tagIndex.delete(cleanTag);
      }
    }
    
    return true;
  }

  renameTag(oldTag: string, newTag: string): number {
    const cleanOldTag = oldTag.startsWith('#') ? oldTag : `#${oldTag}`;
    const cleanNewTag = newTag.startsWith('#') ? newTag : `#${newTag}`;
    
    const tagSet = this.tagIndex.get(cleanOldTag);
    if (!tagSet) return 0;

    let count = 0;
    for (const notePath of tagSet) {
      const note = this.notes.get(notePath);
      if (note) {
        const tagIndex = note.metadata.tags.indexOf(cleanOldTag);
        if (tagIndex !== -1) {
          note.metadata.tags[tagIndex] = cleanNewTag;
          count++;
        }
      }
    }

    this.tagIndex.delete(cleanOldTag);
    this.tagIndex.set(cleanNewTag, tagSet);
    
    return count;
  }

  searchNotesByTags(tags: string[], matchAll: boolean = false): Note[] {
    const tagSets = tags.map(tag => {
      const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
      return this.tagIndex.get(cleanTag);
    }).filter((set): set is Set<string> => set !== undefined);

    if (tagSets.length === 0) return [];

    let resultSet: Set<string>;
    
    if (matchAll) {
      resultSet = tagSets.reduce((intersection, set) => {
        const newIntersection = new Set<string>();
        for (const item of set) {
          if (intersection.has(item)) {
            newIntersection.add(item);
          }
        }
        return newIntersection;
      }, tagSets[0]);
    } else {
      resultSet = new Set<string>();
      for (const set of tagSets) {
        for (const item of set) {
          resultSet.add(item);
        }
      }
    }

    return Array.from(resultSet)
      .map(path => this.notes.get(path))
      .filter((note): note is Note => note !== undefined);
  }

  getTagCount(): number {
    return this.tagIndex.size;
  }

  getMostUsedTags(limit: number = 20): Tag[] {
    return this.getAllTags().slice(0, limit);
  }

  getTagsInFolder(folderPath: string): Tag[] {
    const tagsInFolder = new Map<string, Set<string>>();
    
    for (const [tag, notePaths] of this.tagIndex) {
      for (const notePath of notePaths) {
        const note = this.notes.get(notePath);
        if (note && note.metadata.folder.startsWith(folderPath)) {
          if (!tagsInFolder.has(tag)) {
            tagsInFolder.set(tag, new Set());
          }
          tagsInFolder.get(tag)!.add(notePath);
        }
      }
    }

    const tags: Tag[] = [];
    for (const [name, notePaths] of tagsInFolder) {
      tags.push({
        name,
        count: notePaths.size,
        notes: Array.from(notePaths)
      });
    }
    
    return tags.sort((a, b) => b.count - a.count);
  }
}
