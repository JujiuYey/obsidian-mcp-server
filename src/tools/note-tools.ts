import { VaultManager } from '../services/vault-manager.js';
import { NoteParser } from '../services/note-parser.js';
import { Note, CreateNoteOptions, UpdateNoteOptions } from '../types/obsidian.js';

export function createNoteTools(vaultManager: VaultManager, noteParser: NoteParser) {
  return {
    read_note: {
      name: 'read_note',
      description: 'Read the content of a specific note',
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to the note file (relative to vault root or absolute)'
          },
          include_metadata: {
            type: 'boolean',
            description: 'Whether to include frontmatter metadata in the output',
            default: false
          }
        },
        required: ['path']
      },
      handler: async ({ path, include_metadata }: { path: string; include_metadata?: boolean }) => {
        try {
          const rawContent = await vaultManager.readNoteContent(path);
          const note = noteParser.parse(rawContent, path);
          
          let content = note.content;
          if (include_metadata) {
            content = noteParser.formatNoteContent(note.content, note.metadata);
          }

          return {
            success: true,
            data: {
              path: note.path,
              name: note.name,
              title: noteParser.getNoteTitle(note),
              content,
              metadata: include_metadata ? note.metadata : undefined,
              links: note.links
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to read note'
          };
        }
      }
    },

    list_notes: {
      name: 'list_notes',
      description: 'List all notes in the vault',
      inputSchema: {
        type: 'object',
        properties: {
          folder: {
            type: 'string',
            description: 'Filter notes by folder (optional)'
          },
          recursive: {
            type: 'boolean',
            description: 'Whether to list notes recursively in subfolders',
            default: true
          },
          limit: {
            type: 'number',
            description: 'Maximum number of notes to return',
            default: 100
          },
          offset: {
            type: 'number',
            description: 'Number of notes to skip',
            default: 0
          }
        }
      },
      handler: async ({ folder, recursive, limit, offset }: { folder?: string; recursive?: boolean; limit?: number; offset?: number }) => {
        try {
          const notePaths = await vaultManager.getNotePaths(folder);
          const total = notePaths.length;
          const start = offset || 0;
          const end = start + (limit || 100);
          const paginatedPaths = notePaths.slice(start, end);

          const notes: Array<{ path: string; name: string; title?: string; metadata?: ReturnType<typeof noteParser.parse>['metadata']; links?: ReturnType<typeof noteParser.parse>['links'] }> = [];
          for (const notePath of paginatedPaths) {
            const rawContent = await vaultManager.readNoteContent(notePath);
            const note = noteParser.parse(rawContent, notePath);
            notes.push({
              path: note.path,
              name: note.name,
              title: noteParser.getNoteTitle(note),
              metadata: note.metadata,
              links: note.links
            });
          }

          return {
            success: true,
            data: {
              notes,
              total,
              has_more: end < total
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to list notes'
          };
        }
      }
    },

    create_note: {
      name: 'create_note',
      description: 'Create a new note',
      inputSchema: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'Title of the note'
          },
          content: {
            type: 'string',
            description: 'Initial content of the note (optional)'
          },
          folder: {
            type: 'string',
            description: 'Folder path where to create the note (optional, defaults to root)'
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Tags to add to the note (optional)'
          },
          aliases: {
            type: 'array',
            items: { type: 'string' },
            description: 'Aliases for the note (optional)'
          }
        },
        required: ['title']
      },
      handler: async (options: CreateNoteOptions) => {
        try {
          const { title, content = '', folder, tags, aliases } = options;
          
          const fileName = title.replace(/[<>:"/\\|?*]/g, '') + '.md';
          const folderPath = folder || '';
          const filePath = folderPath ? `${folderPath}/${fileName}` : fileName;

          const metadata = {
            title,
            tags: tags || [],
            aliases: aliases || []
          };

          const fullContent = noteParser.formatNoteContent(content, metadata);
          
          await vaultManager.createNote(filePath, fullContent);

          return {
            success: true,
            data: {
              path: filePath,
              name: fileName.replace('.md', ''),
              title
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to create note'
          };
        }
      }
    },

    update_note: {
      name: 'update_note',
      description: 'Update the content or metadata of a note',
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to the note file'
          },
          content: {
            type: 'string',
            description: 'New content to replace (optional)'
          },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'New tags (optional, replaces existing)'
          },
          aliases: {
            type: 'array',
            items: { type: 'string' },
            description: 'New aliases (optional, replaces existing)'
          },
          title: {
            type: 'string',
            description: 'New title (optional, updates frontmatter)'
          },
          append: {
            type: 'boolean',
            description: 'Whether to append content instead of replacing',
            default: false
          }
        },
        required: ['path']
      },
      handler: async (options: UpdateNoteOptions & { path: string; append?: boolean }) => {
        try {
          const { path, content, tags, aliases, title, append } = options;
          
          const rawContent = await vaultManager.readNoteContent(path);
          let newContent: string;

          if (append && content) {
            newContent = rawContent + '\n\n' + content;
          } else if (content) {
            newContent = content;
          } else {
            newContent = rawContent;
          }

          if (tags || aliases || title) {
            const note = noteParser.parse(rawContent, path);
            const updatedMetadata = {
              ...note.metadata,
              tags: tags || note.metadata.tags,
              aliases: aliases || note.metadata.aliases,
              title: title || note.metadata.title
            };
            newContent = noteParser.updateMetadata(newContent, updatedMetadata);
          }

          await vaultManager.writeNoteContent(path, newContent);

          return {
            success: true,
            data: { path }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to update note'
          };
        }
      }
    },

    delete_note: {
      name: 'delete_note',
      description: 'Delete a note',
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to the note file to delete'
          }
        },
        required: ['path']
      },
      handler: async ({ path }: { path: string }) => {
        try {
          await vaultManager.deleteNote(path);
          return {
            success: true,
            data: { path }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to delete note'
          };
        }
      }
    }
  };
}
