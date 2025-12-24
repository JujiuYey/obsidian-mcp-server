import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, ListResourcesRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js';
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

const server = new Server({
  name: 'obsidian-mcp-server',
  version: '1.0.0'
}, {
  capabilities: {
    tools: {},
    resources: {}
  }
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
} as Record<string, { name: string; description: string; inputSchema: any; handler: (args: any) => Promise<any> }>;

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: Object.values(allTools).map(tool => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema
    }))
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request: { params: { name: string; arguments?: Record<string, any> } }) => {
  const { name, arguments: args } = request.params;
  const tool = allTools[name];

  if (!tool) {
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ success: false, error: `Unknown tool: ${name}` })
      }]
    };
  }

  try {
    const result = await tool.handler(args || {});
    return {
      content: [{
        type: 'text',
        text: JSON.stringify(result, null, 2)
      }]
    };
  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ success: false, error: error instanceof Error ? error.message : String(error) })
      }]
    };
  }
});

server.setRequestHandler(ListResourcesRequestSchema, async () => {
  try {
    const notePaths = await vaultManager.getAllNotes();
    const resources = notePaths.map(path => ({
      uri: `obsidian://${path}`,
      name: path,
      mimeType: 'text/markdown',
      description: `Obsidian note: ${path}`
    }));
    return { resources };
  } catch {
    return { resources: [] };
  }
});

server.setRequestHandler(ReadResourceRequestSchema, async (request: { params: { uri: string } }) => {
  const { uri } = request.params;
  const path = uri.replace('obsidian://', '');

  try {
    const content = await vaultManager.readNoteContent(path);
    return {
      contents: [{
        uri,
        mimeType: 'text/markdown',
        text: content
      }]
    };
  } catch (error) {
    return {
      contents: [{
        uri,
        mimeType: 'text/markdown',
        text: ''
      }]
    };
  }
});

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
