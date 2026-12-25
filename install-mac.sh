#!/usr/bin/env bash
set -euo pipefail

# Installation du studio vidéo + serveur MCP sur macOS
echo "1/4 - Vérification de Homebrew, Node.js, Python et FFmpeg..."
if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew n'est pas installé. Installe-le d'abord depuis https://brew.sh"
  exit 1
fi

brew install node@22 ffmpeg python@3.12 || true

echo "2/4 - Installation de HyperFrames, Edge TTS et Whisper..."
npm install -g hyperframes
hyperframes browser ensure
python3 -m pip install --user --upgrade edge-tts openai-whisper

echo "3/4 - Installation des dépendances du serveur MCP..."
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
npm install --omit=dev

echo "4/4 - Création des dossiers studio-video..."
mkdir -p \
  "$HOME/studio-video/vidéos brutes" \
  "$HOME/studio-video/références de style" \
  "$HOME/studio-video/export"

echo ""
echo "Installation terminée !"
echo "Chemin du serveur MCP : $SCRIPT_DIR/src/index.js"
