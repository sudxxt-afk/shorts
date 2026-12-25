#!/bin/sh
# Запуск Shorts Залипалки со стабильным ffmpeg-экспортом одной командой.
cd "$(dirname "$0")" || exit 1
exec python3 server.py
