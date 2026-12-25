# Studio Vidéo MCP (`studio-video-mcp`)

Serveur MCP (Model Context Protocol) permettant à **Claude Desktop** ou **Claude Code** de piloter ton studio vidéo :
- `list_studio_files` : liste les fichiers dans `vidéos brutes`, `références de style` et `export`
- `cut_video` : découpe une vidéo avec **FFmpeg**
- `merge_audio_and_subtitles` : assemble vidéo + voix off + sous-titres `.srt` avec **FFmpeg**
- `generate_subtitles` : transcrit et génère les sous-titres avec **Whisper**
- `list_tts_voices` : liste les voix **Edge TTS**
- `generate_voiceover` : génère une voix off `.mp3` avec **Edge TTS**
- `render_hyperframes` : rend une composition HTML/CSS/GSAP en `.mp4` avec **HyperFrames**

## Installation sur Mac

1. Clone le dépôt et lance le script d'installation :
   ```bash
   git clone https://github.com/lucasradoux0108-a11y/studio-video-mcp.git ~/studio-video-mcp
   cd ~/studio-video-mcp
   chmod +x install-mac.sh
   ./install-mac.sh
   ```

2. Connecte le serveur MCP à **Claude Desktop** en ajoutant ceci dans `~/Library/Application Support/Claude/claude_desktop_config.json` (remplace `TON_USER` par ton nom d'utilisateur Mac) :
   ```json
   {
     "mcpServers": {
       "studio-video": {
         "command": "node",
         "args": ["/Users/TON_USER/studio-video-mcp/src/index.js"],
         "env": {
           "STUDIO_DIR": "/Users/TON_USER/studio-video"
         }
       }
     }
   }
   ```
   Ou si tu utilises **Claude Code** :
   ```bash
   claude mcp add studio-video -- node "$HOME/studio-video-mcp/src/index.js"
   ```

3. Redémarre Claude, puis demande-lui par exemple :
   > *"Liste mes fichiers dans le studio vidéo, génère une voix off avec Edge TTS et rends une intro animée avec HyperFrames."*
