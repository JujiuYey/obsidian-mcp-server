import { TagManager } from '../services/tag-manager.js';
import { VaultManager } from '../services/vault-manager.js';
import { NoteParser } from '../services/note-parser.js';
import { Note } from '../types/obsidian.js';

export function createTagTools(tagManager: TagManager, vaultManager: VaultManager, noteParser: NoteParser) {
  const refreshTags = async (): Promise<void> => {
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
    
    tagManager.setNotes(notes);
  };

  return {
    list_tags: {
      name: 'list_tags',
      description: 'List all tags in the vault',
      inputSchema: {
        type: 'object',
        properties: {
          limit: {
            type: 'number',
            description: 'Maximum number of tags to return',
            default: 50
          },
          sort_by_count: {
            type: 'boolean',
            description: 'Sort by usage count',
            default: true
          }
        }
      },
      handler: async ({ limit, sort_by_count }: { limit?: number; sort_by_count?: boolean }) => {
        try {
          await refreshTags();
          let tags = tagManager.getAllTags();
          
          if (!sort_by_count) {
            tags = tags.sort((a, b) => a.name.localeCompare(b.name));
          }
          
          if (limit) {
            tags = tags.slice(0, limit);
          }

          return {
            success: true,
            data: {
              tags: tags.map(t => ({
                name: t.name,
                count: t.count
              })),
              total: tags.length
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to list tags'
          };
        }
      }
    },

    get_notes_by_tag: {
      name: 'get_notes_by_tag',
      description: 'Get all notes with a specific tag',
      inputSchema: {
        type: 'object',
        properties: {
          tag: {
            type: 'string',
            description: 'Tag to search for (with or without #)'
          },
          limit: {
            type: 'number',
            description: 'Maximum number of notes to return',
            default: 50
          }
        },
        required: ['tag']
      },
      handler: async ({ tag, limit }: { tag: string; limit?: number }) => {
        try {
          await refreshTags();
          const notes = tagManager.getNotesByTag(tag);

          const limitedNotes = (limit ? notes.slice(0, limit) : notes).map(n => ({
            path: n.path,
            name: n.name,
            title: noteParser.getNoteTitle(n),
            tags: n.metadata.tags
          }));

          return {
            success: true,
            data: {
              tag,
              notes: limitedNotes,
              total: notes.length
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to get notes by tag'
          };
        }
      }
    },

    add_tag_to_note: {
      name: 'add_tag_to_note',
      description: 'Add a tag to a note',
      inputSchema: {
        type: 'object',
        properties: {
          note_path: {
            type: 'string',
            description: 'Path to the note'
          },
          tag: {
            type: 'string',
            description: 'Tag to add (with or without #)'
          }
        },
        required: ['note_path', 'tag']
      },
      handler: async ({ note_path, tag }: { note_path: string; tag: string }) => {
        try {
          await refreshTags();
          const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
          const success = tagManager.addTagToNote(note_path, cleanTag);

          if (success) {
            const rawContent = await vaultManager.readNoteContent(note_path);
            const note = noteParser.parse(rawContent, note_path);
            const updatedContent = noteParser.updateMetadata(rawContent, { tags: note.metadata.tags });
            await vaultManager.writeNoteContent(note_path, updatedContent);
          }

          return {
            success,
            data: {
              note_path,
              tag: cleanTag
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to add tag'
          };
        }
      }
    },

    remove_tag_from_note: {
      name: 'remove_tag_from_note',
      description: 'Remove a tag from a note',
      inputSchema: {
        type: 'object',
        properties: {
          note_path: {
            type: 'string',
            description: 'Path to the note'
          },
          tag: {
            type: 'string',
            description: 'Tag to remove (with or without #)'
          }
        },
        required: ['note_path', 'tag']
      },
      handler: async ({ note_path, tag }: { note_path: string; tag: string }) => {
        try {
          await refreshTags();
          const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
          const success = tagManager.removeTagFromNote(note_path, cleanTag);

          if (success) {
            const rawContent = await vaultManager.readNoteContent(note_path);
            const note = noteParser.parse(rawContent, note_path);
            const updatedContent = noteParser.updateMetadata(rawContent, { tags: note.metadata.tags });
            await vaultManager.writeNoteContent(note_path, updatedContent);
          }

          return {
            success,
            data: {
              note_path,
              tag: cleanTag
            }
          };
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to remove tag'
          };
        }
      }
    }
  };
}
