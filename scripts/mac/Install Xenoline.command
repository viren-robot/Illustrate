#!/bin/bash
# Xenoline installer for macOS. Double-click this file.
# It copies Xenoline to your Applications folder and creates a launcher.
set -e
cd "$(dirname "$0")"
echo "Installing Xenoline..."

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is needed to run Xenoline. Installing it from nodejs.org (you may be asked for your password)..."
  PKG=$(mktemp -d)/node.pkg
  curl -fsSL -o "$PKG" "https://nodejs.org/dist/v22.23.5/node-v22.23.5.pkg"
  sudo installer -pkg "$PKG" -target /
fi

DEST="$HOME/Applications/Xenoline"
mkdir -p "$HOME/Applications"
rm -rf "$DEST"
cp -R Xenoline "$DEST"

cat > "$DEST/Start Xenoline.command" <<'LAUNCH'
#!/bin/bash
cd "$(dirname "$0")"
( sleep 1; open "http://localhost:3167" ) &
exec node server.js
LAUNCH
chmod +x "$DEST/Start Xenoline.command"

echo ""
echo "Xenoline is installed in $DEST"
echo "Open the 'Start Xenoline' file in that folder to run it. It opens in your browser at http://localhost:3167."
read -r -p "Start Xenoline now? [y/N] " ans
if [[ "$ans" =~ ^[Yy]$ ]]; then "$DEST/Start Xenoline.command" & fi
