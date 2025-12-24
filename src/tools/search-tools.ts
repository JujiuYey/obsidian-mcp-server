import { SearchEngine } from '../services/search-engine.js';
import { TagManager } from '../services/tag-manager.js';
import { VaultManager } from '../services/vault-manager.js';
import { NoteParser } from '../services/note-parser.js';
import { Note, SearchOptions } from '../types/obsidian.js';

interface SearchNotesOptions {
  query: string;
  search_type?: 'title' | 'content' | 'tags' | 'all';
  limit?: number;
  folder?: string;
  tags?: string[];
}

export function createSearchTools(
  searchEngine: SearchEngine,
  tagManager: TagManager,
  vaultManager: VaultManager,
  noteParser: NoteParser
) {
  const refreshIndex = async (): Promise<void> => {
    const notePaths = await vaultManager.getAllNotes();
    const notes: Note[] = [];
    
    for (const notePath of notePaths) {
      try {
        const rawContent = await vaultManager.readNoteContent(notePath);
        const note = noteParser.parse(rawContent, notePath);
        notes.push(note);
      } catch {
      }
    }

    searchEngine.bulkAddNotes(notes);
    tagManager.setNotes(notes);
  };

  return {
    search_notes: {
      name: 'search_notes',
      description: 'Search notes with full-text search across all content',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query'
          },
          search_type: {
            type: 'string',
            enum: ['title', 'content', 'tags', 'all'],
            default: 'all',
            description: 'Type of search to perform'
          },
          limit: {
            type: 'number',
            default: 20,
            description: 'Maximum number of results'
          },
          folder: {
            type: 'string',
            description: 'Limit search to specific folder'
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Filter by tags'
          }
        },
        required: ['query']
      },
      handler: async ({ query, search_type, limit, folder, tags }: SearchNotesOptions) => {
        try {
          await refreshIndex();

          const options: SearchOptions = {
            query,
            type: search_type || 'all',
            limit: limit || 20,
            folder,
            tags
          };

          const results = searchEngine.search(options);

          return {
            success: true,
            data: {
              results: results.map(r => ({
                path: r.note.path,
                name: r.note.name,
                title: noteParser.getNoteTitle(r.note),
                score: r.score,
                snippet: getSnippet(r.note.content, query, 150)
              })),
              total: results.length
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Search failed'
          };
        }
      }
    },

    search_by_title: {
      name: 'search_by_title',
      description: 'Search notes by title',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query for note titles'
          },
          limit: {
            type: 'number',
            default: 20,
            description: 'Maximum number of results'
          },
          folder: {
            type: 'string',
            description: 'Limit search to specific folder'
          }
        },
        required: ['query']
      },
      handler: async ({ query, limit, folder }: { query: string; limit?: number; folder?: string }) => {
        try {
          await refreshIndex();
          const results = searchEngine.search({ query, type: 'title', limit: limit || 20, folder });

          return {
            success: true,
            data: {
              results: results.map(r => ({
                path: r.note.path,
                name: r.note.name,
                title: noteParser.getNoteTitle(r.note),
                score: r.score
              })),
              total: results.length
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Search failed'
          };
        }
      }
    },

    search_by_content: {
      name: 'search_by_content',
      description: 'Search notes by content',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query for note content'
          },
          limit: {
            type: 'number',
            default: 20,
            description: 'Maximum number of results'
          },
          folder: {
            type: 'string',
            description: 'Limit search to specific folder'
          }
        },
        required: ['query']
      },
      handler: async ({ query, limit, folder }: { query: string; limit?: number; folder?: string }) => {
        try {
          await refreshIndex();
          const results = searchEngine.search({ query, type: 'content', limit: limit || 20, folder });

          return {
            success: true,
            data: {
              results: results.map(r => ({
                path: r.note.path,
                name: r.note.name,
                title: noteParser.getNoteTitle(r.note),
                score: r.score,
                snippet: getSnippet(r.note.content, query, 150)
              })),
              total: results.length
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Search failed'
          };
        }
      }
    },

    search_by_tag: {
      name: 'search_by_tag',
      description: 'Search notes by tag',
      inputSchema: {
        type: 'object',
        properties: {
          tag: {
            type: 'string',
            description: 'Tag to search for (with or without #)'
          },
          limit: {
            type: 'number',
            default: 50,
            description: 'Maximum number of results'
          },
          folder: {
            type: 'string',
            description: 'Limit search to specific folder'
          }
        },
        required: ['tag']
      },
      handler: async ({ tag, limit, folder }: { tag: string; limit?: number; folder?: string }) => {
        try {
          await refreshIndex();
          const results = searchEngine.search({ query: tag, type: 'tags', limit: limit || 50, folder });

          return {
            success: true,
            data: {
              results: results.map(r => ({
                path: r.note.path,
                name: r.note.name,
                title: noteParser.getNoteTitle(r.note),
                tags: r.note.metadata.tags
              })),
              total: results.length
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Search failed'
          };
        }
      }
    }
  };
}

function getSnippet(content: string, query: string, maxLength: number): string {
  const lowerContent = content.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const index = lowerContent.indexOf(lowerQuery);

  if (index === -1) {
    return content.slice(0, maxLength) + (content.length > maxLength ? '...' : '');
  }

  const start = Math.max(0, index - 50);
  const end = Math.min(content.length, index + query.length + 100);

  let snippet = content.slice(start, end);
  if (start > 0) snippet = '...' + snippet;
  if (end < content.length) snippet = snippet + '...';

  return snippet;
}
