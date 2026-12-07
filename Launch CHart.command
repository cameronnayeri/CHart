#!/bin/sh
# Double-click in Finder to start CHart: runs the dev server from this folder and
# opens the app in the browser. Close the Terminal window, or press Ctrl+C, to stop it.
cd "$(dirname "$0")" || exit 1
(sleep 3; open "http://127.0.0.1:5173") &
npm run dev
