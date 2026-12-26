#!/usr/bin/env bash
set -euo pipefail

# Installation du studio vidéo + serveur MCP sur macOS
echo "1/5 - Vérification de Homebrew, Node.js, Python et FFmpeg..."
if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew n'est pas installé. Installe-le d'abord depuis https://brew.sh"
  exit 1
fi

brew install node@22 ffmpeg python@3.12 || true

# S'assurer que node@22 (keg-only parfois) est dans le PATH courant
export PATH="/opt/homebrew/opt/node@22/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
NODE_BIN="$(command -v node)"
echo "Node détecté : $NODE_BIN ($("$NODE_BIN" -v))"

echo "2/5 - Installation de HyperFrames, Edge TTS et Whisper..."
npm install -g hyperframes
hyperframes browser ensure
python3 -m pip install --user --break-system-packages --upgrade edge-tts openai-whisper 2>/dev/null \
  || python3 -m pip install --user --upgrade edge-tts openai-whisper

echo "3/5 - Installation des dépendances du serveur MCP..."
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
npm install --omit=dev

echo "4/5 - Création des dossiers studio-video..."
mkdir -p \
  "$HOME/studio-video/vidéos brutes" \
  "$HOME/studio-video/références de style" \
  "$HOME/studio-video/export"

echo "5/5 - Configuration automatique de Claude Desktop..."
CLAUDE_DIR="$HOME/Library/Application Support/Claude"
CLAUDE_CFG="$CLAUDE_DIR/claude_desktop_config.json"
mkdir -p "$CLAUDE_DIR"

python3 - "$CLAUDE_CFG" "$NODE_BIN" "$SCRIPT_DIR/src/index.js" "$HOME/studio-video" <<'PYEOF'
import json, os, sys

cfg_path, node_bin, server_js, studio_dir = sys.argv[1:5]
data = {}
if os.path.exists(cfg_path):
    try:
        with open(cfg_path, 'r', encoding='utf-8') as f:
            content = f.read().strip()
            if content:
                data = json.loads(content)
    except Exception as e:
        print(f"Attention : fichier existant illisible ({e}), sauvegarde en .bak")
        os.replace(cfg_path, cfg_path + ".bak")
        data = {}

data.setdefault("mcpServers", {})
data["mcpServers"]["studio-video"] = {
    "command": node_bin,
    "args": [server_js],
    "env": {
        "STUDIO_DIR": studio_dir
    }
}

with open(cfg_path, 'w', encoding='utf-8') as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")

print(f"Configuration écrite dans : {cfg_path}")
PYEOF

echo ""
echo "Installation terminée !"
echo "Quitte complètement Claude Desktop (Cmd+Q) puis relance-le."
