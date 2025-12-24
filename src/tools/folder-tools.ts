import { VaultManager } from '../services/vault-manager.ts';
import { NoteParser } from '../services/note-parser.ts';
import { Folder } from '../types/obsidian.ts';

export function createFolderTools(vaultManager: VaultManager, noteParser: NoteParser) {
  return {
    list_folders: {
      name: 'list_folders',
      description: 'List all folders in the vault',
      inputSchema: {
        type: 'object',
        properties: {
          root: {
            type: 'boolean',
            description: 'Only list root-level folders',
            default: false
          }
        }
      },
      handler: async ({ root }: { root?: boolean }) => {
        try {
          const folders = await vaultManager.getAllFolders();
          
          if (root) {
            const rootFolders = folders.filter(f => f.parent === null);
            return {
              success: true,
              data: { folders: rootFolders }
            };
          }

          return {
            success: true,
            data: { folders }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to list folders'
          };
        }
      }
    },

    create_folder: {
      name: 'create_folder',
      description: 'Create a new folder',
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path for the new folder'
          }
        },
        required: ['path']
      },
      handler: async ({ path }: { path: string }) => {
        try {
          await vaultManager.createFolder(path);
          return {
            success: true,
            data: { path }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to create folder'
          };
        }
      }
    },

    get_folder_notes: {
      name: 'get_folder_notes',
      description: 'Get all notes in a specific folder',
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to the folder'
          },
          recursive: {
            type: 'boolean',
            description: 'Include notes in subfolders',
            default: false
          },
          limit: {
            type: 'number',
            description: 'Maximum number of notes to return',
            default: 100
          }
        },
        required: ['path']
      },
      handler: async ({ path, recursive, limit }: { path: string; recursive?: boolean; limit?: number }) => {
        try {
          const notePaths = await vaultManager.getNotePaths(path);
          const total = notePaths.length;
          const paginatedPaths = notePaths.slice(0, limit || 100);

          const notes: any[] = [];
          for (const notePath of paginatedPaths) {
            try {
              const rawContent = await vaultManager.readNoteContent(notePath);
              const note = noteParser.parse(rawContent, notePath);
              notes.push({
                path: note.path,
                name: note.name,
                title: noteParser.getNoteTitle(note),
                metadata: note.metadata
              });
            } catch {
            }
          }

          return {
            success: true,
            data: {
              folder: path,
              notes,
              total,
              has_more: total > (limit || 100)
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to get folder notes'
          };
        }
      }
    },

    move_note: {
      name: 'move_note',
      description: 'Move a note to a different folder',
      inputSchema: {
        type: 'object',
        properties: {
          from_path: {
            type: 'string',
            description: 'Current path of the note'
          },
          to_path: {
            type: 'string',
            description: 'New path (folder or full path with new name)'
          }
        },
        required: ['from_path', 'to_path']
      },
      handler: async ({ from_path, to_path }: { from_path: string; to_path: string }) => {
        try {
          await vaultManager.moveNote(from_path, to_path);
          return {
            success: true,
            data: { from_path, to_path }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to move note'
          };
        }
      }
    },

    delete_folder: {
      name: 'delete_folder',
      description: 'Delete a folder and all its contents',
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to the folder to delete'
          },
          recursive: {
            type: 'boolean',
            description: 'Delete contents recursively (required if folder is not empty)',
            default: true
          }
        },
        required: ['path']
      },
      handler: async ({ path, recursive }: { path: string; recursive?: boolean }) => {
        try {
          if (recursive === false) {
            const notes = await vaultManager.getNotePaths(path);
            if (notes.length > 0) {
              return {
                success: false,
                error: 'Folder is not empty. Use recursive: true to delete anyway.'
              };
            }
          }
          
          await vaultManager.deleteFolder(path);
          return {
            success: true,
            data: { path }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to delete folder'
          };
        }
      }
    }
  };
}
