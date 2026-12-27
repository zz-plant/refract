#!/usr/bin/env sh
# Install a Refract standalone binary for macOS or Linux.
#
#   curl -fsSL https://raw.githubusercontent.com/zz-plant/refract/main/scripts/install.sh | sh
#   REFRACT_VERSION=0.15.0 sh scripts/install.sh
#
# Environment:
#   REFRACT_VERSION      release version without the leading v (default: latest)
#   REFRACT_INSTALL_DIR  where to put the binary (default: ~/.local/bin)
#   REFRACT_REPO         owner/repo to download from (default: zz-plant/refract)
set -eu

REPO="${REFRACT_REPO:-zz-plant/refract}"
VERSION="${REFRACT_VERSION:-latest}"
INSTALL_DIR="${REFRACT_INSTALL_DIR:-$HOME/.local/bin}"

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) echo "Unsupported operating system: $(uname -s). On Windows use scripts/install.ps1." >&2; exit 1 ;;
esac

case "$(uname -m)" in
  arm64 | aarch64) arch=arm64 ;;
  x86_64 | amd64) arch=x64 ;;
  *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;;
esac

artifact="refract-${os}-${arch}"
if [ "$VERSION" = "latest" ]; then
  base="https://github.com/${REPO}/releases/latest/download"
else
  tag="v${VERSION#v}"
  base="https://github.com/${REPO}/releases/download/${tag}"
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT INT TERM

download() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$2" "$1"
  else
    echo "curl or wget is required" >&2
    exit 1
  fi
}

echo "Downloading ${artifact} (${VERSION})..."
download "${base}/${artifact}" "${tmp}/${artifact}"
download "${base}/SHA256SUMS" "${tmp}/SHA256SUMS"

expected="$(awk -v name="$artifact" '$2 == name { print $1 }' "${tmp}/SHA256SUMS")"
if [ -z "$expected" ]; then
  echo "No checksum for ${artifact} in SHA256SUMS" >&2
  exit 1
fi
if command -v sha256sum >/dev/null 2>&1; then
  actual="$(sha256sum "${tmp}/${artifact}" | awk '{ print $1 }')"
else
  actual="$(shasum -a 256 "${tmp}/${artifact}" | awk '{ print $1 }')"
fi
if [ "$expected" != "$actual" ]; then
  echo "Checksum mismatch for ${artifact}: expected ${expected}, got ${actual}" >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR"
cp "${tmp}/${artifact}" "${INSTALL_DIR}/refract"
chmod 755 "${INSTALL_DIR}/refract"

echo "Installed ${INSTALL_DIR}/refract"
"${INSTALL_DIR}/refract" --version
case ":$PATH:" in
  *":${INSTALL_DIR}:"*) ;;
  *) echo "Add ${INSTALL_DIR} to your PATH to run 'refract' from anywhere." ;;
esac
