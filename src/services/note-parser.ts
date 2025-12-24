import matter from 'gray-matter';
import * as path from 'path';
import { Note, NoteMetadata } from '../types/obsidian.ts';

export class NoteParser {
  private linkPattern = /\[\[([^[\]]+)\]\]/g;
  private tagPattern = /#[\w\u4e00-\u9fa5]+/g;

  parse(rawContent: string, filePath: string): Note {
    const parsed = matter(rawContent);
    const content = parsed.content;
    const folder = path.dirname(filePath);
    const name = path.basename(filePath, path.extname(filePath));

    const metadata = this.parseMetadata(parsed.data, folder);
    const links = this.extractLinks(content);
    const title = metadata.title || name;

    return {
      path: filePath,
      name,
      content,
      metadata,
      links,
      backlinks: []
    };
  }

  private parseMetadata(frontmatter: any, folder: string): NoteMetadata {
    return {
      title: frontmatter.title || '',
      tags: this.parseTags(frontmatter.tags),
      created: frontmatter.created || '',
      modified: frontmatter.modified || '',
      aliases: frontmatter.aliases || [],
      folder: folder === '.' ? '' : folder
    };
  }

  private parseTags(tagsInput: any): string[] {
    if (!tagsInput) return [];
    
    if (Array.isArray(tagsInput)) {
      return tagsInput.map(tag => 
        typeof tag === 'string' && tag.startsWith('#') ? tag : `#${tag}`
      );
    }
    
    if (typeof tagsInput === 'string') {
      return tagsInput.split(',').map(t => t.trim()).filter(Boolean);
    }
    
    return [];
  }

  private extractLinks(content: string): string[] {
    const links: string[] = [];
    let match;
    
    while ((match = this.linkPattern.exec(content)) !== null) {
      const linkTarget = match[1].split('|')[0].trim();
      links.push(linkTarget);
    }
    
    return [...new Set(links)];
  }

  extractTags(content: string): string[] {
    const tags: string[] = [];
    let match;
    
    while ((match = this.tagPattern.exec(content)) !== null) {
      tags.push(match[0]);
    }
    
    return [...new Set(tags)];
  }

  extractTagsFromMetadata(frontmatter: any): string[] {
    return this.parseTags(frontmatter.tags);
  }

  createFrontmatter(metadata: Partial<NoteMetadata>, additionalContent?: Record<string, any>): string {
    const frontmatter: Record<string, any> = {
      ...additionalContent
    };

    if (metadata.title) {
      frontmatter.title = metadata.title;
    }

    if (metadata.tags && metadata.tags.length > 0) {
      const cleanTags = metadata.tags.map(tag => 
        typeof tag === 'string' && tag.startsWith('#') ? tag.slice(1) : tag
      );
      frontmatter.tags = cleanTags;
    }

    if (metadata.aliases && metadata.aliases.length > 0) {
      frontmatter.aliases = metadata.aliases;
    }

    const now = new Date().toISOString();
    if (!frontmatter.created) {
      frontmatter.created = now;
    }
    frontmatter.modified = now;

    const yaml = Object.entries(frontmatter)
      .map(([key, value]) => {
        if (Array.isArray(value)) {
          return `${key}:\n${value.map(v => `  - ${v}`).join('\n')}`;
        }
        return `${key}: ${value}`;
      })
      .join('\n');

    return `---\n${yaml}\n---\n`;
  }

  formatNoteContent(content: string, metadata?: Partial<NoteMetadata>): string {
    if (metadata) {
      const frontmatter = this.createFrontmatter(metadata);
      return frontmatter + '\n' + content;
    }
    return content;
  }

  updateMetadata(existingContent: string, newMetadata: Partial<NoteMetadata>): string {
    const parsed = matter(existingContent);
    const updatedFrontmatter = {
      ...parsed.data,
      ...newMetadata,
      modified: new Date().toISOString()
    };

    if (newMetadata.tags) {
      const cleanTags = newMetadata.tags.map(tag => 
        typeof tag === 'string' && tag.startsWith('#') ? tag.slice(1) : tag
      );
      updatedFrontmatter.tags = cleanTags;
    }

    return matter.stringify(parsed.content, updatedFrontmatter);
  }

  getNoteTitle(note: Note): string {
    return note.metadata.title || note.name;
  }

  getPlainTextContent(content: string): string {
    return content
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`]+`/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
      .replace(/```math[\s\S]*?```/g, '')
      .replace(/\$[^$]+\$/g, '')
      .replace(/[\*_]{1,3}([^*_]+)[\*_]{1,3}/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*\d+\.\s+/gm, '')
      .replace(/>\s+/gm, '')
      .replace(/\[\^[^\]]+\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
}
