#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import fsSync from 'node:fs';

const execFileAsync = promisify(execFile);

// Enrichir le PATH pour les lancements depuis une app GUI (Claude Desktop sur macOS)
const extraPaths = [
  '/opt/homebrew/bin',
  '/opt/homebrew/opt/node@22/bin',
  '/usr/local/bin',
  path.join(os.homedir(), '.local', 'bin'),
  path.dirname(process.execPath),
];
for (const pyVer of ['3.13', '3.12', '3.11', '3.10']) {
  const pyBin = path.join(os.homedir(), 'Library', 'Python', pyVer, 'bin');
  if (fsSync.existsSync(pyBin)) extraPaths.push(pyBin);
}
process.env.PATH = [...new Set([...extraPaths, ...(process.env.PATH || '').split(path.delimiter)])]
  .filter(Boolean)
  .join(path.delimiter);

const STUDIO_DIR = path.resolve(
  process.env.STUDIO_DIR || path.join(os.homedir(), 'studio-video')
);
const FOLDERS = {
  raw: path.join(STUDIO_DIR, 'vidéos brutes'),
  refs: path.join(STUDIO_DIR, 'références de style'),
  export: path.join(STUDIO_DIR, 'export'),
};

async function ensureStudioFolders() {
  await Promise.all(
    Object.values(FOLDERS).map((dir) => fs.mkdir(dir, { recursive: true }))
  );
}

function resolveInsideStudio(relativeOrAbsPath, defaultBase = FOLDERS.raw) {
  const candidate = path.isAbsolute(relativeOrAbsPath)
    ? path.resolve(relativeOrAbsPath)
    : path.resolve(defaultBase, relativeOrAbsPath);
  const rel = path.relative(STUDIO_DIR, candidate);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Chemin interdit hors de ${STUDIO_DIR} : ${relativeOrAbsPath}`);
  }
  return candidate;
}

function safeOutputName(name, ext) {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.endsWith(ext) ? base : `${base}${ext}`;
}

async function runTool(cmd, args, opts = {}) {
  const { stdout, stderr } = await execFileAsync(cmd, args, {
    maxBuffer: 20 * 1024 * 1024,
    timeout: opts.timeout || 10 * 60 * 1000,
    cwd: opts.cwd || STUDIO_DIR,
  });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

const server = new McpServer({
  name: 'studio-video',
  version: '1.0.0',
});

server.tool(
  'list_studio_files',
  'Liste les fichiers présents dans les dossiers du studio vidéo (vidéos brutes, références de style, export).',
  {},
  async () => {
    await ensureStudioFolders();
    const result = {};
    for (const [key, dir] of Object.entries(FOLDERS)) {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const files = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        const stat = await fs.stat(full);
        files.push({
          name: entry.name,
          type: entry.isDirectory() ? 'dir' : 'file',
          sizeBytes: stat.size,
          path: full,
        });
      }
      result[key] = { folder: dir, files };
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  'cut_video',
  'Découpe un extrait vidéo avec FFmpeg entre start et end et enregistre le résultat dans export/.',
  {
    input: z.string().describe('Nom de fichier dans vidéos brutes/ ou chemin dans studio-video.'),
    start: z.string().describe('Timecode de début (ex: 00:00:05 ou 5).'),
    end: z.string().describe('Timecode de fin (ex: 00:00:20 ou 20).'),
    outputName: z.string().describe('Nom du fichier exporté (ex: extrait.mp4).'),
    reencode: z.boolean().optional().default(false).describe('Ré-encoder (plus précis) ou copie rapide (-c copy).'),
  },
  async ({ input, start, end, outputName, reencode }) => {
    await ensureStudioFolders();
    const inPath = resolveInsideStudio(input, FOLDERS.raw);
    const outPath = path.join(FOLDERS.export, safeOutputName(outputName, '.mp4'));
    const args = ['-y', '-ss', start, '-to', end, '-i', inPath];
    if (reencode) {
      args.push('-c:v', 'libx264', '-c:a', 'aac', outPath);
    } else {
      args.push('-c', 'copy', outPath);
    }
    await runTool('ffmpeg', args);
    return {
      content: [{ type: 'text', text: `Extrait créé : ${outPath}` }],
    };
  }
);

server.tool(
  'merge_audio_and_subtitles',
  'Assemble une vidéo avec une piste audio (voix off) et/ou des sous-titres .srt dans export/.',
  {
    videoInput: z.string().describe('Chemin ou nom du fichier vidéo (dans export/ ou studio-video).'),
    audioInput: z.string().optional().describe('Chemin ou nom de la piste audio (ex: voix.mp3 dans export/).'),
    subtitlesInput: z.string().optional().describe('Chemin ou nom du fichier .srt (dans export/).'),
    outputName: z.string().describe('Nom du fichier final (ex: video-finale.mp4).'),
  },
  async ({ videoInput, audioInput, subtitlesInput, outputName }) => {
    await ensureStudioFolders();
    const vPath = resolveInsideStudio(videoInput, FOLDERS.export);
    const outPath = path.join(FOLDERS.export, safeOutputName(outputName, '.mp4'));

    const args = ['-y', '-i', vPath];
    if (audioInput) {
      const aPath = resolveInsideStudio(audioInput, FOLDERS.export);
      args.push('-i', aPath, '-map', '0:v:0', '-map', '1:a:0', '-shortest');
    }
    if (subtitlesInput) {
      const sPath = resolveInsideStudio(subtitlesInput, FOLDERS.export);
      const escaped = sPath.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
      args.push('-vf', `subtitles='${escaped}'`, '-c:v', 'libx264', '-c:a', 'aac');
    } else if (!audioInput) {
      args.push('-c', 'copy');
    } else {
      args.push('-c:v', 'copy', '-c:a', 'aac');
    }
    args.push(outPath);

    await runTool('ffmpeg', args);
    return {
      content: [{ type: 'text', text: `Vidéo assemblée : ${outPath}` }],
    };
  }
);

server.tool(
  'generate_subtitles',
  'Transcrit une vidéo ou un audio avec Whisper et génère les sous-titres (.srt, .txt) dans export/.',
  {
    input: z.string().describe('Nom du fichier dans vidéos brutes/ ou chemin dans studio-video.'),
    language: z.string().optional().default('French').describe('Langue parlée (ex: French, English).'),
    model: z.enum(['tiny', 'base', 'small', 'medium', 'large']).optional().default('small').describe('Modèle Whisper.'),
    format: z.enum(['srt', 'vtt', 'txt', 'json', 'all']).optional().default('srt').describe('Format de sortie.'),
  },
  async ({ input, language, model, format }) => {
    await ensureStudioFolders();
    const inPath = resolveInsideStudio(input, FOLDERS.raw);
    const { stdout } = await runTool('whisper', [
      inPath,
      '--language', language,
      '--model', model,
      '--output_format', format,
      '--output_dir', FOLDERS.export,
    ]);
    return {
      content: [
        {
          type: 'text',
          text: `Sous-titres générés dans ${FOLDERS.export} (format: ${format}).\n${stdout}`.trim(),
        },
      ],
    };
  }
);

server.tool(
  'list_tts_voices',
  'Liste les voix disponibles dans Edge TTS (filtrables par préfixe de langue, ex: fr-).',
  {
    filter: z.string().optional().default('fr-').describe('Filtre de langue (ex: fr-, en-US).'),
  },
  async ({ filter }) => {
    const { stdout } = await runTool('edge-tts', ['--list-voices']);
    const lines = stdout
      .split('\n')
      .filter((l) => !filter || l.toLowerCase().includes(filter.toLowerCase()));
    return {
      content: [{ type: 'text', text: lines.slice(0, 60).join('\n') || 'Aucune voix trouvée.' }],
    };
  }
);

server.tool(
  'generate_voiceover',
  'Génère une voix off MP3 avec Edge TTS dans export/.',
  {
    text: z.string().describe('Texte à lire pour la voix off.'),
    voice: z.string().optional().default('fr-FR-HenriNeural').describe('Voix Edge TTS (ex: fr-FR-HenriNeural, fr-FR-DeniseNeural).'),
    outputName: z.string().optional().default('voix-off.mp3').describe('Nom du fichier audio dans export/.'),
    rate: z.string().optional().default('+0%').describe('Vitesse (ex: +10%, -5%).'),
  },
  async ({ text, voice, outputName, rate }) => {
    await ensureStudioFolders();
    const outPath = path.join(FOLDERS.export, safeOutputName(outputName, '.mp3'));
    await runTool('edge-tts', [
      '--voice', voice,
      '--rate', rate,
      '--text', text,
      '--write-media', outPath,
    ]);
    return {
      content: [{ type: 'text', text: `Voix off générée : ${outPath}` }],
    };
  }
);

server.tool(
  'render_hyperframes',
  'Rend une composition HTML/CSS/GSAP en vidéo MP4 avec HyperFrames dans export/.',
  {
    html: z.string().describe('Contenu complet du fichier index.html de la composition HyperFrames.'),
    outputName: z.string().optional().default('animation.mp4').describe('Nom du fichier MP4 exporté dans export/.'),
    projectName: z.string().optional().default('hf-project').describe('Nom du sous-dossier projet temporaire dans export/.'),
    fps: z.number().int().min(1).max(60).optional().default(30).describe('Images par seconde.'),
    quality: z.enum(['draft', 'looks', 'delivery']).optional().default('looks').describe('Qualité de rendu HyperFrames.'),
  },
  async ({ html, outputName, projectName, fps, quality }) => {
    await ensureStudioFolders();
    const safeProj = projectName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const projDir = path.join(FOLDERS.export, `.hf-${safeProj}`);
    await fs.mkdir(projDir, { recursive: true });
    await fs.writeFile(path.join(projDir, 'index.html'), html, 'utf8');

    const outPath = path.join(FOLDERS.export, safeOutputName(outputName, '.mp4'));
    await runTool('hyperframes', [
      'render',
      projDir,
      '--output', outPath,
      '--fps', String(fps),
      '--quality', quality,
    ]);
    return {
      content: [{ type: 'text', text: `Animation rendue : ${outPath}` }],
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
