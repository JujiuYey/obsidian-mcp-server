import * as path from 'path';
import fg from 'fast-glob';
import { VaultConfig, Folder, Note } from '../types/obsidian';

const glob = fg;
import { promises as fsPromises, existsSync } from 'fs';

export class VaultManager {
  private config: VaultConfig;
  private vaultPath: string;

  constructor(vaultPath?: string) {
    this.vaultPath = vaultPath || this.getDefaultVaultPath();
    this.config = {
      path: this.vaultPath,
      noteExtensions: ['.md'],
      ignoredFolders: ['.obsidian', '.trash', 'node_modules']
    };
  }

  private getDefaultVaultPath(): string {
    const defaultPath = path.join(process.env.HOME || '', 'Documents', 'Obsidian Vault');
    return process.env.OBSIDIAN_VAULT_PATH || defaultPath;
  }

  async initialize(): Promise<void> {
    const exists = await this.pathExists(this.vaultPath);
    if (!exists) {
      await fsPromises.mkdir(this.vaultPath, { recursive: true });
    }
  }

  getVaultPath(): string {
    return this.vaultPath;
  }

  async validateVault(): Promise<boolean> {
    return await this.pathExists(this.vaultPath);
  }

  async getAllNotes(): Promise<string[]> {
    const patterns = this.config.noteExtensions.map(ext => `**/*${ext}`);
    const files = await glob(patterns, {
      cwd: this.vaultPath,
      ignore: this.config.ignoredFolders.map(f => `**/${f}/**`)
    });
    return files.sort();
  }

  async getNotePaths(folder?: string): Promise<string[]> {
    const basePath = folder ? path.join(this.vaultPath, folder) : this.vaultPath;
    const patterns = this.config.noteExtensions.map(ext => `**/*${ext}`);
    const files = await glob(patterns, {
      cwd: basePath,
      ignore: this.config.ignoredFolders.map(f => `**/${f}/**`)
    });
    return files.sort();
  }

  async readNoteContent(notePath: string): Promise<string> {
    const fullPath = path.isAbsolute(notePath) 
      ? notePath 
      : path.join(this.vaultPath, notePath);
    
    if (!fullPath.startsWith(this.vaultPath)) {
      throw new Error('Access denied: path outside vault');
    }

    return await fsPromises.readFile(fullPath, { encoding: 'utf-8' });
  }

  async writeNoteContent(notePath: string, content: string): Promise<void> {
    const fullPath = path.isAbsolute(notePath) 
      ? notePath 
      : path.join(this.vaultPath, notePath);
    
    if (!fullPath.startsWith(this.vaultPath)) {
      throw new Error('Access denied: path outside vault');
    }

    await fsPromises.mkdir(path.dirname(fullPath), { recursive: true });
    await fsPromises.writeFile(fullPath, content, 'utf-8');
  }

  async createNote(filePath: string, content: string): Promise<void> {
    const fullPath = path.isAbsolute(filePath)
      ? filePath
      : path.join(this.vaultPath, filePath);
    
    if (!fullPath.startsWith(this.vaultPath)) {
      throw new Error('Access denied: path outside vault');
    }

    await fsPromises.mkdir(path.dirname(fullPath), { recursive: true });
    await fsPromises.writeFile(fullPath, content, 'utf-8');
  }

  async deleteNote(notePath: string): Promise<void> {
    const fullPath = path.isAbsolute(notePath)
      ? notePath
      : path.join(this.vaultPath, notePath);
    
    if (!fullPath.startsWith(this.vaultPath)) {
      throw new Error('Access denied: path outside vault');
    }

    await this.removePath(fullPath);
  }

  async moveNote(fromPath: string, toPath: string): Promise<void> {
    const fullFromPath = path.isAbsolute(fromPath) ? fromPath : path.join(this.vaultPath, fromPath);
    const fullToPath = path.isAbsolute(toPath) ? toPath : path.join(this.vaultPath, toPath);
    
    if (!fullFromPath.startsWith(this.vaultPath) || !fullToPath.startsWith(this.vaultPath)) {
      throw new Error('Access denied: path outside vault');
    }

    await fsPromises.mkdir(path.dirname(fullToPath), { recursive: true });
    await fsPromises.rename(fullFromPath, fullToPath);
  }

  async copyNote(fromPath: string, toPath: string): Promise<void> {
    const fullFromPath = path.isAbsolute(fromPath) ? fromPath : path.join(this.vaultPath, fromPath);
    const fullToPath = path.isAbsolute(toPath) ? toPath : path.join(this.vaultPath, toPath);
    
    if (!fullFromPath.startsWith(this.vaultPath) || !fullToPath.startsWith(this.vaultPath)) {
      throw new Error('Access denied: path outside vault');
    }

    await fsPromises.mkdir(path.dirname(fullToPath), { recursive: true });
    await this.copyFile(fullFromPath, fullToPath);
  }

  private async copyFile(src: string, dest: string): Promise<void> {
    const content = await fsPromises.readFile(src, { encoding: 'utf-8' });
    await fsPromises.writeFile(dest, content, 'utf-8');
  }

  async getAllFolders(): Promise<Folder[]> {
    const folders: Map<string, Folder> = new Map();
    
    const entries = await fsPromises.readdir(this.vaultPath, { withFileTypes: true });
    
    for (const entry of entries) {
      if (entry.isDirectory() && !this.config.ignoredFolders.includes(entry.name)) {
        await this.scanFolder(entry.name, folders);
      }
    }

    return Array.from(folders.values());
  }

  private async scanFolder(folderName: string, folders: Map<string, Folder>): Promise<void> {
    const fullPath = path.join(this.vaultPath, folderName);
    const folder: Folder = {
      path: folderName,
      name: path.basename(folderName),
      parent: null,
      subfolders: [],
      notes: []
    };

    const items = await fsPromises.readdir(fullPath, { withFileTypes: true });
    const subfolders: string[] = [];
    const notes: string[] = [];

    for (const item of items) {
      if (item.isDirectory()) {
        if (!this.config.ignoredFolders.includes(item.name)) {
          subfolders.push(item.name);
          await this.scanFolder(path.join(folderName, item.name), folders);
        }
      } else if (item.isFile() && this.config.noteExtensions.includes(path.extname(item.name))) {
        notes.push(path.join(folderName, item.name));
      }
    }

    folder.subfolders = subfolders;
    folder.notes = notes;
    folders.set(folderName, folder);

    for (const subfolder of subfolders) {
      const subfolderData = folders.get(path.join(folderName, subfolder));
      if (subfolderData) {
        subfolderData.parent = folderName;
      }
    }
  }

  async createFolder(folderPath: string): Promise<void> {
    const fullPath = path.isAbsolute(folderPath)
      ? folderPath
      : path.join(this.vaultPath, folderPath);
    
    if (!fullPath.startsWith(this.vaultPath)) {
      throw new Error('Access denied: path outside vault');
    }

    await fsPromises.mkdir(fullPath, { recursive: true });
  }

  async deleteFolder(folderPath: string): Promise<void> {
    const fullPath = path.isAbsolute(folderPath)
      ? folderPath
      : path.join(this.vaultPath, folderPath);
    
    if (!fullPath.startsWith(this.vaultPath)) {
      throw new Error('Access denied: path outside vault');
    }

    await this.removePath(fullPath);
  }

  private async removePath(filePath: string): Promise<void> {
    const stat = await fsPromises.stat(filePath);
    if (stat.isDirectory()) {
      const entries = await fsPromises.readdir(filePath, { withFileTypes: true });
      for (const entry of entries) {
        const childPath = path.join(filePath, entry.name);
        if (entry.isDirectory()) {
          await this.removePath(childPath);
        } else {
          await fsPromises.unlink(childPath);
        }
      }
      await fsPromises.rmdir(filePath);
    } else {
      await fsPromises.unlink(filePath);
    }
  }

  getRelativePath(absolutePath: string): string {
    if (absolutePath.startsWith(this.vaultPath)) {
      return absolutePath.slice(this.vaultPath.length + 1);
    }
    return absolutePath;
  }

  getAbsolutePath(relativePath: string): string {
    return path.join(this.vaultPath, relativePath);
  }

  noteExists(notePath: string): Promise<boolean> {
    const fullPath = path.isAbsolute(notePath)
      ? notePath
      : path.join(this.vaultPath, notePath);
    return this.pathExists(fullPath);
  }

  folderExists(folderPath: string): Promise<boolean> {
    const fullPath = path.isAbsolute(folderPath)
      ? folderPath
      : path.join(this.vaultPath, folderPath);
    return this.pathExists(fullPath);
  }

  private async pathExists(filePath: string): Promise<boolean> {
    try {
      await fsPromises.access(filePath);
      return true;
    } catch {
      return false;
    }
  }
}
