import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { VaultManager } from './services/vault-manager.js';
import { NoteParser } from './services/note-parser.js';
import { SearchEngine } from './services/search-engine.js';
import { TagManager } from './services/tag-manager.js';
import { createNoteTools } from './tools/note-tools.js';
import { createSearchTools } from './tools/search-tools.js';
import { createFolderTools } from './tools/folder-tools.js';
import { createTagTools } from './tools/tag-tools.js';

const vaultManager = new VaultManager();
const noteParser = new NoteParser();
const searchEngine = new SearchEngine();
const tagManager = new TagManager();

const server = new McpServer({
  name: 'obsidian-mcp-server',
  version: '1.0.0'
});

const noteTools = createNoteTools(vaultManager, noteParser);
const searchTools = createSearchTools(searchEngine, tagManager, vaultManager, noteParser);
const folderTools = createFolderTools(vaultManager, noteParser);
const tagTools = createTagTools(tagManager, vaultManager, noteParser);

const allTools = {
  ...noteTools,
  ...searchTools,
  ...folderTools,
  ...tagTools
};

server.tool(
  'read_note',
  'Read the content of a specific note',
  {
    path: z.string().describe('Path to the note file (relative to vault root or absolute)'),
    include_metadata: z.boolean().default(false).describe('Whether to include frontmatter metadata in the output')
  },
  async ({ path, include_metadata }) => {
    try {
      const rawContent = await vaultManager.readNoteContent(path);
      const note = noteParser.parse(rawContent, path);
      
      let content = note.content;
      if (include_metadata) {
        content = noteParser.formatNoteContent(note.content, note.metadata);
      }

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            data: {
              path: note.path,
              name: note.name,
              title: noteParser.getNoteTitle(note),
              content,
              metadata: include_metadata ? note.metadata : undefined,
              links: note.links
            }
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to read note'
          })
        }]
      };
    }
  }
);

server.tool(
  'list_notes',
  'List all notes in the vault',
  {
    folder: z.string().optional().describe('Filter notes by folder (optional)'),
    recursive: z.boolean().default(true).describe('Whether to list notes recursively in subfolders'),
    limit: z.number().default(100).describe('Maximum number of notes to return'),
    offset: z.number().default(0).describe('Number of notes to skip')
  },
  async ({ folder, recursive, limit, offset }) => {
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
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            data: { notes, total, has_more: end < total }
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to list notes'
          })
        }]
      };
    }
  }
);

server.tool(
  'create_note',
  'Create a new note',
  {
    title: z.string().describe('Title of the note'),
    content: z.string().default('').describe('Initial content of the note (optional)'),
    folder: z.string().optional().describe('Folder path where to create the note (optional, defaults to root)'),
    tags: z.array(z.string()).default([]).describe('Tags to add to the note (optional)'),
    aliases: z.array(z.string()).default([]).describe('Aliases for the note (optional)')
  },
  async ({ title, content, folder, tags, aliases }) => {
    try {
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
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            data: { path: filePath, name: fileName.replace('.md', ''), title }
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to create note'
          })
        }]
      };
    }
  }
);

server.tool(
  'update_note',
  'Update the content or metadata of a note',
  {
    path: z.string().describe('Path to the note file'),
    content: z.string().optional().describe('New content to replace (optional)'),
    tags: z.array(z.string()).optional().describe('New tags (optional, replaces existing)'),
    aliases: z.array(z.string()).optional().describe('New aliases (optional, replaces existing)'),
    title: z.string().optional().describe('New title (optional, updates frontmatter)'),
    append: z.boolean().default(false).describe('Whether to append content instead of replacing')
  },
  async ({ path, content, tags, aliases, title, append }) => {
    try {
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
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: { path } }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to update note'
          })
        }]
      };
    }
  }
);

server.tool(
  'delete_note',
  'Delete a note',
  {
    path: z.string().describe('Path to the note file to delete')
  },
  async ({ path }) => {
    try {
      await vaultManager.deleteNote(path);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: { path } }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to delete note'
          })
        }]
      };
    }
  }
);

server.tool(
  'search_notes',
  'Search for notes using full-text search',
  {
    query: z.string().describe('Search query'),
    folder: z.string().optional().describe('Limit search to a specific folder'),
    limit: z.number().default(50).describe('Maximum number of results')
  },
  async ({ query, folder, limit }) => {
    try {
      const results = searchEngine.search({ query, type: 'all', folder, limit });
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: results }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to search notes'
          })
        }]
      };
    }
  }
);

server.tool(
  'search_by_tag',
  'Find notes that have a specific tag',
  {
    tag: z.string().describe('Tag to search for'),
    folder: z.string().optional().describe('Limit search to a specific folder')
  },
  async ({ tag }) => {
    try {
      const results = tagManager.getNotesByTag(tag);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: { tag, notes: results } }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to search by tag'
          })
        }]
      };
    }
  }
);

server.tool(
  'list_tags',
  'List all tags in the vault',
  {
    folder: z.string().optional().describe('Limit to a specific folder')
  },
  async () => {
    try {
      const tags = tagManager.getAllTags();
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: { tags } }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to list tags'
          })
        }]
      };
    }
  }
);

server.tool(
  'list_folders',
  'List all folders in the vault',
  {
    path: z.string().optional().describe('Path to list subfolders from (optional, defaults to root)')
  },
  async () => {
    try {
      const folders = await vaultManager.getAllFolders();
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: { folders } }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to list folders'
          })
        }]
      };
    }
  }
);

server.tool(
  'create_folder',
  'Create a new folder',
  {
    path: z.string().describe('Path of the new folder to create')
  },
  async ({ path }) => {
    try {
      await vaultManager.createFolder(path);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: { path } }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to create folder'
          })
        }]
      };
    }
  }
);

server.tool(
  'delete_folder',
  'Delete an empty folder',
  {
    path: z.string().describe('Path to the folder to delete')
  },
  async ({ path }) => {
    try {
      await vaultManager.deleteFolder(path);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: { path } }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to delete folder'
          })
        }]
      };
    }
  }
);

server.tool(
  'get_tag_notes',
  'Get all notes that contain a specific tag',
  {
    tag: z.string().describe('Tag to search for')
  },
  async ({ tag }) => {
    try {
      const notes = await tagManager.getNotesByTag(tag);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: { tag, notes } }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to get tag notes'
          })
        }]
      };
    }
  }
);

server.tool(
  'add_tag',
  'Add a tag to a note',
  {
    path: z.string().describe('Path to the note'),
    tag: z.string().describe('Tag to add')
  },
  async ({ path, tag }) => {
    try {
      await tagManager.addTagToNote(path, tag);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: { path, tag } }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to add tag'
          })
        }]
      };
    }
  }
);

server.tool(
  'remove_tag',
  'Remove a tag from a note',
  {
    path: z.string().describe('Path to the note'),
    tag: z.string().describe('Tag to remove')
  },
  async ({ path, tag }) => {
    try {
      await tagManager.removeTagFromNote(path, tag);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, data: { path, tag } }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : 'Failed to remove tag'
          })
        }]
      };
    }
  }
);

server.resource(
  'notes',
  'obsidian://notes',
  { description: 'List all notes in the Obsidian vault' },
  async () => {
    try {
      const notePaths = await vaultManager.getAllNotes();
      return {
        contents: notePaths.map(path => ({
          uri: `obsidian://${path}`,
          text: path,
          mimeType: 'text/markdown'
        }))
      };
    } catch {
      return { contents: [] };
    }
  }
);

async function main() {
  try {
    await vaultManager.initialize();

    const vaultPath = vaultManager.getVaultPath();
    console.error(`Obsidian Vault Path: ${vaultPath}`);

    const isValid = await vaultManager.validateVault();
    if (!isValid) {
      console.error(`Warning: Vault path does not exist: ${vaultPath}`);
    }

    const transport = new StdioServerTransport();
    await server.connect(transport);

    console.error('Obsidian MCP Server running on stdio');
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

main();
